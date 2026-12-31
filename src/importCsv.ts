import {allMonths, csv, key, months, type Metric, type MetricValue} from './report.ts';

const header = ['metric_id','year','period','scope','value','source','remarks'];
export const maxFileBytes = 2_000_000;
export type Entry = {metric_id:string; period:number; value:number; source:string; remarks:string; expected_updated_at:string|null};
export type Preview = {entry:Entry; metric:Metric; previous?:MetricValue; unchanged:boolean};

export function importTemplate(metrics: Metric[], year: number, period: number, scope: string) {
  return csv([header, ...metrics.filter(m => !m.depends).flatMap(metric => {
    const periods = metric.rule === 'annual' ? [0] : period ? [period] : allMonths;
    return periods.map(p => [metric.id,year,p || 'Annual',scope,null,null,null]);
  })]);
}

export function parseCsvRows(text: string) {
  const rows: string[][] = [];
  let row: string[] = [], field = '', state: 'plain'|'quoted'|'closed' = 'plain';
  text = text.replace(/^\uFEFF/, '');
  function endField() {
    row.push(field);
    field = '';
    state = 'plain';
  }
  function endRow() {
    endField();
    rows.push(row);
    row = [];
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (state === 'quoted') {
      if (ch === '"' && text[i+1] === '"') {field += '"'; i++;}
      else if (ch === '"') state = 'closed';
      else field += ch;
    } else if (ch === ',') endField();
    else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i+1] === '\n') i++;
      endRow();
    } else if (ch === '"' && state === 'plain' && !field) state = 'quoted';
    else if (state === 'closed' || ch === '"') throw new Error('Invalid CSV quoting in record ' + (rows.length+1) + '.');
    else field += ch;
  }
  if (state === 'quoted') throw new Error('An opening quote has no closing quote.');
  if (row.length || field || state === 'closed') endRow();
  return rows;
}

export function previewImport(text:string, metrics:Metric[], year:number, scope:string, saved:Map<string,MetricValue>) {
  const [columns,...records] = parseCsvRows(text);
  const errors: string[] = [];
  const rows: Preview[] = [];
  const seen = new Set<string>();
  const index = new Map(metrics.map(m => [m.id,m]));
  let blank = 0;
  if (!columns || columns.length !== header.length || !header.every((name,i) => columns[i].trim().toLowerCase() === name)) {
    return {rows, blank, errors:['Use the column headers in the ESGHub CSV template in their original order.']};
  }
  if (records.length > 1000) return {rows,blank,errors:['Use a file with up to 1,000 rows.']};
  records.forEach((record,i) => {
    const fail = (reason:string) => errors.push('Record ' + (i+2) + ' · ' + reason);
    if (record.every(cell => !cell.trim())) return;
    if (record.length !== header.length) {fail('Expected seven columns.'); return;}
    const [id,fy,when,which,raw,source,remarks] = record.map(cell => cell.trim());
    const metric = index.get(id);
    if (!metric || metric.depends) {fail('Use an editable metric ID from the template.'); return;}
    if (fy !== String(year) || which !== scope) {fail('Year and scope must match the current report.'); return;}
    const period = /^(annual|fy|0)$/i.test(when) ? 0 : /^(0?[1-9]|1[0-2])$/.test(when) ? Number(when) :
      months.findIndex(m => m.toLowerCase() === when.toLowerCase()) + 1 || -1;
    if (period < 0 || period > 12 || (metric.rule === 'annual') !== (period === 0)) {
      fail('Use Annual for annual fields or a month from 1 to 12 for monthly fields.'); return;
    }
    if (!raw) {blank++; return;}
    const value = metric.type === 'flag' && /^yes$/i.test(raw) ? 1 : metric.type === 'flag' && /^no$/i.test(raw) ? 0 :
      /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isFinite(value) || value > Number.MAX_SAFE_INTEGER ||
      (metric.type === 'count' && (!Number.isInteger(value) || !/^\d+(\.0+)?$/.test(raw))) ||
      (metric.type === 'flag' && value !== 0 && value !== 1)) {fail('Enter a valid non-negative value for this field.'); return;}
    if (!source || source.length > 500 || remarks.length > 2000) {fail('Source is required (up to 500 characters). Remarks can contain up to 2,000.'); return;}
    const idPeriod = key(id,period);
    if (seen.has(idPeriod)) {fail('This metric and month have more than one filled value.'); return;}
    seen.add(idPeriod);
    const previous = saved.get(idPeriod);
    const unchanged = previous?.value === value && previous.source === source && previous.remarks === remarks;
    rows.push({entry:{metric_id:id,period,value,source,remarks,expected_updated_at:previous?.updated_at ?? null}, metric, previous, unchanged});
  });
  return {rows,blank,errors};
}
