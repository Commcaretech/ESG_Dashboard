import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {statusForCalculatedBlank, statusForMetric, statusForRecord, statusLabel} from '../src/dataStatus.ts';
const catalog = JSON.parse(readFileSync(new URL('../src/catalog.json',import.meta.url),'utf8'));

// The 37 editable figures that hold live values (7 Dec 2026). A figure in
// this set that is filled in EVERY year must have no status entry in
// dataStatus.ts — this test fails until it is removed. Eleven of them are
// snapshots (see yearScopedBlank below): filled for FY2026 but blank for
// FY2025, so they keep a status entry for the blank year.
const filled = new Set([
  'programmes',
  'beneficiary_attendance','beneficiary_attendance_male','beneficiary_attendance_female',
  'beneficiary_attendance_age_0','beneficiary_attendance_age_1','beneficiary_attendance_age_2',
  'beneficiary_attendance_age_3','beneficiary_attendance_age_4',
  'beneficiary_people','beneficiary_people_male','beneficiary_people_female',
  'beneficiary_people_age_0','beneficiary_people_age_1','beneficiary_people_age_2',
  'beneficiary_people_age_3','beneficiary_people_age_4',
  'outreach','outreach_male','outreach_female',
  'outreach_age_0','outreach_age_1','outreach_age_2','outreach_age_3','outreach_age_4',
  'volunteer_hours','active_volunteers',
  'volunteer_age_0_male','volunteer_age_0_female','volunteer_age_1_male','volunteer_age_1_female',
  'volunteer_age_2_male','volunteer_age_2_female','volunteer_age_3_male','volunteer_age_3_female',
  'volunteer_age_4_male','volunteer_age_4_female',
]);

// The snapshot figures: filled for FY2026 (the December 2026 interim
// snapshot) but blank for FY2025 — no March 2026 snapshot exists, and the
// register keeps current status only, so it cannot be reconstructed. Their
// status entries exist for the FY2025 blank; the dashboard renders the tag
// only where the value is null, so FY2026 shows no tag. This is the ONLY
// exception to "no filled metric is mapped", and it is bounded to exactly
// these eleven metrics with the snapshot reason below.
const yearScopedBlank = new Set([
  'active_volunteers',
  'volunteer_age_0_male','volunteer_age_0_female','volunteer_age_1_male','volunteer_age_1_female',
  'volunteer_age_2_male','volunteer_age_2_female','volunteer_age_3_male','volunteer_age_3_female',
  'volunteer_age_4_male','volunteer_age_4_female',
]);

test('every blank editable figure carries a data status, and no always-filled one does', () => {
  const editable = catalog.metrics.filter((m: {depends?: string[] | null}) => !m.depends);
  const blank = editable.filter((m: {id: string}) => !filled.has(m.id));
  // 42 never-filled editable figures: 7 with no source, 35 needing HQ input.
  assert.equal(blank.length,42);
  for (const metric of blank) {
    const entry = statusForMetric(metric.id);
    assert.ok(entry, metric.id + ' has no data status');
    assert.ok(entry!.reason.length > 10, metric.id + ': reason is too short to explain the blank');
  }
  // The 11 snapshot figures are blank for FY2025 only: each must be
  // mapped 'unavailable' with the snapshot reason.
  for (const id of yearScopedBlank) {
    const entry = statusForMetric(id);
    assert.ok(entry, id + ' has no data status for its blank year');
    assert.equal(entry!.status,'unavailable',id + ': the past snapshot cannot be reconstructed');
    assert.match(entry!.reason,/No snapshot for this year exists/);
  }
  const unavailable = editable.filter((m: {id: string}) => statusForMetric(m.id)?.status === 'unavailable');
  assert.deepEqual(unavailable.map((m: {id: string}) => m.id).sort(),
    ['active_volunteers','recycle_0','recycle_1','recycle_2','recycle_3','recycle_4','recycle_5','training_hours',
     'volunteer_age_0_female','volunteer_age_0_male','volunteer_age_1_female','volunteer_age_1_male',
     'volunteer_age_2_female','volunteer_age_2_male','volunteer_age_3_female','volunteer_age_3_male',
     'volunteer_age_4_female','volunteer_age_4_male']);
  for (const metric of editable) {
    if (filled.has(metric.id) && !yearScopedBlank.has(metric.id)) assert.equal(statusForMetric(metric.id),undefined,metric.id + ' is filled but still mapped');
  }
  assert.equal(statusForMetric('programmes'),undefined);
  assert.equal(statusLabel('unavailable'),'No source');
  assert.equal(statusLabel('needs-input'),'Needs HQ input');
});

test('a blank calculated figure is tagged No source', () => {
  // Calculated totals are not in the metric map (they are not editable),
  // so they get their tag from the generic rule instead: blank because
  // their inputs are blank. A filled calculated figure never shows it —
  // the dashboard only applies the tag to a null value.
  assert.deepEqual(statusForCalculatedBlank(),{status:'unavailable',reason:'Calculated from blank inputs.'});
  assert.equal(statusLabel(statusForCalculatedBlank().status),'No source');
  assert.equal(statusForMetric('recyclables_collected'),undefined);
  assert.equal(statusForMetric('recyclables_total'),undefined);
});

test('every annual record carries a data status', () => {
  assert.equal(catalog.records.length,51);
  for (const record of catalog.records) {
    const entry = statusForRecord(record.id);
    assert.ok(entry, record.id + ' has no data status');
    assert.equal(entry!.status,'needs-input',record.id + ': every record is fillable by HQ input, none is unfillable');
    assert.ok(entry!.reason.length > 10, record.id + ': reason is too short to explain the blank');
  }
  assert.match(statusForRecord('list_5')!.reason,/20 partners/);
  assert.match(statusForRecord('list_0')!.reason,/wording/);
});
