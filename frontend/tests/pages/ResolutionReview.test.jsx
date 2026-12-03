import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ResolutionReview from '../../src/pages/ResolutionReview';

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: vi.fn((_auth, callback) => {
    callback({ getIdToken: vi.fn(() => Promise.resolve('test-token')) });
    return vi.fn();
  }),
}));

vi.mock('../../src/lib/firebase', () => ({ auth: {} }));

describe('ResolutionReview', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn((url) => {
      const requestUrl = String(url);
      if (requestUrl.includes('/status')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ isParent1: false, status: 'resolutions_pending' }),
        });
      }
      if (requestUrl.includes('/resolutions')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            resolutions: [{
              qKey: 'taxExemptions.childAnswers',
              proposedAnswer: { Ava: { intent: 'parent1EveryYear' } },
            }],
          }),
        });
      }
      if (requestUrl.includes('/plan-comparison')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            diff: [{
              questionKey: 'taxExemptions.childAnswers',
              agreement: false,
              parent2Answer: { Ava: { intent: 'parent2EveryYear', userIsParent2: true } },
            }],
          }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => [] });
    }));
  });

  it('renders child tax exemption arrangements instead of object values', async () => {
    render(
      <MemoryRouter initialEntries={['/cases/case-1/resolution-review']}>
        <Routes>
          <Route path="/cases/:caseId/resolution-review" element={<ResolutionReview />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findAllByText('Ava: I will claim every year')).toHaveLength(2);
    expect(document.body).not.toHaveTextContent('[object Object]');
  });
});
