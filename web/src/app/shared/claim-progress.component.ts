import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { ClaimDetail } from '../api/models/claim-detail';

export type StepState = 'done' | 'current' | 'upcoming' | 'stopped';

export interface ProgressStep {
  label: string;
  state: StepState;
  /** When the step was reached, from the claim's status history. */
  at?: string;
}

export interface ClaimProgress {
  steps: ProgressStep[];
  /** What happens next, in the claimant's words. */
  next: string;
  /** The claimant has to do something (answer a question). */
  needsAction: boolean;
}

/**
 * Where a claim is, for the claimant: Reported → In review → Decision → Paid.
 * Display only. Which actions exist still comes from the API's allowedNext (ADR-13); this maps the
 * current status onto four plain-language steps and takes the dates from the claim's history.
 */
export function claimProgress(
  c: Pick<ClaimDetail, 'status' | 'history' | 'submittedAt' | 'decidedAt' | 'settledAt'>,
): ClaimProgress {
  const reached = (...statuses: string[]) =>
    (c.history ?? []).find((h) => statuses.includes(h.toStatus ?? ''))?.occurredAt;

  const reported: ProgressStep = {
    label: 'Reported',
    state: 'done',
    at: c.submittedAt ?? reached('SUBMITTED'),
  };
  const review: ProgressStep = {
    label: 'In review',
    state: 'upcoming',
    at: reached('UNDER_REVIEW'),
  };
  const decision: ProgressStep = {
    label: 'Decision',
    state: 'upcoming',
    at: c.decidedAt ?? reached('APPROVED', 'REJECTED'),
  };
  const paid: ProgressStep = {
    label: 'Paid',
    state: 'upcoming',
    at: c.settledAt ?? reached('SETTLED'),
  };
  const steps = [reported, review, decision, paid];

  switch (c.status) {
    case 'SUBMITTED':
      review.state = 'current';
      return {
        steps,
        next: 'Your claim is waiting for a claims officer to pick it up.',
        needsAction: false,
      };
    case 'UNDER_REVIEW':
      review.state = 'current';
      return { steps, next: 'A claims officer is assessing your claim.', needsAction: false };
    case 'INFO_REQUESTED':
      review.state = 'current';
      return {
        steps,
        next: 'We need more information from you before we can continue. Please answer the question below.',
        needsAction: true,
      };
    case 'APPROVED':
      review.state = 'done';
      decision.state = 'done';
      decision.label = 'Approved';
      paid.state = 'current';
      return {
        steps,
        next: 'Your claim is approved. Payment is being arranged.',
        needsAction: false,
      };
    case 'SETTLED':
      review.state = decision.state = paid.state = 'done';
      decision.label = 'Approved';
      return {
        steps,
        next: 'Your claim is settled and payment has been made.',
        needsAction: false,
      };
    case 'REJECTED':
      review.state = 'done';
      decision.state = 'stopped';
      decision.label = 'Rejected';
      return {
        steps: [reported, review, decision],
        next: 'Your claim was not approved. The reason is shown below.',
        needsAction: false,
      };
    case 'WITHDRAWN': {
      // Stop the line where the claim was: reviewed or not
      const wasReviewed = review.at != null;
      if (wasReviewed) review.state = 'done';
      const withdrawn: ProgressStep = {
        label: 'Withdrawn',
        state: 'stopped',
        at: reached('WITHDRAWN'),
      };
      return {
        steps: wasReviewed ? [reported, review, withdrawn] : [reported, withdrawn],
        next: 'You withdrew this claim. No further action will be taken.',
        needsAction: false,
      };
    }
    default:
      return { steps, next: '', needsAction: false };
  }
}

@Component({
  selector: 'app-claim-progress',
  imports: [DatePipe],
  template: `
    @let p = progress();
    <ol class="steps" aria-label="Claim progress">
      @for (s of p.steps; track s.label; let last = $last) {
        <li [class]="s.state" [attr.aria-current]="s.state === 'current' ? 'step' : null">
          <span class="dot" aria-hidden="true">{{
            s.state === 'done' ? '✓' : s.state === 'stopped' ? '✕' : ''
          }}</span>
          <span class="label">{{ s.label }}</span>
          @if (s.at && s.state !== 'upcoming') {
            <span class="at">{{ s.at | date: 'd MMM' }}</span>
          }
          <span class="visually-hidden">({{ stateText[s.state] }})</span>
        </li>
      }
    </ol>
    @if (p.next) {
      <p class="next" [class.action]="p.needsAction">{{ p.next }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .steps {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
    }
    li {
      flex: 1;
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      text-align: center;
    }
    /* connector to the previous step */
    li + li::before {
      content: '';
      position: absolute;
      top: 13px;
      right: 50%;
      width: 100%;
      height: 2px;
      background: var(--border);
      z-index: 0;
    }
    li.done + li::before,
    li.done + li.current::before,
    li.done + li.stopped::before {
      background: var(--accent);
    }
    .dot {
      position: relative;
      z-index: 1;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      font-size: 0.8rem;
      font-weight: 700;
      background: var(--surface);
      border: 2px solid var(--border);
      color: white;
    }
    .done .dot {
      background: var(--accent);
      border-color: var(--accent);
    }
    .current .dot {
      border-color: var(--accent);
      box-shadow: 0 0 0 4px var(--accent-soft);
    }
    .current .dot::after {
      content: '';
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--accent);
    }
    .stopped .dot {
      background: var(--text-muted);
      border-color: var(--text-muted);
    }
    .label {
      font-size: 0.85rem;
      font-weight: 600;
    }
    .upcoming .label {
      color: var(--text-muted);
      font-weight: 500;
    }
    .at {
      font-size: 0.75rem;
      color: var(--text-muted);
    }
    .next {
      margin: var(--space-4) 0 0;
      padding: var(--space-3);
      border-radius: var(--radius);
      background: var(--bg);
    }
    .next.action {
      background: var(--warning-soft);
      color: var(--warning);
      font-weight: 600;
    }
  `,
})
export class ClaimProgressComponent {
  readonly claim = input.required<ClaimDetail>();
  protected readonly progress = computed(() => claimProgress(this.claim()));
  protected readonly stateText: Record<StepState, string> = {
    done: 'done',
    current: 'in progress',
    upcoming: 'not yet',
    stopped: 'ended',
  };
}
