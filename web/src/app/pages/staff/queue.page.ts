import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ClaimSummary } from '../../api/models/claim-summary';
import { ClaimsApi } from '../../core/claims-api.service';
import { ErrorBannerService } from '../../core/error-banner.service';
import { CLAIM_TYPE_LABELS, marketName } from '../../core/markets';
import { pollWhileVisible } from '../../core/polling';
import { SessionService } from '../../core/session.service';
import { ListSearchComponent, SortHeaderComponent, SortState, matchesQuery, sortBy } from '../../shared/claim-list';
import { MoneyPipe } from '../../shared/money.pipe';
import { SkeletonRowsComponent } from '../../shared/skeleton.component';

/** Unassigned SUBMITTED claims, oldest first. Officers pick claims up here; leads assign from the workbench. */
@Component({
  selector: 'app-queue-page',
  imports: [MoneyPipe, ListSearchComponent, SortHeaderComponent, SkeletonRowsComponent],
  template: `
    <div class="title-row">
      <div>
        <h1>Unassigned queue</h1>
        <p class="muted subtitle">Submitted claims nobody has picked up yet, oldest first.</p>
      </div>
      @if (loaded() && claims().length > 0) {
        <app-list-search [(query)]="query" [shown]="visible().length" [total]="claims().length" />
      }
    </div>
    @if (!loaded()) {
      <app-skeleton-rows />
    } @else if (claims().length === 0) {
      <div class="card empty-state">
        <strong>The queue is empty.</strong>
        <span class="muted">Nothing is waiting to be picked up. New claims appear here within 15 seconds.</span>
      </div>
    } @else if (visible().length === 0) {
      <div class="card muted">No claims in the queue match “{{ query() }}”.</div>
    } @else {
      <div class="table-wrap"><table>
        <thead>
          <tr>
            <th app-sort-header key="ref" [(sort)]="sort">Reference</th>
            <th app-sort-header key="type" [(sort)]="sort" class="hide-sm">Type</th>
            <th app-sort-header key="market" [(sort)]="sort">Market</th>
            <th class="num">Claimed</th>
            <th app-sort-header key="age" [(sort)]="sort" class="num">Age</th>
            @if (isOfficer) { <th><span class="visually-hidden">Action</span></th> }
          </tr>
        </thead>
        <tbody>
          @for (c of visible(); track c.id) {
            <tr class="clickable" tabindex="0" (click)="open(c)" (keydown.enter)="open(c)">
              <td><strong>{{ c.referenceNo }}</strong></td>
              <td class="hide-sm">{{ types[c.type ?? ''] }}</td>
              <td>{{ market(c.marketCode) }}</td>
              <td class="num">{{ c.claimedAmount | money: c.currency }}</td>
              <td class="num" [class.breach]="c.slaBreached" [title]="c.slaBreached ? 'Older than the SLA' : ''">
                {{ c.ageDays }} {{ c.ageDays === 1 ? 'day' : 'days' }}
              </td>
              @if (isOfficer) {
                <td class="num">
                  <button type="button" [disabled]="picking() === c.id" (click)="pickUp(c, $event)">
                    {{ picking() === c.id ? 'Picking up…' : 'Pick up' }}
                  </button>
                </td>
              }
            </tr>
          }
        </tbody>
      </table></div>
    }
  `,
})
export class QueuePage {
  private readonly api = inject(ClaimsApi);
  private readonly router = inject(Router);
  private readonly banners = inject(ErrorBannerService);

  protected readonly isOfficer = inject(SessionService).role() === 'OFFICER';
  protected readonly claims = signal<ClaimSummary[]>([]);
  protected readonly loaded = signal(false);
  protected readonly picking = signal<string | null>(null);
  protected readonly types = CLAIM_TYPE_LABELS;
  protected readonly market = marketName;
  protected readonly query = signal('');
  /** Oldest first, as the backend orders it: the claim closest to its SLA is on top. */
  protected readonly sort = signal<SortState>({ key: 'age', dir: 'desc' });
  protected readonly visible = computed(() => {
    const { key, dir } = this.sort();
    const value = (c: ClaimSummary) =>
      key === 'ref' ? c.referenceNo : key === 'type' ? this.types[c.type ?? ''] : key === 'market' ? marketName(c.marketCode) : c.ageDays;
    return sortBy(this.claims().filter((c) => matchesQuery(c, this.query())), value, dir);
  });

  constructor() {
    this.refresh();
    pollWhileVisible(() => this.refresh());
  }

  protected open(c: ClaimSummary): void {
    this.router.navigate(['/work/claims', c.id]);
  }

  protected async pickUp(c: ClaimSummary, event: Event): Promise<void> {
    event.stopPropagation();
    this.picking.set(c.id!);
    try {
      const claim = await this.api.assign(c.id!, c.version!);
      this.banners.success(`You picked up ${claim.referenceNo}`);
      await this.router.navigate(['/work/claims', claim.id]);
    } catch (e) {
      if (!(e instanceof HttpErrorResponse)) {
        throw e;
      }
      this.refresh(); // someone else was faster (409): the banner says so, the list drops the claim
    } finally {
      this.picking.set(null);
    }
  }

  private refresh(): void {
    this.api.search({ unassigned: true }).then(
      (list) => {
        this.claims.set(list);
        this.loaded.set(true);
      },
      () => this.loaded.set(true),
    );
  }
}
