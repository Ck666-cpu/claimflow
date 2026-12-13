import { ClaimSummary } from '../api/models/claim-summary';
import { matchesQuery, sortBy, toggleSort } from './claim-list';

describe('claim list helpers', () => {
  const ben = '00000000-0000-0000-0000-000000000011';
  const claim: ClaimSummary = {
    referenceNo: 'CLM-000004', status: 'INFO_REQUESTED', type: 'PROPERTY', marketCode: 'SG', currency: 'SGD', assigneeId: ben,
  };

  it('matches every word against reference, status label, type, market and assignee name', () => {
    expect(matchesQuery(claim, '')).toBe(true);
    expect(matchesQuery(claim, 'clm-000004')).toBe(true);
    expect(matchesQuery(claim, 'info requested')).toBe(true);
    expect(matchesQuery(claim, 'singapore property')).toBe(true);
    expect(matchesQuery(claim, 'ben')).toBe(true);
    expect(matchesQuery(claim, 'singapore motor')).toBe(false);
    expect(matchesQuery({ ...claim, assigneeId: undefined }, 'unassigned')).toBe(true);
  });

  it('sorts numbers and text in both directions and keeps missing values last', () => {
    const items = [{ v: 3 }, { v: undefined }, { v: 10 }, { v: 1 }];
    expect(sortBy(items, (i) => i.v, 'asc').map((i) => i.v)).toEqual([1, 3, 10, undefined]);
    expect(sortBy(items, (i) => i.v, 'desc').map((i) => i.v)).toEqual([10, 3, 1, undefined]);
    expect(sortBy([{ s: 'b' }, { s: 'a' }], (i) => i.s, 'asc').map((i) => i.s)).toEqual(['a', 'b']);
  });

  it('is stable for equal values', () => {
    const items = [{ id: 'x', v: 1 }, { id: 'y', v: 1 }, { id: 'z', v: 1 }];
    expect(sortBy(items, (i) => i.v, 'desc').map((i) => i.id)).toEqual(['x', 'y', 'z']);
  });

  it('flips direction on the same column and starts ascending on a new one', () => {
    expect(toggleSort({ key: 'age', dir: 'desc' }, 'age')).toEqual({ key: 'age', dir: 'asc' });
    expect(toggleSort({ key: 'age', dir: 'desc' }, 'ref')).toEqual({ key: 'ref', dir: 'asc' });
  });
});
