import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Comparison from '../../src/pages/Comparison';

const { mockUser } = vi.hoisted(() => ({
  mockUser: { getIdToken: vi.fn(() => Promise.resolve('test-token')) },
}));

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: vi.fn((_auth, callback) => {
    callback(mockUser);
    return vi.fn();
  }),
}));

vi.mock('../../src/lib/firebase', () => ({
  auth: { currentUser: mockUser },
}));

describe('Comparison print view', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn((url) => {
      const requestUrl = String(url);
      if (requestUrl.includes('/status')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            status: 'resolved',
            isParent1: false,
            sharedAnswers: { 'getting-started.currentCircumstance': 'never_married_seeking_custody' },
            children: [],
          }),
        });
      }
      if (requestUrl.includes('/plan-comparison')) {
        return Promise.resolve({ ok: true, json: async () => ({ diff: [] }) });
      }
      if (requestUrl.includes('/resolutions/review')) {
        return Promise.resolve({ ok: true, json: async () => ({ reviews: [] }) });
      }
      if (requestUrl.includes('/logic-engine/questions')) {
        return Promise.resolve({ ok: true, json: async () => [] });
      }
      return Promise.resolve({ ok: true, json: async () => null });
    }));
    vi.spyOn(window, 'print').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders the printable document as a body-level portal', async () => {
    render(
      <MemoryRouter initialEntries={['/cases/case-1/comparison']}>
        <Routes>
          <Route path="/cases/:caseId/comparison" element={<Comparison />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /print \/ save pdf/i }));
    fireEvent.click(await screen.findByRole('button', { name: /continue to print \/ save pdf/i }));

    const printDocument = document.querySelector('.form-designer__template-print');
    expect(printDocument).not.toBeNull();
    expect(printDocument.parentElement).toBe(document.body);
  });
});
