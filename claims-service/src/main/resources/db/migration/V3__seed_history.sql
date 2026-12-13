-- Status history for the seeded claims V2 left without it, so every claim's timeline is complete.
-- Times sit between V2's submitted_at and decided_at / settled_at; reasons match what Claim writes.
-- Metrics do not read this table, so the figures MetricsIT asserts are unchanged.

INSERT INTO claim_status_history (claim_id, from_status, to_status, actor_id, reason, occurred_at) VALUES
    -- CLM-000001 and CLM-000002: submitted, still in the queue
    ('10000000-0000-0000-0000-000000000001', NULL, 'SUBMITTED', '00000000-0000-0000-0000-000000000001', NULL, now() - interval '2 days'),
    ('10000000-0000-0000-0000-000000000002', NULL, 'SUBMITTED', '00000000-0000-0000-0000-000000000002', NULL, now() - interval '12 days'),

    -- CLM-000005: approved by Ben, waiting to be settled
    ('10000000-0000-0000-0000-000000000005', NULL, 'SUBMITTED', '00000000-0000-0000-0000-000000000001', NULL, now() - interval '25 days'),
    ('10000000-0000-0000-0000-000000000005', 'SUBMITTED', 'UNDER_REVIEW', '00000000-0000-0000-0000-000000000011',
     'Assigned to 00000000-0000-0000-0000-000000000011', now() - interval '22 days'),
    ('10000000-0000-0000-0000-000000000005', 'UNDER_REVIEW', 'APPROVED', '00000000-0000-0000-0000-000000000011',
     'Approved MYR 1100.00', now() - interval '3 days'),

    -- CLM-000006: approved and settled by Chitra
    ('10000000-0000-0000-0000-000000000006', NULL, 'SUBMITTED', '00000000-0000-0000-0000-000000000002', NULL, now() - interval '40 days'),
    ('10000000-0000-0000-0000-000000000006', 'SUBMITTED', 'UNDER_REVIEW', '00000000-0000-0000-0000-000000000012',
     'Assigned to 00000000-0000-0000-0000-000000000012', now() - interval '36 days'),
    ('10000000-0000-0000-0000-000000000006', 'UNDER_REVIEW', 'APPROVED', '00000000-0000-0000-0000-000000000012',
     'Approved AUD 4000.00', now() - interval '20 days'),
    ('10000000-0000-0000-0000-000000000006', 'APPROVED', 'SETTLED', '00000000-0000-0000-0000-000000000012',
     'Settled AUD 4000.00', now() - interval '15 days'),

    -- CLM-000007: rejected by Ben
    ('10000000-0000-0000-0000-000000000007', NULL, 'SUBMITTED', '00000000-0000-0000-0000-000000000001', NULL, now() - interval '30 days'),
    ('10000000-0000-0000-0000-000000000007', 'SUBMITTED', 'UNDER_REVIEW', '00000000-0000-0000-0000-000000000011',
     'Assigned to 00000000-0000-0000-0000-000000000011', now() - interval '28 days'),
    ('10000000-0000-0000-0000-000000000007', 'UNDER_REVIEW', 'REJECTED', '00000000-0000-0000-0000-000000000011',
     'Theft without forced entry is excluded under section 4.2.', now() - interval '22 days');
