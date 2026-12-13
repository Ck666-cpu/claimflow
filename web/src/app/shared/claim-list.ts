import { Component, computed, input, model } from '@angular/core';
import { ClaimSummary } from '../api/models/claim-summary';
import { CLAIM_TYPE_LABELS, marketName } from '../core/markets';
import { userName } from '../core/users';
import { STATUS_LABELS, ClaimStatus } from './status-badge.component';

/**
 * Client-side search and sorting for claim lists. The list endpoints are unpaged at demo volumes,
 * so filtering what is already loaded is enough; with paging this moves to query parameters.
 * Amounts are deliberately not sortable: a list mixes currencies, and they are never compared.
 */

export type SortDir = 'asc' | 'desc';
export interface SortState<K extends string = string> {
  key: K;
  dir: SortDir;
}

/** True if every word of the query appears in the claim's reference, status, type, market or assignee. */
export function matchesQuery(c: ClaimSummary, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return true;
  }
  const haystack = [
    c.referenceNo,
    STATUS_LABELS[c.status as ClaimStatus],
    CLAIM_TYPE_LABELS[c.type ?? ''],
    marketName(c.marketCode),
    c.marketCode,
    c.currency,
    c.assigneeId ? userName(c.assigneeId) : 'unassigned',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return words.every((w) => haystack.includes(w));
}

/** Stable sort by one value; missing values go last whatever the direction. */
export function sortBy<T>(
  items: readonly T[],
  value: (item: T) => string | number | null | undefined,
  dir: SortDir,
): T[] {
  const sign = dir === 'asc' ? 1 : -1;
  return items
    .map((item, index) => ({ item, index, v: value(item) }))
    .sort((a, b) => {
      if (a.v == null || a.v === '') return b.v == null || b.v === '' ? a.index - b.index : 1;
      if (b.v == null || b.v === '') return -1;
      const cmp =
        typeof a.v === 'number' && typeof b.v === 'number'
          ? a.v - b.v
          : String(a.v).localeCompare(String(b.v));
      return cmp !== 0 ? cmp * sign : a.index - b.index;
    })
    .map((x) => x.item);
}

/** Clicking the current column flips the direction; a new column starts ascending. */
export function toggleSort<K extends string>(current: SortState<K>, key: K): SortState<K> {
  return current.key === key
    ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
    : { key, dir: 'asc' };
}

/**
 * A sortable column header: <th app-sort-header key="age" [(sort)]="sort">Age</th>.
 * Announces the direction to screen readers through aria-sort.
 */
@Component({
  selector: 'th[app-sort-header]',
  host: { '[attr.aria-sort]': 'ariaSort()' },
  template: `
    <button type="button" class="sort" (click)="sort.set(toggle(sort(), key()))">
      <ng-content />
      <span class="arrow" aria-hidden="true">{{
        active() ? (sort().dir === 'asc' ? '▲' : '▼') : '↕'
      }}</span>
    </button>
  `,
  styles: `
    .sort {
      all: unset;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font: inherit;
      color: inherit;
      text-transform: inherit;
      letter-spacing: inherit;
    }
    .sort:hover {
      color: var(--text);
    }
    .sort:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
      border-radius: 2px;
    }
    .arrow {
      font-size: 0.65rem;
      opacity: 0.5;
    }
    :host([aria-sort='ascending']) .arrow,
    :host([aria-sort='descending']) .arrow {
      opacity: 1;
      color: var(--accent);
    }
  `,
})
export class SortHeaderComponent {
  readonly key = input.required<string>();
  readonly sort = model.required<SortState>();
  protected readonly toggle = toggleSort;
  protected readonly active = computed(() => this.sort().key === this.key());
  protected readonly ariaSort = computed(() =>
    this.active() ? (this.sort().dir === 'asc' ? 'ascending' : 'descending') : 'none',
  );
}

/** Search input with a result count, used above every claim list. */
@Component({
  selector: 'app-list-search',
  template: `
    <div class="search">
      <input
        type="search"
        [value]="query()"
        (input)="query.set($any($event.target).value)"
        [placeholder]="placeholder()"
        [attr.aria-label]="placeholder()"
      />
      <span class="muted count" aria-live="polite">{{ shown() }} of {{ total() }}</span>
    </div>
  `,
  styles: `
    .search {
      display: flex;
      align-items: center;
      gap: var(--space-3);
    }
    input {
      max-width: 320px;
    }
    .count {
      font-size: 0.85rem;
      white-space: nowrap;
    }
  `,
})
export class ListSearchComponent {
  readonly query = model('');
  readonly shown = input(0);
  readonly total = input(0);
  readonly placeholder = input('Search claims…');
}
