import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Search$Params } from '../../api/fn/claims/search';
import { ClaimSummary } from '../../api/models/claim-summary';
import { ClaimsApi } from '../../core/claims-api.service';
import { pollWhileVisible } from '../../core/polling';
import { SessionService } from '../../core/session.service';
import { userName } from '../../core/users';
import { ListSearchComponent, SortHeaderComponent, SortState, matchesQuery, sortBy } from '../../shared/claim-list';
import { MoneyPipe } from '../../shared/money.pipe';
import { SkeletonRowsComponent } from '../../shared/skeleton.component';
import { ClaimStatus, STATUS_LABELS, StatusBadgeComponent } from '../../shared/status-badge.component';

/**
 * Officers: the claims assigned to them (GET /claims?assignee=me, open ones by default).
 * Leads: every claim, open by default (GET /claims?status=…).
 * The status and SLA filters live in the URL (?status=INFO_REQUESTED&sla=breached), so the dashboard
 * tiles link straight to a filtered list and a filtered view survives a reload.
 */
@Component({
  selector: 'app-work-list-page',
  imports: [FormsModule, MoneyPipe, StatusBadgeComponent, ListSearchComponent, SortHeaderComponent, SkeletonRowsComponent],
  template: `
    <div class="title-row">
      <div>
        <h1>{{ isLead ? 'Claims' : 'My claims' }}</h1>
        <p class="muted subtitle">{{ isLead ? 'Every claim, across officers and markets.' : 'Claims assigned to you.' }}</p>
      </div>
      <div class="filters">
        <label class="filter">
          Status
          <select [ngModel]="statusFilter()" (ngModelChange)="setFilter({ status: $event || null })">
            <option value="">All open</option>
            @for (s of statuses; track s) {
              <option [value]="s">{{ labels[s] }}</option>
            }
          </select>
        </label>
        <label class="filter check">
          <input type="checkbox" [ngModel]="slaOnly()" (ngModelChange)="setFilter({ sla: $event ? 'breached' : null })" />
          SLA breached only
        </label>
      </div>
    </div>

    @if (loaded() && claims().length > 0) {
      <app-list-search [(query)]="query" [shown]="visible().length" [total]="claims().length" />
    }

    @if (!loaded()) {
      <app-skeleton-rows />
    } @else if (visible().length === 0) {
      <div class="card empty-state">
        @if (claims().length === 0 && !statusFilter() && !isLead) {
          <strong>Nothing assigned to you.</strong>
          <span class="muted">Pick up a claim from the queue to start.</span>
        } @else {
          <strong>No claims match these filters.</strong>
          @if (statusFilter() || slaOnly() || query()) {
            <button type="button" class="secondary" (click)="clearFilters()">Clear filters</button>
          }
        }
      </div>
    } @else {
      <div class="table-wrap"><table>
        <thead>
          <tr>
            <th app-sort-header key="ref" [(sort)]="sort">Reference</th>
            <th app-sort-header key="status" [(sort)]="sort">Status</th>
            @if (isLead) { <th app-sort-header key="assignee" [(sort)]="sort">Assigned to</th> }
            <th class="num hide-sm">Claimed</th>
            <th class="num">Reserve</th>
            <th app-sort-header key="age" [(sort)]="sort" class="num">Age</th>
            <th>SLA</th>
          </tr>
        </thead>
        <tbody>
          @for (c of visible(); track c.id) {
            <tr class="clickable" tabindex="0" (click)="open(c)" (keydown.enter)="open(c)">
              <td><strong>{{ c.referenceNo }}</strong></td>
              <td><app-status-badge [status]="c.status" /></td>
              @if (isLead) { <td>{{ c.assigneeId ? user(c.assigneeId) : '—' }}</td> }
              <td class="num hide-sm">{{ c.claimedAmount | money: c.currency }}</td>
              <td class="num">{{ c.reserveAmount | money: c.currency }}</td>
              <td class="num">{{ c.ageDays }}d</td>
              <td>@if (c.slaBreached) { <span class="breach">Breached</span> }</td>
            </tr>
          }
        </tbody>
      </table></div>
    }
  `,
  styles: `
    .filters { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-4); }
    .filter { flex-direction: row; align-items: center; gap: var(--space-2); font-weight: 400; }
    .filter select, .filter.check input { width: auto; }
  `,
})
export class WorkListPage {
  private readonly api = inject(ClaimsApi);
  private readonly router = inject(Router);

  /** Query parameters (withComponentInputBinding). */
  readonly status = input<string | undefined>();
  readonly sla = input<string | undefined>();

  protected readonly isLead = inject(SessionService).role() === 'LEAD';
  protected readonly claims = signal<ClaimSummary[]>([]);
  protected readonly loaded = signal(false);
  protected readonly statuses = Object.keys(STATUS_LABELS) as ClaimStatus[];
  protected readonly labels = STATUS_LABELS;
  protected readonly user = userName;
  protected readonly query = signal('');
  protected readonly sort = signal<SortState>({ key: 'age', dir: 'desc' });

  protected readonly statusFilter = computed<ClaimStatus | ''>(() => {
    const s = this.status();
    return s && s in STATUS_LABELS ? (s as ClaimStatus) : '';
  });
  protected readonly slaOnly = computed(() => this.sla() === 'breached');

  protected readonly visible = computed(() => {
    const { key, dir } = this.sort();
    const value = (c: ClaimSummary) =>
      key === 'ref'
        ? c.referenceNo
        : key === 'status'
          ? this.statuses.indexOf(c.status as ClaimStatus) // lifecycle order, not alphabetical
          : key === 'assignee'
            ? (c.assigneeId ? userName(c.assigneeId) : null)
            : c.ageDays;
    const filtered = this.claims().filter((c) => (!this.slaOnly() || c.slaBreached) && matchesQuery(c, this.query()));
    return sortBy(filtered, value, dir);
  });

  constructor() {
    // Load, and reload whenever the status in the URL changes (the SLA filter is applied client-side)
    effect(() => {
      this.statusFilter();
      untracked(() => {
        this.loaded.set(false);
        this.refresh();
      });
    });
    pollWhileVisible(() => this.refresh());
  }

  protected setFilter(change: { status?: string | null; sla?: string | null }): void {
    this.router.navigate([], { queryParams: change, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected clearFilters(): void {
    this.query.set('');
    this.setFilter({ status: null, sla: null });
  }

  protected open(c: ClaimSummary): void {
    this.router.navigate(['/work/claims', c.id]);
  }

  private refresh(): void {
    const status = this.statusFilter();
    // No status = the backend's default (open claims)
    const statuses = status ? [status] : undefined;
    const params: Search$Params = this.isLead ? { status: statuses } : { assignee: 'me', status: statuses };
    this.api.search(params).then(
      (list) => {
        if (status === this.statusFilter()) {
          this.claims.set(list);
          this.loaded.set(true);
        }
      },
      () => this.loaded.set(true),
    );
  }
}
