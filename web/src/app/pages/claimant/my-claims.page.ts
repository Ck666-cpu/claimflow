import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ClaimSummary } from '../../api/models/claim-summary';
import { ClaimsApi } from '../../core/claims-api.service';
import { CLAIM_TYPE_LABELS, marketName } from '../../core/markets';
import { pollWhileVisible } from '../../core/polling';
import { ListSearchComponent, matchesQuery } from '../../shared/claim-list';
import { MoneyPipe } from '../../shared/money.pipe';
import { SkeletonRowsComponent } from '../../shared/skeleton.component';
import { RelativeDaysPipe } from '../../shared/relative-days.pipe';
import { StatusBadgeComponent } from '../../shared/status-badge.component';

@Component({
  selector: 'app-my-claims-page',
  imports: [RouterLink, MoneyPipe, RelativeDaysPipe, StatusBadgeComponent, ListSearchComponent, SkeletonRowsComponent],
  template: `
    <div class="title-row">
      <h1>My claims</h1>
      @if (claims().length > 0) {
        <a class="button" routerLink="/claims/new">Report an incident</a>
      }
    </div>

    @if (!loaded()) {
      <app-skeleton-rows />
    } @else if (claims().length === 0) {
      <div class="card empty-state">
        <strong>You have no claims yet.</strong>
        <span class="muted">Report an incident and you will get a reference number straight away.</span>
        <a class="button" routerLink="/claims/new">Report an incident</a>
      </div>
    } @else {
      <div class="toolbar">
        <div class="chips" role="group" aria-label="Show">
          @for (f of filters; track f.key) {
            <button type="button" class="chip" [attr.aria-pressed]="filter() === f.key" (click)="filter.set(f.key)">
              {{ f.label }}<span class="n">{{ count(f.key) }}</span>
            </button>
          }
        </div>
        <app-list-search [(query)]="query" [shown]="visible().length" [total]="claims().length" placeholder="Search reference, market…" />
      </div>
      @if (visible().length === 0) {
        <div class="card muted">No claims match.</div>
      } @else {
      <div class="table-wrap"><table>
        <thead>
          <tr>
            <th>Reference</th><th class="hide-sm">Type</th><th class="hide-sm">Market</th><th class="num">Claimed</th>
            <th>Status</th><th class="hide-sm">Submitted</th><th class="hide-sm">Last updated</th>
          </tr>
        </thead>
        <tbody>
          @for (c of visible(); track c.id) {
            <tr class="clickable" tabindex="0" (click)="open(c)" (keydown.enter)="open(c)">
              <td><strong>{{ c.referenceNo }}</strong></td>
              <td class="hide-sm">{{ types[c.type ?? ''] }}</td>
              <td class="hide-sm">{{ market(c.marketCode) }}</td>
              <td class="num">{{ c.claimedAmount | money: c.currency }}</td>
              <td><app-status-badge [status]="c.status" /></td>
              <td class="hide-sm">{{ c.submittedAt | relativeDays }}</td>
              <td class="hide-sm">{{ c.updatedAt | relativeDays }}</td>
            </tr>
          }
        </tbody>
      </table></div>
      }
    }
  `,
  styles: `
    .toolbar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: var(--space-3); }
  `,
})
export class MyClaimsPage {
  private readonly api = inject(ClaimsApi);
  private readonly router = inject(Router);

  protected readonly claims = signal<ClaimSummary[]>([]);
  protected readonly loaded = signal(false);
  protected readonly types = CLAIM_TYPE_LABELS;
  protected readonly market = marketName;
  protected readonly query = signal('');
  protected readonly filter = signal<Filter>('all');
  protected readonly filters: { key: Filter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'open', label: 'In progress' },
    { key: 'closed', label: 'Closed' },
  ];
  protected readonly visible = computed(() => this.claims().filter((c) => inFilter(c, this.filter()) && matchesQuery(c, this.query())));

  protected count(filter: Filter): number {
    return this.claims().filter((c) => inFilter(c, filter)).length;
  }

  constructor() {
    this.refresh();
    pollWhileVisible(() => this.refresh());
  }

  protected open(claim: ClaimSummary): void {
    this.router.navigate(['/claims', claim.id]);
  }

  private refresh(): void {
    this.api.mine().then(
      (list) => {
        this.claims.set(list);
        this.loaded.set(true);
      },
      () => this.loaded.set(true), // the interceptor shows the problem
    );
  }
}

type Filter = 'all' | 'open' | 'closed';

/** Closed = no further change expected: settled, rejected or withdrawn. */
const CLOSED = ['SETTLED', 'REJECTED', 'WITHDRAWN'];

function inFilter(c: ClaimSummary, filter: Filter): boolean {
  return filter === 'all' || (filter === 'closed') === CLOSED.includes(c.status ?? '');
}
