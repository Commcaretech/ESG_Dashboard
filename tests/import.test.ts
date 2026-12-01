import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {importTemplate, previewImport} from '../src/importCsv.ts';
import {csv,type MetricValue} from '../src/report.ts';

const catalog = JSON.parse(readFileSync(new URL('../src/catalog.json',import.meta.url),'utf8'));
const columns = ['metric_id','year','period','scope','value','source','remarks'];
const preview = (records: (string|number|null)[][], saved = new Map<string,MetricValue>()) =>
  previewImport(csv([columns,...records]),catalog.metrics,2026,catalog.scope,saved);

test('template is readable and blank input is skipped', () => {
  const result = previewImport(importTemplate(catalog.metrics,2026,0,catalog.scope),catalog.metrics,2026,catalog.scope,new Map());
  assert.deepEqual(result.errors,[]);
  assert.ok(result.blank > 0);
  assert.deepEqual(result.rows,[]);
});

test('preview distinguishes zero, decimal, flag, blank and unchanged', () => {
  const saved = new Map([['programmes:1',{metric_id:'programmes',period:1,value:0,source:'Verified, with comma',remarks:'line 1\nline 2',updated_at:'2026-11-26T01:40:00.123456Z'}]]);
  const result = preview([
    ['programmes',2026,1,catalog.scope,0,'Verified, with comma','line 1\nline 2'],
    ['volunteer_hours',2026,'Feb',catalog.scope,1.25,'Log',''],
    ['channel_0_used',2026,'Annual',catalog.scope,'No','Log',''],
    ['programmes',2026,2,catalog.scope,'','',''],
  ],saved);
  assert.deepEqual(result.errors,[]);
  assert.deepEqual(result.rows.map(row => row.entry.value),[0,1.25,0]);
  assert.equal(result.blank,1);
  assert.equal(result.rows[0].unchanged,true);
  assert.equal(result.rows[0].entry.expected_updated_at,'2026-11-26T01:40:00.123456Z');
});

test('preview rejects invalid periods, counts, derived inputs, wrong FY and duplicates', () => {
  const result = preview([
    ['programmes',2026,1,catalog.scope,1,'Log',''],
    ['programmes',2026,1,catalog.scope,2,'Log',''],
    ['programmes',2026,3,catalog.scope,1.5,'Log',''],
    ['programmes',2027,1,catalog.scope,2,'Log',''],
    ['recyclables_total',2026,1,catalog.scope,3,'Log',''],
    ['channel_0_used',2026,1,catalog.scope,1,'Log',''],
    ['programmes',2026,3,catalog.scope,1,'',''],
  ]);
  assert.equal(result.errors.length,6);
  assert.equal(result.rows.length,1);
});
