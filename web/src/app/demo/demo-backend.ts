/**
 * Demo mode: the claims and notification APIs, run in the browser so the app works as a static site
 * (for example on Cloudflare) with no Java services, Postgres or Kafka behind it.
 *
 * It follows the real services' rules: the same lifecycle (ClaimStatus.allowedNext), role and
 * ownership checks, optimistic locking on `version`, idempotent submit, claimants never seeing the
 * reserve, RFC 9457 problem details, metrics and claimant notifications. State lives in localStorage,
 * so each visitor has their own copy and "Reset demo data" restores the seed.
 *
 * Not a substitute for the backend's tests: the Java services remain the source of truth.
 */

type Status = 'SUBMITTED' | 'UNDER_REVIEW' | 'INFO_REQUESTED' | 'APPROVED' | 'SETTLED' | 'REJECTED' | 'WITHDRAWN';
type Role = 'CLAIMANT' | 'OFFICER' | 'LEAD';

interface History {
  fromStatus: Status | null;
  toStatus: Status;
  actorId: string;
  reason: string | null;
  occurredAt: string;
}

interface InfoRequest {
  id: string;
  question: string;
  response: string | null;
  status: 'OPEN' | 'ANSWERED';
  requestedBy: string;
  requestedAt: string;
  respondedAt: string | null;
}

interface DemoClaim {
  id: string;
  referenceNo: string;
  type: 'MOTOR' | 'PROPERTY';
  marketCode: string;
  currency: string;
  policyNumber: string;
  incidentDate: string;
  description: string;
  claimedAmount: number;
  reserveAmount: number;
  approvedAmount: number | null;
  status: Status;
  rejectionReason: string | null;
  claimantId: string;
  assigneeId: string | null;
  submittedAt: string;
  decidedAt: string | null;
  settledAt: string | null;
  updatedAt: string;
  version: number;
  history: History[];
  informationRequests: InfoRequest[];
}

interface DemoNotification {
  id: string;
  userId: string;
  claimId: string;
  eventType: string;
  message: string;
  createdAt: string;
  read: boolean;
}

export interface DemoState {
  claims: DemoClaim[];
  notifications: DemoNotification[];
  idempotencyKeys: Record<string, string>; // `${claimantId}:${key}` -> claimId
  nextReference: number;
}

export interface DemoRequest {
  method: string;
  path: string; // without query string
  params: URLSearchParams;
  body: unknown;
  userId: string | null;
  idempotencyKey?: string | null;
}

export interface DemoResponse {
  status: number;
  body: unknown;
}

const SLA_DAYS = 10;
const DAY_MS = 86_400_000;
const OPEN: Status[] = ['SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'APPROVED'];
const ALLOWED_NEXT: Record<Status, Status[]> = {
  SUBMITTED: ['UNDER_REVIEW', 'WITHDRAWN'],
  UNDER_REVIEW: ['INFO_REQUESTED', 'APPROVED', 'REJECTED', 'WITHDRAWN'],
  INFO_REQUESTED: ['UNDER_REVIEW', 'WITHDRAWN'],
  APPROVED: ['SETTLED'],
  SETTLED: [],
  REJECTED: [],
  WITHDRAWN: [],
};

const USERS: Record<string, { name: string; role: Role }> = {
  '00000000-0000-0000-0000-000000000001': { name: 'Alice Tan', role: 'CLAIMANT' },
  '00000000-0000-0000-0000-000000000002': { name: 'Raj Kumar', role: 'CLAIMANT' },
  '00000000-0000-0000-0000-000000000011': { name: 'Ben Lim', role: 'OFFICER' },
  '00000000-0000-0000-0000-000000000012': { name: 'Chitra Nair', role: 'OFFICER' },
  '00000000-0000-0000-0000-000000000021': { name: 'Daniel Wong', role: 'LEAD' },
};

const MARKETS = [
  { code: 'AU', name: 'Australia', currency: 'AUD' },
  { code: 'HK', name: 'Hong Kong', currency: 'HKD' },
  { code: 'ID', name: 'Indonesia', currency: 'IDR' },
  { code: 'MY', name: 'Malaysia', currency: 'MYR' },
  { code: 'SG', name: 'Singapore', currency: 'SGD' },
  { code: 'TH', name: 'Thailand', currency: 'THB' },
];

class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly title: string,
    detail: string,
    readonly errors?: { field: string; message: string }[],
  ) {
    super(detail);
  }
}

const badRequest = (detail: string) => new ApiError(400, 'Bad request', detail);
const forbidden = (detail: string) => new ApiError(403, 'Forbidden', detail);
const notFound = (detail: string) => new ApiError(404, 'Not found', detail);
const conflict = (detail: string) => new ApiError(409, 'Conflict', detail);

// ------------------------------------------------------------------------------------------ seed

/** The claims of V2__seed.sql and the history of V3__seed_history.sql, with times relative to `now`. */
export function seedState(now: Date = new Date()): DemoState {
  const ago = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();
  const date = (days: number) => ago(days).slice(0, 10);
  const [ALICE, RAJ, BEN, CHITRA] = Object.keys(USERS);
  const h = (fromStatus: Status | null, toStatus: Status, actorId: string, reason: string | null, days: number): History => ({
    fromStatus,
    toStatus,
    actorId,
    reason,
    occurredAt: ago(days),
  });
  const claim = (c: Partial<DemoClaim> & Pick<DemoClaim, 'id' | 'referenceNo' | 'status'>): DemoClaim => ({
    type: 'MOTOR',
    marketCode: 'SG',
    currency: 'SGD',
    policyNumber: '',
    incidentDate: date(0),
    description: '',
    claimedAmount: 0,
    reserveAmount: 0,
    approvedAmount: null,
    rejectionReason: null,
    claimantId: ALICE,
    assigneeId: null,
    submittedAt: ago(0),
    decidedAt: null,
    settledAt: null,
    updatedAt: ago(0),
    version: 0,
    history: [],
    informationRequests: [],
    ...c,
  });

  const claims: DemoClaim[] = [
    claim({
      id: '10000000-0000-0000-0000-000000000001', referenceNo: 'CLM-000001', status: 'SUBMITTED',
      type: 'MOTOR', marketCode: 'SG', currency: 'SGD', policyNumber: 'POL-SG-1001', incidentDate: date(3),
      description: 'Rear-ended at traffic light on PIE, bumper and tail light damaged.',
      claimedAmount: 2800, reserveAmount: 2800, claimantId: ALICE, submittedAt: ago(2), updatedAt: ago(2),
      history: [h(null, 'SUBMITTED', ALICE, null, 2)],
    }),
    claim({
      id: '10000000-0000-0000-0000-000000000002', referenceNo: 'CLM-000002', status: 'SUBMITTED',
      type: 'PROPERTY', marketCode: 'MY', currency: 'MYR', policyNumber: 'POL-MY-2001', incidentDate: date(14),
      description: 'Burst pipe flooded kitchen, cabinets and flooring damaged.',
      claimedAmount: 15000, reserveAmount: 15000, claimantId: RAJ, submittedAt: ago(12), updatedAt: ago(12),
      history: [h(null, 'SUBMITTED', RAJ, null, 12)],
    }),
    claim({
      id: '10000000-0000-0000-0000-000000000003', referenceNo: 'CLM-000003', status: 'UNDER_REVIEW',
      type: 'MOTOR', marketCode: 'HK', currency: 'HKD', policyNumber: 'POL-HK-3001', incidentDate: date(9),
      description: 'Side mirror and door scraped in car park.',
      claimedAmount: 6500, reserveAmount: 5200, claimantId: ALICE, assigneeId: BEN, submittedAt: ago(8), updatedAt: ago(5),
      history: [h(null, 'SUBMITTED', ALICE, null, 8), h('SUBMITTED', 'UNDER_REVIEW', BEN, null, 5)],
    }),
    claim({
      id: '10000000-0000-0000-0000-000000000004', referenceNo: 'CLM-000004', status: 'INFO_REQUESTED',
      type: 'PROPERTY', marketCode: 'SG', currency: 'SGD', policyNumber: 'POL-SG-1002', incidentDate: date(20),
      description: 'Ceiling leak from upstairs unit damaged bedroom.',
      claimedAmount: 9000, reserveAmount: 7500, claimantId: RAJ, assigneeId: CHITRA, submittedAt: ago(18), updatedAt: ago(4),
      history: [
        h(null, 'SUBMITTED', RAJ, null, 18),
        h('SUBMITTED', 'UNDER_REVIEW', CHITRA, null, 10),
        h('UNDER_REVIEW', 'INFO_REQUESTED', CHITRA, 'Photos and plumber report needed', 4),
      ],
      informationRequests: [{
        id: '20000000-0000-0000-0000-000000000001', question: "Please upload photos of the ceiling and the plumber's report.",
        response: null, status: 'OPEN', requestedBy: CHITRA, requestedAt: ago(4), respondedAt: null,
      }],
    }),
    claim({
      id: '10000000-0000-0000-0000-000000000005', referenceNo: 'CLM-000005', status: 'APPROVED',
      type: 'MOTOR', marketCode: 'MY', currency: 'MYR', policyNumber: 'POL-MY-2002', incidentDate: date(30),
      description: 'Windscreen cracked by debris on highway.',
      claimedAmount: 1200, reserveAmount: 1100, approvedAmount: 1100, claimantId: ALICE, assigneeId: BEN,
      submittedAt: ago(25), decidedAt: ago(3), updatedAt: ago(3),
      history: [
        h(null, 'SUBMITTED', ALICE, null, 25),
        h('SUBMITTED', 'UNDER_REVIEW', BEN, `Assigned to ${BEN}`, 22),
        h('UNDER_REVIEW', 'APPROVED', BEN, 'Approved MYR 1100.00', 3),
      ],
    }),
    claim({
      id: '10000000-0000-0000-0000-000000000006', referenceNo: 'CLM-000006', status: 'SETTLED',
      type: 'MOTOR', marketCode: 'AU', currency: 'AUD', policyNumber: 'POL-AU-4001', incidentDate: date(45),
      description: 'Hail damage to bonnet and roof.',
      claimedAmount: 4300, reserveAmount: 0, approvedAmount: 4000, claimantId: RAJ, assigneeId: CHITRA,
      submittedAt: ago(40), decidedAt: ago(20), settledAt: ago(15), updatedAt: ago(15),
      history: [
        h(null, 'SUBMITTED', RAJ, null, 40),
        h('SUBMITTED', 'UNDER_REVIEW', CHITRA, `Assigned to ${CHITRA}`, 36),
        h('UNDER_REVIEW', 'APPROVED', CHITRA, 'Approved AUD 4000.00', 20),
        h('APPROVED', 'SETTLED', CHITRA, 'Settled AUD 4000.00', 15),
      ],
    }),
    claim({
      id: '10000000-0000-0000-0000-000000000007', referenceNo: 'CLM-000007', status: 'REJECTED',
      type: 'PROPERTY', marketCode: 'TH', currency: 'THB', policyNumber: 'POL-TH-5001', incidentDate: date(35),
      description: 'Laptop stolen from home, no sign of forced entry.',
      claimedAmount: 45000, reserveAmount: 0, rejectionReason: 'Theft without forced entry is excluded under section 4.2.',
      claimantId: ALICE, assigneeId: BEN, submittedAt: ago(30), decidedAt: ago(22), updatedAt: ago(22),
      history: [
        h(null, 'SUBMITTED', ALICE, null, 30),
        h('SUBMITTED', 'UNDER_REVIEW', BEN, `Assigned to ${BEN}`, 28),
        h('UNDER_REVIEW', 'REJECTED', BEN, 'Theft without forced entry is excluded under section 4.2.', 22),
      ],
    }),
  ];
  return { claims, notifications: [], idempotencyKeys: {}, nextReference: 1001 }; // V1: claim_reference_seq START 1001
}

// ------------------------------------------------------------------------------------------ backend

export class DemoBackend {
  constructor(
    private state: DemoState,
    private readonly clock: () => Date = () => new Date(),
    private readonly newId: () => string = () => crypto.randomUUID(),
  ) {}

  get snapshot(): DemoState {
    return this.state;
  }

  handle(req: DemoRequest): DemoResponse {
    try {
      return this.route(req);
    } catch (e) {
      if (e instanceof ApiError) {
        return {
          status: e.status,
          body: { type: 'about:blank', title: e.title, status: e.status, detail: e.message, instance: req.path, errors: e.errors },
        };
      }
      throw e;
    }
  }

  private route(req: DemoRequest): DemoResponse {
    const user = this.currentUser(req.userId);
    const p = req.path.replace(/\/+$/, '');
    const m = req.method.toUpperCase();
    let match: RegExpMatchArray | null;
    const ok = (body: unknown, status = 200): DemoResponse => ({ status, body });

    if (p === '/api/v1/notifications/mine' && m === 'GET') {
      return ok(this.state.notifications.filter((n) => n.userId === user.id).sort(byDesc((n) => n.createdAt)).map(notificationView));
    }
    if ((match = p.match(/^\/api\/v1\/notifications\/([^/]+)\/read$/)) && m === 'POST') {
      const n = this.state.notifications.find((x) => x.id === match![1] && x.userId === user.id);
      if (!n) throw notFound(`Notification ${match[1]} not found`);
      n.read = true;
      return ok(notificationView(n));
    }
    if (p === '/api/v1/metrics/workload' && m === 'GET') return ok(this.workload(user));
    if (p === '/api/v1/metrics/exposure' && m === 'GET') return ok(this.exposure(user));

    if (p === '/api/v1/claims/mine' && m === 'GET') {
      requireRole(user, 'CLAIMANT');
      return ok(this.state.claims.filter((c) => c.claimantId === user.id).sort(byDesc((c) => c.submittedAt)).map((c) => this.summary(c, false)));
    }
    if (p === '/api/v1/claims' && m === 'GET') return ok(this.search(user, req.params));
    if (p === '/api/v1/claims' && m === 'POST') return this.submit(user, req.body as Record<string, unknown>, req.idempotencyKey);

    if ((match = p.match(/^\/api\/v1\/claims\/([^/]+)$/)) && m === 'GET') {
      const c = this.load(match[1]);
      if (user.role === 'CLAIMANT' && c.claimantId !== user.id) throw notFound(`Claim ${match[1]} not found`);
      return ok(this.detail(c, user.role !== 'CLAIMANT'));
    }

    if ((match = p.match(/^\/api\/v1\/claims\/([^/]+)\/(assign|info-requests|reserve|decision|settle|withdraw)$/))) {
      const [, id, action] = match;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const expected = { assign: 'POST', 'info-requests': 'POST', reserve: 'PUT', decision: 'POST', settle: 'POST', withdraw: 'POST' }[action];
      if (m === expected) return ok(this.command(user, id, action, body));
    }
    if ((match = p.match(/^\/api\/v1\/claims\/([^/]+)\/info-requests\/([^/]+)\/response$/)) && m === 'POST') {
      return ok(this.respond(user, match[1], match[2], (req.body ?? {}) as Record<string, unknown>));
    }
    throw notFound(`No endpoint ${m} ${p} in demo mode`);
  }

  // -------------------------------------------------------------------------------- queries

  private search(user: User, params: URLSearchParams) {
    requireRole(user, 'OFFICER', 'LEAD');
    const statuses = params.getAll('status').flatMap((s) => s.split(',')).filter(Boolean) as Status[];
    const wanted = statuses.length ? statuses : OPEN;
    const assignee = params.get('assignee');
    let list: DemoClaim[];
    if (params.get('unassigned') === 'true') {
      list = this.state.claims.filter((c) => c.status === 'SUBMITTED' && !c.assigneeId);
    } else if (assignee) {
      let id = assignee.trim();
      if (id.toLowerCase() === 'me') id = user.id;
      else if (!/^[0-9a-f-]{36}$/i.test(id)) throw badRequest("assignee must be 'me' or a user id");
      list = this.state.claims.filter((c) => c.assigneeId === id && wanted.includes(c.status));
    } else {
      list = this.state.claims.filter((c) => wanted.includes(c.status));
    }
    return list.sort(byAsc((c) => c.submittedAt)).map((c) => this.summary(c, true));
  }

  private summary(c: DemoClaim, staff: boolean) {
    const age = this.ageDays(c);
    return {
      id: c.id, referenceNo: c.referenceNo, type: c.type, marketCode: c.marketCode, currency: c.currency,
      claimedAmount: c.claimedAmount, reserveAmount: staff ? c.reserveAmount : null, status: c.status,
      claimantId: c.claimantId, assigneeId: c.assigneeId, submittedAt: c.submittedAt, updatedAt: c.updatedAt,
      ageDays: age, slaBreached: OPEN.includes(c.status) && age > SLA_DAYS, version: c.version,
    };
  }

  private detail(c: DemoClaim, staff: boolean) {
    return {
      ...this.summary(c, staff),
      policyNumber: c.policyNumber, incidentDate: c.incidentDate, description: c.description,
      approvedAmount: c.approvedAmount, rejectionReason: c.rejectionReason, decidedAt: c.decidedAt, settledAt: c.settledAt,
      allowedNext: ALLOWED_NEXT[c.status],
      history: c.history.map((h) => ({ ...h })),
      informationRequests: c.informationRequests.map((r) => ({ ...r })),
    };
  }

  private ageDays(c: DemoClaim): number {
    return Math.max(0, Math.floor((this.clock().getTime() - Date.parse(c.submittedAt)) / DAY_MS));
  }

  // -------------------------------------------------------------------------------- commands

  private submit(user: User, body: Record<string, unknown>, rawKey?: string | null): DemoResponse {
    requireRole(user, 'CLAIMANT');
    const key = rawKey?.trim() || null;
    if (key && key.length > 100) throw badRequest('Idempotency-Key must be at most 100 characters');
    if (key) {
      const previous = this.state.idempotencyKeys[`${user.id}:${key}`];
      if (previous) return { status: 200, body: this.detail(this.load(previous), false) };
    }

    const errors: { field: string; message: string }[] = [];
    const text = (field: string, max: number) => {
      const v = body[field];
      if (typeof v !== 'string' || !v.trim()) errors.push({ field, message: 'must not be blank' });
      else if (v.length > max) errors.push({ field, message: `size must be between 0 and ${max}` });
      return typeof v === 'string' ? v : '';
    };
    const type = body['type'];
    if (type !== 'MOTOR' && type !== 'PROPERTY') errors.push({ field: 'type', message: 'must not be null' });
    const marketCode = text('marketCode', 2);
    const policyNumber = text('policyNumber', 50);
    const description = text('description', 4000);
    const incidentDate = body['incidentDate'];
    const today = this.clock().toISOString().slice(0, 10);
    if (typeof incidentDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(incidentDate)) errors.push({ field: 'incidentDate', message: 'must not be null' });
    else if (incidentDate > today) errors.push({ field: 'incidentDate', message: 'must be a date in the past or in the present' });
    const amount = money(body['claimedAmount']);
    if (amount === null || amount < 0.01) errors.push({ field: 'claimedAmount', message: 'must be greater than or equal to 0.01' });
    if (errors.length) {
      errors.sort((a, b) => a.field.localeCompare(b.field));
      throw new ApiError(400, 'Validation failed', errors.length === 1 ? '1 field is invalid' : `${errors.length} fields are invalid`, errors);
    }
    const market = MARKETS.find((x) => x.code === marketCode);
    if (!market) throw badRequest(`Unknown market ${marketCode}`);

    const now = this.now();
    const claim: DemoClaim = {
      id: this.newId(),
      referenceNo: `CLM-${String(this.state.nextReference++).padStart(6, '0')}`,
      type: type as DemoClaim['type'], marketCode, currency: market.currency, policyNumber, incidentDate: incidentDate as string,
      description, claimedAmount: amount!, reserveAmount: amount!, approvedAmount: null, status: 'SUBMITTED',
      rejectionReason: null, claimantId: user.id, assigneeId: null, submittedAt: now, decidedAt: null, settledAt: null,
      updatedAt: now, version: 0, history: [{ fromStatus: null, toStatus: 'SUBMITTED', actorId: user.id, reason: null, occurredAt: now }],
      informationRequests: [],
    };
    this.state.claims.push(claim);
    if (key) this.state.idempotencyKeys[`${user.id}:${key}`] = claim.id;
    this.notify(claim, 'ClaimSubmitted', `We received claim ${claim.referenceNo}. We'll review it shortly.`);
    return { status: 201, body: this.detail(claim, false) };
  }

  private command(user: User, id: string, action: string, body: Record<string, unknown>) {
    const now = this.now();

    if (action === 'withdraw') {
      const c = this.loadOwn(user, id);
      this.checkVersion(c, body);
      this.transition(c, 'WITHDRAWN', user.id, 'Withdrawn by claimant', now);
      c.reserveAmount = 0;
      this.notify(c, 'ClaimWithdrawn', `Claim ${c.referenceNo} was withdrawn.`);
      return this.save(c, false);
    }

    if (action === 'assign') {
      requireRole(user, 'OFFICER', 'LEAD');
      const c = this.load(id);
      const requested = (body['assigneeId'] as string | null | undefined) ?? null;
      let target: string;
      if (user.role === 'OFFICER') {
        if (requested && requested !== user.id) throw forbidden('Officers can only assign claims to themselves');
        if (c.assigneeId) throw conflict('Claim is already assigned');
        target = user.id;
      } else {
        if (!requested) throw badRequest('assigneeId is required');
        if (USERS[requested]?.role !== 'OFFICER') throw badRequest(`Assignee ${requested} is not an officer`);
        target = requested;
      }
      this.checkVersion(c, body);
      if (!OPEN.includes(c.status)) throw conflict(`Cannot assign a claim in status ${c.status}`);
      if (c.assigneeId === target) throw conflict('Claim is already assigned to this officer');
      if (c.status === 'SUBMITTED') this.transition(c, 'UNDER_REVIEW', user.id, `Assigned to ${target}`, now);
      c.assigneeId = target;
      c.updatedAt = now;
      this.notify(c, 'ClaimAssigned', `Claim ${c.referenceNo} is now being reviewed by a claims officer.`);
      return this.save(c, true);
    }

    const c = this.loadForStaff(user, id);
    this.checkVersion(c, body);
    switch (action) {
      case 'info-requests': {
        const question = requiredText(body, 'question');
        this.transition(c, 'INFO_REQUESTED', user.id, question, now);
        c.informationRequests.push({
          id: this.newId(), question, response: null, status: 'OPEN', requestedBy: user.id, requestedAt: now, respondedAt: null,
        });
        this.notify(c, 'InformationRequested', `We need more information on claim ${c.referenceNo}: ${question}`);
        break;
      }
      case 'reserve': {
        const amount = money(body['amount']);
        if (amount === null || amount < 0) throw badRequest('Reserve must be zero or more');
        if (c.status !== 'UNDER_REVIEW' && c.status !== 'INFO_REQUESTED') throw conflict(`Cannot change the reserve of a claim in status ${c.status}`);
        if (amount !== c.reserveAmount) {
          c.reserveAmount = amount;
          c.updatedAt = now;
        }
        break;
      }
      case 'decision': {
        if (body['outcome'] === 'APPROVE') {
          const amount = money(body['approvedAmount']);
          if (amount === null) throw badRequest('approvedAmount is required to approve');
          if (amount <= 0) throw badRequest('Approved amount must be greater than zero');
          this.transition(c, 'APPROVED', user.id, `Approved ${c.currency} ${amount.toFixed(2)}`, now);
          c.approvedAmount = amount;
          c.reserveAmount = amount;
          c.decidedAt = now;
          this.notify(c, 'ClaimApproved', `Claim ${c.referenceNo} was approved for ${c.currency} ${amount.toFixed(2)}.`);
        } else if (body['outcome'] === 'REJECT') {
          const reason = typeof body['reason'] === 'string' ? body['reason'].trim() : '';
          if (!reason) throw badRequest('A rejection reason is required');
          this.transition(c, 'REJECTED', user.id, reason, now);
          c.rejectionReason = reason;
          c.reserveAmount = 0;
          c.decidedAt = now;
          this.notify(c, 'ClaimRejected', `Claim ${c.referenceNo} was not approved: ${reason}`);
        } else {
          throw new ApiError(400, 'Validation failed', '1 field is invalid', [{ field: 'outcome', message: 'must not be null' }]);
        }
        break;
      }
      case 'settle': {
        const reason = c.approvedAmount == null ? null : `Settled ${c.currency} ${c.approvedAmount.toFixed(2)}`;
        this.transition(c, 'SETTLED', user.id, reason, now);
        c.settledAt = now;
        c.reserveAmount = 0;
        this.notify(c, 'ClaimSettled', `Payment for claim ${c.referenceNo} has been made.`);
        break;
      }
    }
    return this.save(c, true);
  }

  private respond(user: User, id: string, requestId: string, body: Record<string, unknown>) {
    const c = this.loadOwn(user, id);
    this.checkVersion(c, body);
    const response = requiredText(body, 'response');
    const request = c.informationRequests.find((r) => r.id === requestId);
    if (!request) throw notFound(`Information request ${requestId} not found`);
    if (request.status !== 'OPEN') throw conflict(`Information request ${requestId} has already been answered`);
    const now = this.now();
    this.transition(c, 'UNDER_REVIEW', user.id, response, now);
    request.status = 'ANSWERED';
    request.response = response;
    request.respondedAt = now;
    if (c.assigneeId) {
      this.notify(c, 'InformationProvided', `The claimant replied on claim ${c.referenceNo}.`, c.assigneeId);
    }
    return this.save(c, false);
  }

  // -------------------------------------------------------------------------------- metrics

  private workload(user: User) {
    requireRole(user, 'OFFICER', 'LEAD');
    const now = this.clock();
    const open = this.state.claims.filter((c) => OPEN.includes(c.status));
    const queue = this.state.claims.filter((c) => c.status === 'SUBMITTED' && !c.assigneeId);
    const waiting = this.state.claims.filter((c) => c.status === 'INFO_REQUESTED');
    const waitDays = waiting
      .map((c) => c.informationRequests.find((r) => r.status === 'OPEN')?.requestedAt)
      .filter((t): t is string => !!t)
      .map((t) => Math.floor((now.getTime() - Date.parse(t)) / DAY_MS));
    const breached = (c: DemoClaim) => this.ageDays(c) > SLA_DAYS;

    const officers = Object.entries(USERS)
      .filter(([, u]) => u.role === 'OFFICER')
      .map(([id, u]) => {
        const mine = this.state.claims.filter((c) => c.assigneeId === id);
        const mineOpen = mine.filter((c) => OPEN.includes(c.status));
        const decidedWithin = (days: number) =>
          mine.filter((c) => c.decidedAt && now.getTime() - Date.parse(c.decidedAt) < days * DAY_MS && Date.parse(c.decidedAt) <= now.getTime());
        const last30 = decidedWithin(30);
        const avg = last30.length
          ? Math.round((last30.reduce((s, c) => s + (Date.parse(c.decidedAt!) - Date.parse(c.submittedAt)) / DAY_MS, 0) / last30.length) * 10) / 10
          : null;
        return {
          officerId: id,
          name: u.name,
          open: mineOpen.length,
          byStatus: {
            UNDER_REVIEW: mine.filter((c) => c.status === 'UNDER_REVIEW').length,
            INFO_REQUESTED: mine.filter((c) => c.status === 'INFO_REQUESTED').length,
            APPROVED: mine.filter((c) => c.status === 'APPROVED').length,
          },
          slaBreaches: mineOpen.filter(breached).length,
          decidedLast7Days: decidedWithin(7).length,
          avgDaysToDecisionLast30: avg,
        };
      })
      .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));

    return {
      generatedAt: now.toISOString(),
      slaDays: SLA_DAYS,
      queue: { unassigned: queue.length, oldestAgeDays: queue.length ? Math.max(...queue.map((c) => this.ageDays(c))) : null },
      waitingOnClaimant: { count: waiting.length, oldestWaitingDays: waitDays.length ? Math.max(...waitDays) : null },
      totals: { open: open.length, slaBreaches: open.filter(breached).length },
      officers,
    };
  }

  private exposure(user: User) {
    requireRole(user, 'LEAD');
    const fmt = (n: number) => n.toFixed(2);
    const markets = MARKETS.map((m) => {
      const open = this.state.claims.filter((c) => c.marketCode === m.code && OPEN.includes(c.status));
      const sum = (cs: DemoClaim[]) => fmt(cs.reduce((s, c) => s + c.reserveAmount, 0));
      const bucket = (c: DemoClaim) => {
        const age = this.ageDays(c);
        return age <= 7 ? '0-7d' : age <= 30 ? '8-30d' : '31d+';
      };
      return {
        marketCode: m.code,
        marketName: m.name,
        currency: m.currency,
        openClaims: open.length,
        totalReserve: sum(open),
        byType: { MOTOR: sum(open.filter((c) => c.type === 'MOTOR')), PROPERTY: sum(open.filter((c) => c.type === 'PROPERTY')) },
        byStatus: Object.fromEntries(OPEN.map((s) => [s, sum(open.filter((c) => c.status === s))])),
        ageing: Object.fromEntries(['0-7d', '8-30d', '31d+'].map((b) => [b, sum(open.filter((c) => bucket(c) === b))])),
      };
    });
    return { generatedAt: this.clock().toISOString(), markets };
  }

  // -------------------------------------------------------------------------------- helpers

  private now(): string {
    return this.clock().toISOString();
  }

  private currentUser(id: string | null): User {
    if (!id) throw new ApiError(401, 'Unauthenticated', 'Missing X-User-Id header');
    const u = USERS[id.trim()];
    if (!u) throw new ApiError(401, 'Unauthenticated', `Unknown user ${id}`);
    return { id: id.trim(), ...u };
  }

  private load(id: string): DemoClaim {
    const c = this.state.claims.find((x) => x.id === id);
    if (!c) throw notFound(`Claim ${id} not found`);
    return c;
  }

  /** Claimant commands: another claimant's claim is a 404, so ids cannot be probed. */
  private loadOwn(user: User, id: string): DemoClaim {
    requireRole(user, 'CLAIMANT');
    const c = this.load(id);
    if (c.claimantId !== user.id) throw notFound(`Claim ${id} not found`);
    return c;
  }

  /** A lead on any claim, an officer only on claims assigned to them. */
  private loadForStaff(user: User, id: string): DemoClaim {
    requireRole(user, 'OFFICER', 'LEAD');
    const c = this.load(id);
    if (user.role === 'OFFICER' && c.assigneeId !== user.id) throw forbidden('Claim is not assigned to you');
    return c;
  }

  private checkVersion(c: DemoClaim, body: Record<string, unknown>): void {
    const expected = body['version'];
    if (typeof expected !== 'number') {
      throw new ApiError(400, 'Validation failed', '1 field is invalid', [{ field: 'version', message: 'must not be null' }]);
    }
    if (expected !== c.version) {
      throw conflict(`Claim was changed by someone else: expected version ${expected} but current version is ${c.version}. Reload and try again.`);
    }
  }

  private transition(c: DemoClaim, target: Status, actorId: string, reason: string | null, now: string): void {
    if (!ALLOWED_NEXT[c.status].includes(target)) throw conflict(`Cannot move a claim from ${c.status} to ${target}`);
    c.history.push({ fromStatus: c.status, toStatus: target, actorId, reason, occurredAt: now });
    c.status = target;
    c.updatedAt = now;
  }

  private save(c: DemoClaim, staff: boolean) {
    c.version++;
    return this.detail(c, staff);
  }

  private notify(c: DemoClaim, eventType: string, message: string, userId = c.claimantId): void {
    this.state.notifications.push({ id: this.newId(), userId, claimId: c.id, eventType, message, createdAt: this.now(), read: false });
  }
}

interface User {
  id: string;
  name: string;
  role: Role;
}

function requireRole(user: User, ...roles: Role[]): void {
  if (!roles.includes(user.role)) throw forbidden(`This action requires role [${roles.join(', ')}]`);
}

function requiredText(body: Record<string, unknown>, field: string): string {
  const v = body[field];
  if (typeof v !== 'string' || !v.trim()) {
    throw new ApiError(400, 'Validation failed', '1 field is invalid', [{ field, message: 'must not be blank' }]);
  }
  if (v.length > 4000) {
    throw new ApiError(400, 'Validation failed', '1 field is invalid', [{ field, message: 'size must be between 0 and 4000' }]);
  }
  return v.trim();
}

/** A number with at most two decimals, or null. */
function money(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

function notificationView(n: DemoNotification) {
  return { id: n.id, claimId: n.claimId, eventType: n.eventType, message: n.message, createdAt: n.createdAt, read: n.read };
}

function byAsc<T>(key: (t: T) => string) {
  return (a: T, b: T) => key(a).localeCompare(key(b));
}

function byDesc<T>(key: (t: T) => string) {
  return (a: T, b: T) => key(b).localeCompare(key(a));
}
