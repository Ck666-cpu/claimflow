import { ClaimDetail } from '../api/models/claim-detail';
import { claimProgress } from './claim-progress.component';

describe('claimProgress', () => {
  const h = (toStatus: string, occurredAt: string) => ({ toStatus, occurredAt }) as NonNullable<ClaimDetail['history']>[number];
  const states = (c: Partial<ClaimDetail>) => claimProgress(c).steps.map((s) => `${s.label}:${s.state}`);

  it('shows review as the current step until a decision', () => {
    expect(states({ status: 'SUBMITTED' })).toEqual(['Reported:done', 'In review:current', 'Decision:upcoming', 'Paid:upcoming']);
    expect(states({ status: 'UNDER_REVIEW' })).toEqual(['Reported:done', 'In review:current', 'Decision:upcoming', 'Paid:upcoming']);
  });

  it('asks the claimant to act only when information is requested', () => {
    expect(claimProgress({ status: 'INFO_REQUESTED' }).needsAction).toBe(true);
    expect(claimProgress({ status: 'UNDER_REVIEW' }).needsAction).toBe(false);
  });

  it('marks approval and payment', () => {
    expect(states({ status: 'APPROVED' })).toEqual(['Reported:done', 'In review:done', 'Approved:done', 'Paid:current']);
    expect(states({ status: 'SETTLED' })).toEqual(['Reported:done', 'In review:done', 'Approved:done', 'Paid:done']);
  });

  it('ends the line at a rejection', () => {
    expect(states({ status: 'REJECTED' })).toEqual(['Reported:done', 'In review:done', 'Rejected:stopped']);
  });

  it('ends a withdrawn claim where it was', () => {
    expect(states({ status: 'WITHDRAWN', history: [h('SUBMITTED', '2026-12-01T00:00:00Z')] })).toEqual([
      'Reported:done',
      'Withdrawn:stopped',
    ]);
    expect(
      states({ status: 'WITHDRAWN', history: [h('SUBMITTED', '2026-12-01T00:00:00Z'), h('UNDER_REVIEW', '2026-12-02T00:00:00Z')] }),
    ).toEqual(['Reported:done', 'In review:done', 'Withdrawn:stopped']);
  });

  it('takes step dates from the claim and its history', () => {
    const p = claimProgress({
      status: 'APPROVED',
      submittedAt: '2026-12-01T00:00:00Z',
      decidedAt: '2026-12-05T00:00:00Z',
      history: [h('UNDER_REVIEW', '2026-12-02T00:00:00Z')],
    });
    expect(p.steps.map((s) => s.at)).toEqual(['2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z', '2026-12-05T00:00:00Z', undefined]);
  });
});
