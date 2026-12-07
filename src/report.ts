export type Metric = {
  id: string; section: string; group: string; label: string; unit: string;
  type: string; rule: string; cells: string[]; output: string; reference?: string | null;
  source?: string; note?: string; depends?: string[] | null;
};
export type RecordDefinition = {
  id: string; section: string; label: string; range: string;
  fields: string[]; types: string[]; limit: number;
  cells: string[][]; fixed_context?: Record<string, Record<string, string | undefined>>;
};
export type Provenance = {source: string; remarks: string; updated_at: string};
export type MetricValue = Provenance & {metric_id: string; period: number; value: number | null; scope?: string};
export type Narrative = Provenance & {record_type: string; slot: number; fields: (string | null)[]; scope?: string};
export type Result = {value: number | null; known: number; expected: number};
// Periods follow the financial year: period 1 is April, period 12 is
// March. The year selector shows FY{year} for that April–March year.
export const months = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
export const allMonths = months.map((_, i) => i + 1);
// Financial-year progress: months Apr–Dec belong to the financial year
// starting that calendar year; Jan–Mar belong to the financial year
// starting the previous calendar year (Dec 2026 → FY2026; Feb 2027 →
// FY2026; Apr 2027 → FY2027). The dashboard's year-progress note derives
// from this, so it follows automatically when a new financial year begins.
const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export type YearProgress = {year: number; elapsed: string; remaining: string | null};
function monthRange(startYear: number, startMonth: number, endYear: number, endMonth: number): string {
  if (startYear === endYear && startMonth === endMonth) return monthNames[startMonth] + ' ' + startYear;
  if (startYear === endYear) return monthNames[startMonth] + ' to ' + monthNames[endMonth] + ' ' + endYear;
  return monthNames[startMonth] + ' ' + startYear + ' to ' + monthNames[endMonth] + ' ' + endYear;
}
export function financialYearProgress(now: Date): YearProgress {
  const calYear = now.getFullYear();
  const month = now.getMonth();
  const year = month >= 3 ? calYear : calYear - 1;
  const elapsed = monthRange(year, 3, calYear, month);
  if (month === 2) return {year, elapsed, remaining: null};
  const next = month + 1;
  const remaining = monthRange(next === 12 ? calYear + 1 : calYear, next % 12, year + 1, 2);
  return {year, elapsed, remaining};
}
export function isCurrentFinancialYear(year: number, now: Date): boolean {
  return financialYearProgress(now).year === year;
}
export function yearProgressNote(progress: YearProgress): string {
  const first = `FY${progress.year} is in progress — figures cover ${progress.elapsed} so far.`;
  const second = progress.remaining ? ` ${progress.remaining} will be added as they occur.` : '';
  return first + second + ' The volunteer snapshot is taken in March, and the people count is interim until the year ends.';
}
export const key = (id: string, period: number) => id + ':' + period;
const sum = (numbers: number[]) => numbers.reduce((total, number) => total.plus(number), new Decimal(0)).toNumber();

export function createReport(metrics: Metric[], input: MetricValue[]) {
  const specs = new Map(metrics.map(m => [m.id, m]));
  const values = new Map(input.map(row => [key(row.metric_id, row.period), row]));
  const cache = new Map<string, Result>();

  function result(id: string, period: number): Result {
    const cacheKey = key(id, period);
    const prior = cache.get(cacheKey);
    if (prior) return prior;
    const metric = specs.get(id);
    if (!metric) throw new Error('Unknown metric definition');
    let stat: Result;
    if (metric.depends) {
      const parts = metric.depends.map(dependency => result(dependency, period));
      const known = parts.reduce((acc, part) => acc + part.known, 0);
      const expected = parts.reduce((acc, part) => acc + part.expected, 0);
      const [numerator, denominator] = parts;
      // A ratio uses the months with data, like a sum does. Requiring
      // known === expected hid every ratio whose inputs were entered for
      // only some months — including the volunteer age split, which is a
      // year-end snapshot by design (complete data, not partial data), so
      // its Female % rows read "—" on the full-year view while computing
      // fine on the March view. The coverage column beside the figure
      // still shows how many months the inputs cover.
      const value = metric.rule === 'ratio'
        ? numerator.value !== null && denominator.value
          ? numerator.value / denominator.value * 100 : null
        : known ? sum(parts.map(part => part.value ?? 0)) : null;
      stat = {value, known, expected};
    } else {
      const periods = metric.rule === 'annual' ? [0] : period ? [period]
        : metric.rule === 'year_end' ? [12] : allMonths;
      const numbers = periods.map(p => values.get(key(id, p))?.value).filter((n): n is number => typeof n === 'number');
      stat = {value: numbers.length ? sum(numbers) : null, known: numbers.length, expected: periods.length};
    }
    cache.set(cacheKey, stat);
    return stat;
  }
  return {values, result};
}

export function display(metric: Metric, value: number | null) {
  if (value === null) return '—';
  if (metric.type === 'flag') return value === 1 ? 'Yes' : 'No';
  return value.toLocaleString('en-SG', {maximumFractionDigits: metric.unit === '%' ? 2 : 15}) + (metric.unit === '%' ? '%' : '');
}

export const hasChartData = (values: (number | null)[]) => values.some(value => value !== null);

export function csv(rows: (string | number | null)[][]) {
  return '\uFEFF' + rows.map(row => row.map(cell => {
    let value = String(cell ?? '');
    if (typeof cell === 'string' && (/^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]/u.test(value) || /^[\t\r\n]/.test(value))) value = "'" + value;
    return '"' + value.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n');
}

import Decimal from 'decimal.js-light';

