import Decimal from 'decimal.js-light';
import {key, type MetricValue} from './report.ts';

// One scope per centre in the database. The legacy single scope
// 'community_care' held all Bukit Batok data; migration
// 202612020002 moves it under 'bukit_batok' and retires the legacy scope.
export type CentreId = 'bukit_batok' | 'nanyang';
export type CentreView = CentreId | 'total';

export const centreScopes: CentreId[] = ['bukit_batok', 'nanyang'];
export const centreLabels: Record<CentreId, string> = {
  bukit_batok: 'Bukit Batok',
  nanyang: 'Nanyang',
};

export function isTotalView(view: CentreView): view is 'total' {
  return view === 'total';
}

// The scopes a view reads. A centre view reads its own scope; the Total
// view reads both and combines them in code (see combineMetricValues).
export function scopesForView(view: CentreView): CentreId[] {
  return view === 'total' ? [...centreScopes] : [view];
}

export function viewLabel(view: CentreView): string {
  return view === 'total' ? 'All centres (Total)' : centreLabels[view];
}

// Group fetched rows by each row's own stored scope. The import dialog
// needs both centres' saved values whichever centre is open; grouping by
// the row's scope (rather than by which query returned it) means a centre
// can never silently end up with the other centre's rows, or none.
export function rowsByCentre<T extends {scope?: string}>(rows: T[]): Record<CentreId, T[]> {
  const grouped: Record<CentreId, T[]> = {bukit_batok: [], nanyang: []};
  for (const row of rows) {
    if (row.scope === 'bukit_batok' || row.scope === 'nanyang') grouped[row.scope].push(row);
  }
  return grouped;
}

export function metricValuesByCentre(
  rows: MetricValue[],
): Record<CentreId, Map<string, MetricValue>> {
  const grouped = rowsByCentre(rows);
  return {
    bukit_batok: new Map(grouped.bukit_batok.map(row => [key(row.metric_id, row.period), row])),
    nanyang: new Map(grouped.nanyang.map(row => [key(row.metric_id, row.period), row])),
  };
}

// Human label for a stored scope value. Unknown or missing scopes fall
// back to the raw value so a merged source line never goes blank.
export function centreLabelFor(scope: string | undefined): string {
  if (scope === 'total') return 'Total';
  if (scope === 'bukit_batok' || scope === 'nanyang') return centreLabels[scope];
  return scope ?? '';
}

const sum = (numbers: number[]) => numbers.reduce((total, number) => total.plus(number), new Decimal(0)).toNumber();

// Combine the per-centre rows of the Total view into one row per
// (metric, period). Values add across centres; a month with a value from
// only one centre keeps that centre's value, and a month with no value
// from either centre stays blank (null). Sources and remarks keep both
// centres' lines, labelled, so the combined row can still be traced back.
// The combined rows carry scope 'total' and the latest updated_at of
// their parts; they are read-only — editing always happens in a centre
// view, so the combined updated_at is never used for a save.
export function combineMetricValues(values: MetricValue[]): MetricValue[] {
  const groups = new Map<string, MetricValue[]>();
  for (const row of values) {
    const group = groups.get(key(row.metric_id, row.period)) ?? [];
    group.push(row);
    groups.set(key(row.metric_id, row.period), group);
  }
  return [...groups.values()].map(rows => {
    const numbers = rows.map(row => row.value).filter((value): value is number => typeof value === 'number');
    const sources = [...new Set(rows.filter(row => row.source).map(row => centreLabelFor(row.scope) + ': ' + row.source))];
    const remarks = [...new Set(rows.filter(row => row.remarks).map(row => centreLabelFor(row.scope) + ': ' + row.remarks))];
    return {
      metric_id: rows[0].metric_id,
      period: rows[0].period,
      value: numbers.length ? sum(numbers) : null,
      source: sources.join(' · '),
      remarks: remarks.join(' · '),
      updated_at: rows.map(row => row.updated_at).sort().at(-1) ?? '',
      scope: 'total',
    };
  });
}
