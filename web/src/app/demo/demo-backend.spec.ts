import { DemoBackend, DemoRequest, seedState } from './demo-backend';

const ALICE = '00000000-0000-0000-0000-000000000001';
const RAJ = '00000000-0000-0000-0000-000000000002';
const BEN = '00000000-0000-0000-0000-000000000011';
const CHITRA = '00000000-0000-0000-0000-000000000012';
const LEAD = '00000000-0000-0000-0000-000000000021';
const CLAIM_1 = '10000000-0000-0000-0000-000000000001';

describe('DemoBackend', () => {
  const now = new Date('2026-12-14T12:00:00Z');
  let backend: DemoBackend;
  let ids = 0;

  beforeEach(() => {
    ids = 0;
    backend = new DemoBackend(seedState(now), () => now, () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`);
  });

  function call(userId: string | null, method: string, path: string, body?: unknown, extra: Partial<DemoRequest> = {}) {
    const [p, q] = path.split('?');
    return backend.handle({ method, path: p, params: new URLSearchParams(q), body, userId, ...extra }) as { status: number; body: any };
  }

  it('needs a known X-User-Id', () => {
    expect(call(null, 'GET', '/api/v1/claims/mine').status).toBe(401);
    expect(call('nobody', 'GET', '/api/v1/claims/mine').status).toBe(401);
  });

  it('matches the seed figures the backend MetricsIT asserts', () => {
    const w = call(LEAD, 'GET', '/api/v1/metrics/workload').body;
    expect(w.queue).toEqual({ unassigned: 2, oldestAgeDays: 12 });
    expect(w.waitingOnClaimant).toEqual({ count: 1, oldestWaitingDays: 4 });
    expect(w.totals).toEqual({ open: 5, slaBreaches: 3 });
    expect(w.officers.map((o: any) => [o.name, o.open, o.avgDaysToDecisionLast30])).toEqual([
      ['Ben Lim', 2, 15],
      ['Chitra Nair', 1, 20],
    ]);
    const e = call(LEAD, 'GET', '/api/v1/metrics/exposure').body;
    const reserve = Object.fromEntries(e.markets.map((m: any) => [m.currency, m.totalReserve]));
    expect(reserve).toEqual({ AUD: '0.00', HKD: '5200.00', IDR: '0.00', MYR: '16100.00', SGD: '10300.00', THB: '0.00' });
  });

  it('keeps exposure for leads and hides reserves from claimants', () => {
    expect(call(BEN, 'GET', '/api/v1/metrics/exposure').status).toBe(403);
    expect(call(ALICE, 'GET', `/api/v1/claims/${CLAIM_1}`).body.reserveAmount).toBeNull();
    expect(call(BEN, 'GET', `/api/v1/claims/${CLAIM_1}`).body.reserveAmount).toBe(2800);
  });

  it("answers 404 for another claimant's claim", () => {
    expect(call(RAJ, 'GET', `/api/v1/claims/${CLAIM_1}`).status).toBe(404);
  });

  it('runs the full lifecycle and notifies the claimant', () => {
    const submitted = call(ALICE, 'POST', '/api/v1/claims', {
      type: 'MOTOR', marketCode: 'SG', policyNumber: 'POL-1', incidentDate: '2026-12-13', description: 'Dent', claimedAmount: 500,
    }, { idempotencyKey: 'k1' });
    expect(submitted.status).toBe(201);
    const id = submitted.body.id;
    expect(submitted.body.referenceNo).toBe('CLM-001001');

    let c = call(BEN, 'POST', `/api/v1/claims/${id}/assign`, { version: 0 }).body;
    expect([c.status, c.assigneeId, c.version]).toEqual(['UNDER_REVIEW', BEN, 1]);
    c = call(BEN, 'POST', `/api/v1/claims/${id}/info-requests`, { version: 1, question: 'Photos?' }).body;
    expect(c.status).toBe('INFO_REQUESTED');
    c = call(ALICE, 'POST', `/api/v1/claims/${id}/info-requests/${c.informationRequests[0].id}/response`, { version: 2, response: 'Attached' }).body;
    expect(c.status).toBe('UNDER_REVIEW');
    c = call(BEN, 'PUT', `/api/v1/claims/${id}/reserve`, { version: 3, amount: 450 }).body;
    expect(c.reserveAmount).toBe(450);
    c = call(BEN, 'POST', `/api/v1/claims/${id}/decision`, { version: 4, outcome: 'APPROVE', approvedAmount: 450 }).body;
    expect([c.status, c.approvedAmount, c.allowedNext]).toEqual(['APPROVED', 450, ['SETTLED']]);
    c = call(BEN, 'POST', `/api/v1/claims/${id}/settle`, { version: 5 }).body;
    expect([c.status, c.reserveAmount, c.allowedNext]).toEqual(['SETTLED', 0, []]);

    const messages = call(ALICE, 'GET', '/api/v1/notifications/mine').body.map((n: any) => n.eventType);
    expect(messages.sort()).toEqual(['ClaimApproved', 'ClaimAssigned', 'ClaimSettled', 'ClaimSubmitted', 'InformationRequested'].sort());
    expect(call(BEN, 'GET', '/api/v1/notifications/mine').body.map((n: any) => n.eventType)).toEqual(['InformationProvided']);
  });

  it('replays an Idempotency-Key with 200 and the same claim', () => {
    const body = { type: 'MOTOR', marketCode: 'SG', policyNumber: 'P', incidentDate: '2026-12-13', description: 'D', claimedAmount: 1 };
    const first = call(ALICE, 'POST', '/api/v1/claims', body, { idempotencyKey: 'same' });
    const again = call(ALICE, 'POST', '/api/v1/claims', body, { idempotencyKey: 'same' });
    expect([first.status, again.status]).toEqual([201, 200]);
    expect(again.body.id).toBe(first.body.id);
  });

  it('rejects a stale version, an illegal transition and the wrong officer with the right status', () => {
    expect(call(BEN, 'POST', `/api/v1/claims/${CLAIM_1}/assign`, { version: 7 }).status).toBe(409);
    expect(call(LEAD, 'POST', `/api/v1/claims/${CLAIM_1}/settle`, { version: 0 }).body.detail).toBe('Cannot move a claim from SUBMITTED to SETTLED');
    expect(call(CHITRA, 'POST', '/api/v1/claims/10000000-0000-0000-0000-000000000003/settle', { version: 0 }).status).toBe(403);
  });

  it('validates a submission field by field', () => {
    const res = call(ALICE, 'POST', '/api/v1/claims', { type: 'MOTOR', marketCode: 'SG', incidentDate: '2999-01-01', claimedAmount: 0 });
    expect(res.status).toBe(400);
    expect(res.body.errors.map((e: any) => e.field)).toEqual(['claimedAmount', 'description', 'incidentDate', 'policyNumber']);
  });

  it('serves the work queue oldest first', () => {
    expect(call(BEN, 'GET', '/api/v1/claims?unassigned=true').body.map((c: any) => c.referenceNo)).toEqual(['CLM-000002', 'CLM-000001']);
    expect(call(BEN, 'GET', '/api/v1/claims?assignee=me').body.map((c: any) => c.referenceNo)).toEqual(['CLM-000005', 'CLM-000003']);
  });
});
