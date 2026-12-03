import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {importTemplate, previewImport} from '../src/importCsv.ts';
import {csv,type MetricValue} from '../src/report.ts';

const catalog = JSON.parse(readFileSync(new URL('../src/catalog.json',import.meta.url),'utf8'));
const scope = 'bukit_batok';
const columns = ['metric_id','year','period','scope','value','source','remarks'];
const preview = (records: (string|number|null)[][], saved = new Map<string,MetricValue>()) =>
  previewImport(csv([columns,...records]),catalog.metrics,2026,scope,saved);

test('template is readable and blank input is skipped', () => {
  const result = previewImport(importTemplate(catalog.metrics,2026,0,scope),catalog.metrics,2026,scope,new Map());
  assert.deepEqual(result.errors,[]);
  assert.ok(result.blank > 0);
  assert.deepEqual(result.rows,[]);
});

test('preview distinguishes zero, decimal, flag, blank and unchanged', () => {
  const saved = new Map([['programmes:1',{metric_id:'programmes',period:1,value:0,source:'Verified, with comma',remarks:'line 1\nline 2',updated_at:'2026-11-26T01:40:00.123456Z'}]]);
  const result = preview([
    ['programmes',2026,1,scope,0,'Verified, with comma','line 1\nline 2'],
    ['volunteer_hours',2026,'Feb',scope,1.25,'Log',''],
    ['channel_0_used',2026,'Annual',scope,'No','Log',''],
    ['programmes',2026,2,scope,'','',''],
  ],saved);
  assert.deepEqual(result.errors,[]);
  assert.deepEqual(result.rows.map(row => row.entry.value),[0,1.25,0]);
  assert.equal(result.blank,1);
  assert.equal(result.rows[0].unchanged,true);
  assert.equal(result.rows[0].entry.expected_updated_at,'2026-11-26T01:40:00.123456Z');
});

test('preview rejects a file written for the retired legacy scope', () => {
  const result = preview([['programmes',2026,1,'community_care',1,'Log','']]);
  assert.equal(result.errors.length,1);
  assert.match(result.errors[0],/Year and scope must match/);
  assert.equal(result.rows.length,0);
});

test('preview rejects invalid periods, counts, derived inputs, wrong FY and duplicates', () => {
  const result = preview([
    ['programmes',2026,1,scope,1,'Log',''],
    ['programmes',2026,1,scope,2,'Log',''],
    ['programmes',2026,3,scope,1.5,'Log',''],
    ['programmes',2027,1,scope,2,'Log',''],
    ['recyclables_total',2026,1,scope,3,'Log',''],
    ['channel_0_used',2026,1,scope,1,'Log',''],
    ['programmes',2026,3,scope,1,'',''],
  ]);
  assert.equal(result.errors.length,6);
  assert.equal(result.rows.length,1);
});

test('annual unique-participant figures import once for the year, not per month', () => {
  const result = preview([
    ['beneficiary_people_distinct',2026,'Annual',scope,2800,'CaritaHub',''],
    ['beneficiary_people_distinct_female',2026,0,scope,2000,'CaritaHub',''],
    ['beneficiary_people_distinct_male',2026,0,scope,800,'CaritaHub',''],
  ]);
  assert.deepEqual(result.errors,[]);
  assert.deepEqual(result.rows.map(row => [row.entry.metric_id,row.entry.period,row.entry.value]),
    [['beneficiary_people_distinct',0,2800],['beneficiary_people_distinct_female',0,2000],['beneficiary_people_distinct_male',0,800]]);
  const monthly = preview([['beneficiary_people_distinct',2026,1,scope,2800,'CaritaHub','']]);
  assert.equal(monthly.errors.length,1);
  assert.match(monthly.errors[0],/Annual for annual fields/);
  assert.equal(monthly.rows.length,0);
});
