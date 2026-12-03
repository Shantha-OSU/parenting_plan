import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { buildApiUrl } from '../lib/apiClient';
import { CUSTOM_COMPARISON_QUESTIONS } from '../lib/comparisonQuestionDefinitions';
import { answerText, fetchStandardTemplate, FormTemplatePrintDocument, loadTemplate, printTemplateFormat } from './FormDesigner';
import { CheckCircle, AlertTriangle, Users, ArrowLeft, Printer, Calendar, Flag } from 'lucide-react';
import NextStepsModal from '../components/common/NextStepsModal';
import './Comparison.css';
import './FormDesigner.css';

const MEDIATION_RESOURCES = [
  'Ohio Mediation Association: mediateohio.org',
  'Ohio State Bar Association Lawyer Referral: ohiobar.org',
  'Family Court Self-Help Center: contact your local courthouse',
];

const WEEK_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SCHEDULE_KEYS = new Set([
  'parentingTimeAndCommunication.parentingSchedule',
  'parentingTimeAndCommunication.holidaySchedule',
  'parentingTimeAndCommunication.schoolSchedule',
]);
const SCHEDULE_TYPES = {
  'parentingTimeAndCommunication.parentingSchedule': 'regular',
  'parentingTimeAndCommunication.holidaySchedule': 'calendar',
  'parentingTimeAndCommunication.schoolSchedule': 'calendar',
};
const COMPARISON_ONLY_EXCLUDED_KEYS = new Set([
  'getting-started.children',
  'taxExemptions.claimingChildren',
]);
const PRINT_ONLY_PERSONAL_INFO_KEYS = [
  'case.parent1Name',
  'case.parent2Name',
  'case.parent1Address',
  'case.parent1City',
  'case.parent1State',
  'case.parent1ZipCode',
  'case.parent2Address',
  'case.parent2City',
  'case.parent2State',
  'case.parent2ZipCode',
];

function formatTime(time) {
  if (!time) return '';
  const [hours, minutes] = time.split(':').map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return time;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const displayHour = hours % 12 || 12;
  return `${displayHour}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

function formatSlot(slot) {
  if (!slot || typeof slot !== 'object') return '';
  if (slot.wholeDay) return 'All day';
  const start = formatTime(slot.startTime);
  const end = formatTime(slot.endTime);
  return start && end ? `${start}–${end}` : start || end;
}

function RegularScheduleCalendar({ schedule, owner, viewerRole, title }) {
  return (
    <div className={`comparison__regular-schedule comparison__regular-schedule--${owner}`} aria-label={title || `${owner === 'parent1' ? 'You' : 'Co-parent'} regular parenting schedule`}>
      <h4 className="comparison__schedule-heading">
        {title || (owner === viewerRole ? 'Your plan schedule' : "Co-parent's plan schedule")}
      </h4>
      <div className="comparison__weekly-grid">
        <div className="comparison__weekday-header">
          <span />
          {WEEK_DAYS.map((day) => <span key={day}>{day}</span>)}
        </div>
        {[0, 1, 2, 3].map((week) => (
          <div className="comparison__week-row" key={week}>
            <span className="comparison__week-label">Week {week + 1}</span>
            {[0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => {
              const dayIndex = week * 7 + dayOfWeek;
              const slots = Array.isArray(schedule[dayIndex]) ? schedule[dayIndex] : [];
              return (
                <div className={`comparison__day-cell ${slots.length ? 'comparison__day-cell--assigned' : ''}`} key={dayIndex}>
                  {slots.map((slot, index) => (
                    <div className={`comparison__day-slot comparison__day-slot--${slot.parent || 'unassigned'}`} key={`${dayIndex}-${index}`}>
                      <strong>
                        {slot.parent === viewerRole ? 'You' : slot.parent ? 'Co-parent' : 'Unassigned'}
                      </strong>
                      {formatSlot(slot) || 'No time set'}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function RegularScheduleGrid({ parent1Schedule = {}, parent2Schedule = {}, viewerRole = 'parent1' }) {
  const parent1 = parent1Schedule && typeof parent1Schedule === 'object' ? parent1Schedule : {};
  const parent2 = parent2Schedule && typeof parent2Schedule === 'object' ? parent2Schedule : {};

  return (
    <div className="comparison__regular-schedules" aria-label="Regular parenting schedule comparison">
      <RegularScheduleCalendar schedule={parent1} owner="parent1" viewerRole={viewerRole} />
      <RegularScheduleCalendar schedule={parent2} owner="parent2" viewerRole={viewerRole} />
    </div>
  );
}

function formatCalendarDetails(details) {
  if (!details || typeof details !== 'object') return 'No preference entered';
  if (details.doesNotApply) return 'Does not apply';
  if (details.applies === false) return 'No selection made';
  const yearLabels = {
    odd: 'Odd years',
    even: 'Even years',
    every: 'Every year',
  };
  const parts = [
    yearLabels[details.year] || details.year,
    formatTime(details.time),
    details.dropOffTime ? `Drop-off ${formatTime(details.dropOffTime)}` : '',
    details.alternativeRequest,
  ].filter(Boolean);
  return parts.join(' · ') || 'No preference entered';
}

function HolidayScheduleComparison({ parent1Schedule = {}, parent2Schedule = {}, viewerRole = 'parent1' }) {
  const parent1 = parent1Schedule && typeof parent1Schedule === 'object' ? parent1Schedule : {};
  const parent2 = parent2Schedule && typeof parent2Schedule === 'object' ? parent2Schedule : {};
  const names = [...new Set([...Object.keys(parent1), ...Object.keys(parent2)])];

  if (names.length === 0) {
    return <span className="comparison__answer-value">No entries entered</span>;
  }

  return (
    <div className="comparison__calendar-comparison" aria-label="Holiday and school schedule comparison">
      <div className="comparison__calendar-rows">
        {names.map((name) => (
          <div className="comparison__calendar-row" key={name}>
            <div className="comparison__calendar-name">{name}</div>
            <div className="comparison__calendar-answer comparison__calendar-answer--parent1">
              <strong>{viewerRole === 'parent1' ? 'You' : 'Co-parent'}</strong> {formatCalendarDetails(parent1[name])}
            </div>
            <div className="comparison__calendar-answer comparison__calendar-answer--parent2">
              <strong>{viewerRole === 'parent2' ? 'You' : 'Co-parent'}</strong> {formatCalendarDetails(parent2[name])}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function MergedCalendarSchedule({ schedule = {} }) {
  const entries = Object.entries(schedule);

  if (entries.length === 0) {
    return <span className="comparison__answer-value">No entries entered</span>;
  }

  return (
    <div className="comparison__calendar-comparison" aria-label="Merged holiday and school schedule">
      <div className="comparison__calendar-rows">
        {entries.map(([name, details]) => (
          <div className="comparison__calendar-row comparison__calendar-row--merged" key={name}>
            <div className="comparison__calendar-name">{name}</div>
            <div className="comparison__calendar-answer comparison__calendar-answer--merged">
              {formatCalendarDetails(details)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ScheduleAnswer({
  questionKey,
  value,
  answerOwner,
  parent1Value,
  parent2Value,
  viewerRole,
  merged = false,
}) {
  const currentViewerRole = viewerRole || answerOwner || 'parent1';
  const mergedScheduleValue = merged
    && value
    && typeof value === 'object'
    && !value.scheduleScope
    && !value.schedulesByChild
    && !Object.keys(value).some((key) => /^\d+$/.test(key))
    ? value.parent1 || value.parent2 || value.schedule || value
    : value;
  const firstScheduleValue = parent1Value ?? (merged ? mergedScheduleValue : (answerOwner === 'parent1' ? value : {}));
  const secondScheduleValue = parent2Value ?? (merged ? {} : (answerOwner === 'parent2' ? value : {}));
  const firstSchedule = firstScheduleValue && typeof firstScheduleValue === 'object' ? firstScheduleValue : {};
  const secondSchedule = secondScheduleValue && typeof secondScheduleValue === 'object' ? secondScheduleValue : {};

  if (!Object.keys(firstSchedule).length && !Object.keys(secondSchedule).length) {
    return <span className="comparison__answer-value">Not scheduled</span>;
  }

  if (merged) {
    if (firstSchedule.scheduleScope === 'byChild') {
      return (
        <div className="comparison__child-schedules">
          {Object.entries(firstSchedule.schedulesByChild || {}).map(([childId, child]) => {
            const childSchedule = child.schedule || child;
            return (
              <section className="comparison__child-schedule" key={childId}>
                <h4>{child.childName || childId}</h4>
                {questionKey.endsWith('.parentingSchedule') ? (
                  <RegularScheduleCalendar
                    schedule={childSchedule}
                    owner="merged"
                    viewerRole={currentViewerRole}
                    title="Merged plan schedule"
                  />
                ) : (
                  <MergedCalendarSchedule schedule={childSchedule} />
                )}
              </section>
            );
          })}
        </div>
      );
    }

    if (firstSchedule.scheduleScope === 'later') {
      return <span className="comparison__answer-value">Schedule will be determined later</span>;
    }

    return questionKey.endsWith('.parentingSchedule') ? (
      <RegularScheduleCalendar
        schedule={firstSchedule}
        owner="merged"
        viewerRole={currentViewerRole}
        title="Merged plan schedule"
      />
    ) : (
      <MergedCalendarSchedule schedule={firstSchedule} />
    );
  }

  if (firstSchedule.scheduleScope === 'byChild' || secondSchedule.scheduleScope === 'byChild') {
    const childIds = [...new Set([
      ...Object.keys(firstSchedule.schedulesByChild || {}),
      ...Object.keys(secondSchedule.schedulesByChild || {}),
    ])];
    return (
      <div className="comparison__child-schedules">
        {childIds.map((childId, index) => {
          const firstChild = firstSchedule.schedulesByChild?.[childId] || {};
          const secondChild = secondSchedule.schedulesByChild?.[childId] || {};
          const firstChildSchedule = firstChild.schedule || firstChild;
          const secondChildSchedule = secondChild.schedule || secondChild;
          return (
            <section className="comparison__child-schedule" key={childId}>
              <h4>{firstChild.childName || secondChild.childName || `Child ${index + 1}`}</h4>
              {questionKey.endsWith('.parentingSchedule') ? (
                <RegularScheduleGrid
                  parent1Schedule={firstChildSchedule}
                  parent2Schedule={secondChildSchedule}
                  viewerRole={currentViewerRole}
                />
              ) : (
                <HolidayScheduleComparison
                  parent1Schedule={firstChildSchedule}
                  parent2Schedule={secondChildSchedule}
                  viewerRole={currentViewerRole}
                />
              )}
            </section>
          );
        })}
      </div>
    );
  }

  if (firstSchedule.scheduleScope === 'later' || secondSchedule.scheduleScope === 'later') {
    return <span className="comparison__answer-value">Schedule will be determined later</span>;
  }

  if (questionKey.endsWith('.parentingSchedule')) {
    const hasSchedule = [firstSchedule, secondSchedule].some((schedule) =>
      Object.values(schedule).some((slots) => Array.isArray(slots) && slots.length > 0)
    );
    if (!hasSchedule) {
      return <span className="comparison__answer-value">No regular parenting time entered</span>;
    }

    return <RegularScheduleGrid
      parent1Schedule={firstSchedule}
      parent2Schedule={secondSchedule}
      viewerRole={currentViewerRole}
    />;
  }

  return <HolidayScheduleComparison
    parent1Schedule={firstSchedule}
    parent2Schedule={secondSchedule}
    viewerRole={currentViewerRole}
  />;
}

export default function Comparison() {
  const { caseId } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [diff, setDiff] = useState([]);
  const [caseStatus, setCaseStatus] = useState('');
  const [isParent1, setIsParent1] = useState(false);
  const [userRole, setUserRole] = useState('');
  const [parentNames, setParentNames] = useState({ parent1: 'Parent 1', parent2: 'Parent 2' });
  const [sharedAnswers, setSharedAnswers] = useState({});
  const [questionMap, setQuestionMap] = useState({});
  const [activeTab, setActiveTab] = useState('merged');

  // P1 resolution selections: { [qKey]: { choice: 'parent1'|'parent2'|'custom', customText: '' } }
  const [selections, setSelections] = useState({});
  const [submitStatus, setSubmitStatus] = useState('idle'); // idle | saving | saved | error

  // qKeys P2 flagged that P1 kept (still need discussion)
  const [needsDiscussionKeys, setNeedsDiscussionKeys] = useState(new Set());
  const [restartStatus, setRestartStatus] = useState('idle');
  const [standardForm20Template, setStandardForm20Template] = useState(null);
  const [standardForm21Template, setStandardForm21Template] = useState(null);
  const [combinedCurrentCircumstance, setCombinedCurrentCircumstance] = useState('');
  const [isPrinting, setIsPrinting] = useState(false);
  const [showNextSteps, setShowNextSteps] = useState(false);

  const handleTabKeyDown = (event) => {
    const tabs = [...event.currentTarget.parentElement.querySelectorAll('[role="tab"]')];
    const currentIndex = tabs.indexOf(event.currentTarget);
    let nextIndex;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % tabs.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = tabs.length - 1;
    } else {
      return;
    }

    event.preventDefault();
    tabs[nextIndex].focus();
    tabs[nextIndex].click();
  };

  useEffect(() => {
    if (!isPrinting) return undefined;
    const timer = setTimeout(() => {
      window.print();
      setIsPrinting(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [isPrinting]);

  const parent1Name = isParent1 ? 'Your' : "Co-parent's";
  const parent2Name = isParent1 ? "Co-parent's" : 'Your';

  useEffect(() => {
    fetchStandardTemplate('form20')
      .then((template) => {
        if (template?.blocks) setStandardForm20Template(template);
      })
      .catch((error) => console.error(error.message));
    fetchStandardTemplate('form21')
      .then((template) => {
        if (template?.blocks) setStandardForm21Template(template);
      })
      .catch((error) => console.error(error.message));
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) { navigate('/signin'); return; }
      try {
        const idToken = await user.getIdToken();

        const [statusRes, compRes, questionsRes] = await Promise.all([
          fetch(buildApiUrl(`/api/v1/cases/${caseId}/status`), {
            headers: { Authorization: `Bearer ${idToken}` },
          }),
          fetch(buildApiUrl(`/api/v1/cases/${caseId}/plan-comparison`), {
            headers: { Authorization: `Bearer ${idToken}` },
          }),
          fetch(buildApiUrl('/api/logic-engine/questions')),
        ]);

        if (!statusRes.ok) { setError('Failed to load case status.'); setLoading(false); return; }
        const statusData = await statusRes.json();
        const status = statusData.status;
        const parent1 = statusData.isParent1;
        setCaseStatus(status);
        setIsParent1(parent1);
        setUserRole(statusData.userRole || '');
        setParentNames({
          parent1: statusData.parent1Name || 'Parent 1',
          parent2: statusData.parent2Name || 'Parent 2',
        });
        const mergedAnswers = statusData.sharedAnswers;
        const mergedAnswerMap = Array.isArray(mergedAnswers)
          ? Object.fromEntries(
            mergedAnswers
              .filter(({ qKey }) => (
                qKey &&
                !qKey.startsWith('case.') &&
                !COMPARISON_ONLY_EXCLUDED_KEYS.has(qKey)
              ))
              .map(({ qKey, answer }) => [qKey, answer]),
          )
          : mergedAnswers || {};
        setCombinedCurrentCircumstance(
          mergedAnswerMap['getting-started.currentCircumstance'] || '',
        );
        setSharedAnswers({
          ...mergedAnswerMap,
          'getting-started.children': statusData.children || [],
          'case.parent1Name': statusData.parent1Name || '',
          'case.parent2Name': statusData.parent2Name || '',
          'case.parent1Address': statusData.parent1Address || '',
          'case.parent1City': statusData.parent1City || '',
          'case.parent1State': statusData.parent1State || '',
          'case.parent1ZipCode': statusData.parent1ZipCode || '',
          'case.parent2Address': statusData.parent2Address || '',
          'case.parent2City': statusData.parent2City || '',
          'case.parent2State': statusData.parent2State || '',
          'case.parent2ZipCode': statusData.parent2ZipCode || '',
        });

        // Redirect based on status + role
        if (status === 'comparison_ready' && !parent1) {
          navigate(`/waiting/${caseId}`); return;
        }
        if (status === 'resolutions_pending') {
          navigate(parent1 ? `/waiting/${caseId}` : `/resolution-review/${caseId}`); return;
        }
        const compData = await compRes.json();
        if (!compRes.ok) { setError(compData.error || 'Failed to load comparison.'); setLoading(false); return; }

        setDiff(compData.diff || []);

        if (questionsRes.ok) {
          const questionsData = await questionsRes.json();
          const questions = Array.isArray(questionsData) ? questionsData : questionsData.questions || [];
          const map = Object.fromEntries(
            Object.entries(CUSTOM_COMPARISON_QUESTIONS).map(([qKey, question]) => [
              qKey,
              SCHEDULE_TYPES[qKey]
                ? { ...question, qKey, scheduleType: SCHEDULE_TYPES[qKey] }
                : { ...question, qKey },
            ]),
          );
          map['getting-started.children'] = {
            qKey: 'getting-started.children',
            qText: 'Children',
            childDetails: true,
          };
          questions.forEach((q) => {
            if (q.qKey) map[q.qKey] = { ...map[q.qKey], ...q };
          });
          if (map['taxExemptions.childAnswers']) {
            map['taxExemptions.childAnswers'] = {
              ...map['taxExemptions.childAnswers'],
              qText: 'Tax exemption arrangements for each child',
              childAnswers: true,
            };
          }
          map.school_address_parent = {
            ...map.school_address_parent,
            ...CUSTOM_COMPARISON_QUESTIONS.school_address_parent,
          };
          setQuestionMap(map);
        }

        // For resolved/needs_discussion: fetch resolutions and P2's review.
        if (['resolved', 'needs_discussion', 'resolutions_reviewed'].includes(status)) {
          const reviewRes = await fetch(buildApiUrl(`/api/v1/cases/${caseId}/resolutions/review`), {
            headers: { Authorization: `Bearer ${idToken}` },
          });

          if (reviewRes?.ok) {
            const reviewData = await reviewRes.json();
            // Items P2 flagged AND P1 kept (not in resolvedAnswers changes) are still disagreed.
            // The backend already computed this: status is needs_discussion only for kept items.
            // We show exactly the items P2 flagged that P1 chose "keep my answer" for —
            // those are flagged keys where P1's final answer equals their original proposed answer.
            const flaggedKeys = new Set(
              (reviewData.reviews || []).filter((r) => !r.accepted).map((r) => r.qKey)
            );
            setNeedsDiscussionKeys(flaggedKeys);
          }
        }
      } catch (e) {
        setError('Failed to load comparison data.');
      }
      setLoading(false);
    });
    return unsub;
  }, [caseId, navigate]);

  const agreed = diff.filter((d) => d.agreement);
  const disagreed = diff.filter((d) => !d.agreement);
  const children = Array.isArray(sharedAnswers['getting-started.children'])
    ? sharedAnswers['getting-started.children']
    : [];

  const formatAnswer = (val, answerOwner, questionKey) => {
    const annotateCurrentParent = (text) => {
      if (typeof text !== 'string') return text;
      const currentParent = isParent1 ? '2' : '1';
      return text.replace(
        new RegExp(`\\bParent ${currentParent}\\b(?! \\(you\\))`, 'g'),
        `Parent ${currentParent} (you)`,
      );
    };

    if (val === null || val === undefined) return 'Not answered';
    if (val && typeof val === 'object' && !Array.isArray(val) && val.byChild) {
      return Object.entries(val.byChild).map(([childId, childAnswer], index) => {
        const child = children.find((item) => String(item?._id || item?.id) === childId);
        const childName = child
          ? [child.fName || child.firstName, child.lName || child.lastName].filter(Boolean).join(' ')
          : `Child ${index + 1}`;
        return `${childName}: ${formatAnswer(childAnswer, answerOwner, questionKey)}`;
      }).join('\n');
    }
    if (questionKey === 'school_address_parent' && typeof val === 'string') {
      const owner = answerOwner || (isParent1 ? 'parent1' : 'parent2');
      const schoolAddressParentLabels = {
        parent1: owner === 'parent1' ? 'Just my address' : "Just my co-parent's address",
        parent2: owner === 'parent2' ? 'Just my address' : "Just my co-parent's address",
      };
      const schoolAddressLabels = {
        me: 'Just my address',
        coParent: "Just my co-parent's address",
        defaultToCoParent: "Default to my co-parent's address",
        needMoreInfo: 'I need more information',
      };
      return annotateCurrentParent(schoolAddressLabels[val] || schoolAddressParentLabels[val] || val);
    }
    if (typeof val === 'string' && answerOwner) {
      if (['me', 'meOnly'].includes(val)) return 'Just me';
      if (['coParent', 'coParentOnly'].includes(val)) return 'Just my co-parent';
      if (val === 'parent1') return answerOwner === 'parent1' ? 'Just me' : 'Just my co-parent';
      if (val === 'parent2') return answerOwner === 'parent1' ? 'Just my co-parent' : 'Just me';
    }
    if (Array.isArray(val)) return val.map((value) => formatAnswer(value, answerOwner, questionKey)).join(', ');
    if (questionMap[questionKey]?.childAnswers) {
      const answeringParent = userRole === 'no_case'
        ? 'no_case'
        : answerOwner || (isParent1 ? 'parent1' : 'parent2');
      return annotateCurrentParent(answerText(val, questionMap[questionKey], answeringParent, true));
    }
    if (val && typeof val === 'object') return annotateCurrentParent(JSON.stringify(val));
    const option = questionMap[questionKey]?.options?.find((item) => item.value === val);
    if (option?.label) return annotateCurrentParent(option.label);
    return annotateCurrentParent(String(val));
  };

  const renderAnswer = (value, answerOwner, questionKey, parent1Value, parent2Value, merged = false) => (
    SCHEDULE_KEYS.has(questionKey)
      ? <ScheduleAnswer
        questionKey={questionKey}
        value={value}
        answerOwner={answerOwner}
        parent1Value={parent1Value}
        parent2Value={parent2Value}
        merged={merged}
      />
      : formatAnswer(value, answerOwner, questionKey)
  );

  const setSelection = (qKey, choice) => {
    setSelections((prev) => ({
      ...prev,
      [qKey]: { choice, customText: prev[qKey]?.customText ?? '' },
    }));
  };

  const setCustomText = (qKey, text) => {
    setSelections((prev) => ({
      ...prev,
      [qKey]: { choice: 'custom', customText: text },
    }));
  };

  const allResolved = disagreed.length > 0 && disagreed.every((item) => {
    const sel = selections[item.questionKey];
    if (!sel) return false;
    if (sel.choice === 'custom') return sel.customText.trim().length > 0;
    return true;
  });

  const handleSendResolutions = async () => {
    setSubmitStatus('saving');
    try {
      const idToken = await auth.currentUser.getIdToken();
      const resolutions = disagreed.map((item) => {
        const sel = selections[item.questionKey];
        const flaggedForDiscussion = sel.choice === 'flagged';
        const proposedAnswer = sel.choice === 'parent1'
          ? item.parent1Answer
          : sel.choice === 'parent2'
            ? item.parent2Answer
            : sel.customText.trim();
        return {
          qKey: item.questionKey,
          proposedAnswer: flaggedForDiscussion ? item.parent1Answer : proposedAnswer,
          source: flaggedForDiscussion ? 'parent1' : sel.choice,
          flaggedForDiscussion,
        };
      });

      const res = await fetch(buildApiUrl(`/api/v1/cases/${caseId}/resolutions`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ resolutions }),
      });
      if (!res.ok) throw new Error('Failed to submit');
      setSubmitStatus('saved');
      navigate(`/waiting/${caseId}`);
    } catch (e) {
      console.error(e);
      setSubmitStatus('error');
    }
  };

  const handleRestartComparison = async () => {
    if (!window.confirm('Restart the comparison? This clears the shared merged answers but keeps both individual plans unchanged.')) return;

    setRestartStatus('saving');
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch(buildApiUrl(`/api/v1/cases/${caseId}/restart-comparison`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) throw new Error('Failed to restart comparison');
      window.location.reload();
    } catch (e) {
      console.error(e);
      setRestartStatus('error');
    }
  };

  if (loading) {
    return (
      <div className="comparison comparison--centered">
        <div className="comparison__spinner" />
        <p>Loading comparison...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="comparison comparison--centered">
        <AlertTriangle size={40} color="#f97316" aria-hidden="true" />
        <p className="comparison__error">{error}</p>
        <Link className="comparison__back-btn" to="/review">Back to Review</Link>
      </div>
    );
  }

  if (caseStatus === 'waiting_for_coparent') {
    return (
      <div className="comparison comparison--centered">
        <Users size={48} color="#14abdd" aria-hidden="true" />
        <h2>Waiting for Co-parent</h2>
        <p>Your co-parent hasn't joined yet. Once they accept the invite, you'll see the comparison here.</p>
        <Link className="comparison__back-btn" to="/review">Back to Review</Link>
      </div>
    );
  }

  // ── final comparison view ─────────────────────────────────────────────────
  if (['resolved', 'needs_discussion', 'resolutions_reviewed'].includes(caseStatus)) {
    const sharedItems = Object.entries(sharedAnswers)
      .filter(([qKey]) => (
        !qKey.startsWith('case.') &&
        !COMPARISON_ONLY_EXCLUDED_KEYS.has(qKey)
      ))
      .map(([qKey, answer]) => ({ qKey, answer }));
    const printItems = [
      ...sharedItems,
      ...(Array.isArray(sharedAnswers['getting-started.children'])
        && sharedAnswers['getting-started.children'].length
        ? [{ qKey: 'getting-started.children', answer: sharedAnswers['getting-started.children'] }]
        : []),
      ...PRINT_ONLY_PERSONAL_INFO_KEYS
        .filter((qKey) => sharedAnswers[qKey] !== undefined && sharedAnswers[qKey] !== '')
        .map((qKey) => ({ qKey, answer: sharedAnswers[qKey] })),
    ].map(({ qKey, answer }) => {
      const item = { qKey, answer };
      const difference = diff.find((entry) => entry.questionKey === item.qKey);
      if (needsDiscussionKeys.has(item.qKey)) {
        return {
          ...item,
          parentAnswers: {
            parent1: difference?.parent1Answer,
            parent2: difference?.parent2Answer,
          },
        };
      }
      if (!SCHEDULE_KEYS.has(item.qKey)) return item;
      if (item.qKey.endsWith('.parentingSchedule')) return item;
      return {
        ...item,
        answer: {
          parent1: difference?.parent1Answer || item.answer || {},
          parent2: difference?.parent2Answer || {},
        },
      };
    });
    const agreedItems = sharedItems.filter((item) => !needsDiscussionKeys.has(item.qKey));
    const discussionItems = sharedItems.filter((item) => needsDiscussionKeys.has(item.qKey));
    return (
      <>
      <div className="comparison">
        <div className="comparison__header">
          <Link className="comparison__nav-back" to="/review">
            <ArrowLeft size={18} aria-hidden="true" /> Review
          </Link>
          <div>
            <h1 className="comparison__title">Final Parenting Plan Comparison</h1>
            <p className="comparison__subtitle">
              <CheckCircle size={16} color="#22c55e" aria-hidden="true" style={{ display: 'inline', verticalAlign: 'middle', marginRight: 6 }} />
              {agreedItems.length} agreed, {discussionItems.length} need discussion
            </p>
          </div>
        </div>
        <div className="comparison__tabs" role="tablist" aria-label="Comparison views">
          <button
            id="comparison-tab-agreed"
            role="tab"
            aria-selected={activeTab === 'merged'}
            aria-controls="comparison-panel-agreed"
            className={`comparison__tab ${activeTab === 'merged' ? 'comparison__tab--active' : ''}`}
            onClick={() => setActiveTab('merged')}
            onKeyDown={handleTabKeyDown}
          >
            Agreed ({agreedItems.length})
          </button>
          <button
            id="comparison-tab-discussion"
            role="tab"
            aria-selected={activeTab === 'discussion'}
            aria-controls="comparison-panel-discussion"
            className={`comparison__tab ${activeTab === 'discussion' ? 'comparison__tab--active' : ''}`}
            onClick={() => setActiveTab('discussion')}
            onKeyDown={handleTabKeyDown}
          >
            Needs Discussion ({discussionItems.length})
          </button>
        </div>
        <div
          id={activeTab === 'merged' ? 'comparison-panel-agreed' : 'comparison-panel-discussion'}
          role="tabpanel"
          aria-labelledby={activeTab === 'merged' ? 'comparison-tab-agreed' : 'comparison-tab-discussion'}
          className="comparison__content"
        >
          <div className="comparison__submit-row comparison__final-actions">
              <button
                className="comparison__download-btn"
                onClick={() => setShowNextSteps(true)}
              >
                <Printer size={16} aria-hidden="true" /> Print / Save PDF
              </button>
              <button
                className="comparison__download-btn"
                onClick={handleRestartComparison}
                disabled={restartStatus === 'saving'}
              >
                {restartStatus === 'saving' ? 'Restarting...' : 'Restart Comparison'}
              </button>
              {restartStatus === 'error' && (
                <p className="comparison__submit-error" role="alert">Failed to restart. Please try again.</p>
              )}
            </div>
          {activeTab === 'merged' && agreedItems.map((item) => (
            <div key={item.qKey} className="comparison__card comparison__agreed">
              <div className="comparison__question">{questionMap[item.qKey]?.qText || item.qKey}</div>
              <div className="comparison__answer-agreed">
                <CheckCircle size={16} color="#22c55e" aria-hidden="true" />
                {renderAnswer(
                  item.answer,
                  isParent1 ? 'parent1' : 'parent2',
                  item.qKey,
                  item.qKey.endsWith('.parentingSchedule')
                    ? undefined
                    : diff.find((difference) => difference.questionKey === item.qKey)?.parent1Answer,
                  item.qKey.endsWith('.parentingSchedule')
                    ? undefined
                    : diff.find((difference) => difference.questionKey === item.qKey)?.parent2Answer,
                  item.qKey.endsWith('.parentingSchedule')
                )}
              </div>
            </div>
          ))}
          {activeTab === 'discussion' && (
            <>
              <div className="comparison__discussion-banner">
                <AlertTriangle size={20} color="#f97316" aria-hidden="true" />
                <p>These items still need agreement. Please discuss them together or consider seeking mediation support.</p>
              </div>
              {discussionItems.map((item) => (
                <div key={item.qKey} className="comparison__card comparison__disagreed">
                  <div className="comparison__question">{questionMap[item.qKey]?.qText || item.qKey}</div>
                  {SCHEDULE_KEYS.has(item.qKey) ? (
                    <ScheduleAnswer
                      questionKey={item.qKey}
                      viewerRole={isParent1 ? 'parent1' : 'parent2'}
                      parent1Value={diff.find((difference) => difference.questionKey === item.qKey)?.parent1Answer}
                      parent2Value={diff.find((difference) => difference.questionKey === item.qKey)?.parent2Answer}
                    />
                  ) : (
                    <div className="comparison__answer-row">
                      <div className="comparison__answer-col">
                        <span className="comparison__parent-label">{parentNames.parent1}'s answer</span>
                        <div className="comparison__answer-value">
                          {renderAnswer(
                            diff.find((difference) => difference.questionKey === item.qKey)?.parent1Answer,
                            'parent1',
                            item.qKey
                          )}
                        </div>
                      </div>
                      <div className="comparison__answer-divider"><AlertTriangle size={16} color="#f97316" aria-hidden="true" /></div>
                      <div className="comparison__answer-col">
                        <span className="comparison__parent-label">{parentNames.parent2}'s answer</span>
                        <div className="comparison__answer-value">
                          {renderAnswer(
                            diff.find((difference) => difference.questionKey === item.qKey)?.parent2Answer,
                            'parent2',
                            item.qKey
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {discussionItems.length > 0 && (
                <div className="comparison__mediation-box">
                  <h3>Mediation Resources</h3>
                  <ul>{MEDIATION_RESOURCES.map((resource) => <li key={resource}>{resource}</li>)}</ul>
                </div>
              )}
            </>
          )}
        </div>
      </div>
      {isPrinting && createPortal(
        <FormTemplatePrintDocument
          template={
            printTemplateFormat('comparison', combinedCurrentCircumstance) === 'form20'
              ? (standardForm20Template || loadTemplate('form20'))
              : (standardForm21Template || loadTemplate('form21'))
          }
          answersByKey={Object.fromEntries(printItems.map((item) => [
            item.qKey,
            { ...item, question: questionMap[item.qKey] },
          ]))}
          questions={Object.fromEntries(Object.entries(questionMap).map(([qKey, question]) => [
            qKey,
            SCHEDULE_KEYS.has(qKey)
              ? { ...question, comparisonSchedule: qKey.endsWith('.parentingSchedule') ? 'regular' : 'calendar' }
              : question,
          ]))}
          needsDiscussionKeys={needsDiscussionKeys}
          parentNames={parentNames}
          children={children}
          comparisonMode
        />,
        document.body,
      )}
      <NextStepsModal
        isOpen={showNextSteps}
        onClose={() => setShowNextSteps(false)}
        onContinue={() => {
          setShowNextSteps(false);
          setIsPrinting(true);
        }}
      />
      </>
    );
  }

  // ── comparison_ready view (P1 resolution mode) ────────────────────────────
  return (
    <div className="comparison">
      <div className="comparison__header">
        <Link className="comparison__nav-back" to="/review">
          <ArrowLeft size={18} aria-hidden="true" /> Review
        </Link>
        <div>
          <h1 className="comparison__title">Parenting Plan Comparison</h1>
          <p className="comparison__subtitle">
            <CheckCircle size={16} color="#22c55e" aria-hidden="true" style={{ display: 'inline', verticalAlign: 'middle', marginRight: 6 }} />
            {agreed.length} of {diff.length} questions in agreement
          </p>
        </div>
      </div>

      <div className="comparison__tabs" role="tablist" aria-label="Comparison views">
        <button
          id="comparison-tab-agreed"
          role="tab"
          aria-selected={activeTab === 'merged'}
          aria-controls="comparison-panel-agreed"
          className={`comparison__tab ${activeTab === 'merged' ? 'comparison__tab--active' : ''}`}
          onClick={() => setActiveTab('merged')}
          onKeyDown={handleTabKeyDown}
        >
          Agreed ({agreed.length})
        </button>
        <button
          id="comparison-tab-differences"
          role="tab"
          aria-selected={activeTab === 'differences'}
          aria-controls="comparison-panel-differences"
          className={`comparison__tab ${activeTab === 'differences' ? 'comparison__tab--active' : ''}`}
          onClick={() => setActiveTab('differences')}
          onKeyDown={handleTabKeyDown}
        >
          Differences ({disagreed.length})
        </button>
      </div>

      <div
        id={activeTab === 'merged' ? 'comparison-panel-agreed' : 'comparison-panel-differences'}
        role="tabpanel"
        aria-labelledby={activeTab === 'merged' ? 'comparison-tab-agreed' : 'comparison-tab-differences'}
        className="comparison__content"
      >
        {activeTab === 'merged' && (
          <div>
            <div className="comparison__section-header">
              <h2>Agreed Answers</h2>
              <p>These answers are identical for both parents and will be included in the final plan.</p>
            </div>
            {agreed.length === 0 ? (
              <div className="comparison__empty">No agreed answers yet — complete more of the questionnaire.</div>
            ) : (
              agreed.map((item) => (
                <div key={item.questionKey} className="comparison__card comparison__agreed">
                  <div className="comparison__question">{questionMap[item.questionKey]?.qText || item.questionKey}</div>
                  <div className="comparison__answer-agreed">
                    <CheckCircle size={16} color="#22c55e" aria-hidden="true" />
                    {renderAnswer(
                      isParent1 ? item.parent1Answer : item.parent2Answer,
                      isParent1 ? 'parent1' : 'parent2',
                      item.questionKey,
                      item.parent1Answer,
                      item.parent2Answer
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'differences' && (
          <div>
            <div className="comparison__section-header">
              <h2>Resolve Differences</h2>
              <p>
                {isParent1
                  ? 'For each difference, choose which answer to propose or enter a custom one. When done, send your proposed resolutions to your co-parent.'
                  : 'Your co-parent is reviewing these differences and will propose resolutions.'}
              </p>
            </div>

            {disagreed.length === 0 ? (
              <div className="comparison__empty">No differences — you agree on everything!</div>
            ) : (
              disagreed.map((item) => {
                const sel = selections[item.questionKey] ?? {};
                return (
                  <div key={item.questionKey} className="comparison__card comparison__disagreed">
                    <div className="comparison__question">{questionMap[item.questionKey]?.qText || item.questionKey}</div>
                    {SCHEDULE_KEYS.has(item.questionKey) ? (
                      <>
                        <ScheduleAnswer
                          questionKey={item.questionKey}
                          viewerRole={isParent1 ? 'parent1' : 'parent2'}
                          parent1Value={item.parent1Answer}
                          parent2Value={item.parent2Answer}
                        />
                        {isParent1 && (
                          <div className="comparison__schedule-actions" aria-label="Schedule resolution actions">
                            <Link
                              className="comparison__schedule-action comparison__schedule-action--navigate"
                              to="/parenting-time-communication"
                            >
                              <Calendar size={15} aria-hidden="true" /> Go to Schedules
                            </Link>
                            <button
                              type="button"
                              className={`comparison__schedule-action comparison__schedule-action--accept ${sel.choice === 'parent2' ? 'comparison__schedule-action--selected' : ''}`}
                              aria-pressed={sel.choice === 'parent2'}
                              onClick={() => setSelection(item.questionKey, 'parent2')}
                            >
                              <CheckCircle size={15} aria-hidden="true" /> Accept Schedule
                            </button>
                            <button
                              type="button"
                              className={`comparison__schedule-action comparison__schedule-action--flag ${sel.choice === 'flagged' ? 'comparison__schedule-action--selected' : ''}`}
                              aria-pressed={sel.choice === 'flagged'}
                              onClick={() => setSelection(item.questionKey, 'flagged')}
                            >
                              <Flag size={15} aria-hidden="true" /> Flag for Discussion
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="comparison__answer-row">
                        <div className="comparison__answer-col">
                          <span className="comparison__parent-label">{parent1Name} answer</span>
                          <div className="comparison__answer-value">{renderAnswer(item.parent1Answer, 'parent1', item.questionKey)}</div>
                        </div>
                      <div className="comparison__answer-divider"><AlertTriangle size={16} color="#f97316" aria-hidden="true" /></div>
                      <div className="comparison__answer-col">
                        <span className="comparison__parent-label">{parent2Name} answer</span>
                        <div className="comparison__answer-value">{renderAnswer(item.parent2Answer, 'parent2', item.questionKey)}</div>
                      </div>
                      </div>
                    )}

                    {isParent1 && !SCHEDULE_KEYS.has(item.questionKey) && (
                      <div className="comparison__resolution-choices">
                        <label className={`comparison__choice ${sel.choice === 'parent1' ?  'comparison__choice--selected' : ''}`}>
                          <input type="radio" name={item.questionKey} value="parent1" checked={sel.choice === 'parent1'} onChange={() => setSelection(item.questionKey, 'parent1')} />
                          Keep my answer
                        </label>
                        <label className={`comparison__choice ${sel.choice === 'parent2' ? 'comparison__choice--selected' : ''}`}>
                          <input type="radio" name={item.questionKey} value="parent2" checked={sel.choice === 'parent2'} onChange={() => setSelection(item.questionKey, 'parent2')} />
                          Use co-parent's answer
                        </label>
                        <label className={`comparison__choice ${sel.choice === 'custom' ? 'comparison__choice--selected' : ''}`}>
                          <input type="radio" name={item.questionKey} value="custom" checked={sel.choice === 'custom'} onChange={() => setSelection(item.questionKey, 'custom')} />
                          Enter a custom answer
                        </label>
                        {sel.choice === 'custom' && (
                          <input
                            className="comparison__custom-input"
                            type="text"
                            placeholder="Type your proposed answer..."
                            value={sel.customText ?? ''}
                            onChange={(e) => setCustomText(item.questionKey, e.target.value)}
                          />
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {isParent1 && disagreed.length > 0 && (
              <div className="comparison__submit-row">
                <button
                  className="comparison__download-btn"
                  onClick={handleSendResolutions}
                  disabled={!allResolved || submitStatus === 'saving'}
                >
                  {submitStatus === 'saving' ? 'Sending...' : 'Send Resolutions to Co-Parent →'}
                </button>
                {!allResolved && (
                  <p className="comparison__submit-hint">Resolve all differences above to continue.</p>
                )}
                {submitStatus === 'error' && (
                  <p className="comparison__submit-error" role="alert">Failed to send. Please try again.</p>
                )}
                <p className="sr-only" aria-live="polite">
                  {submitStatus === 'saving' ? 'Sending resolutions to your co-parent.' : submitStatus === 'saved' ? 'Resolutions sent.' : ''}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
