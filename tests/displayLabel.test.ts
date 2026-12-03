import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {displayLabel, displayUnit} from '../src/displayLabel.ts';

const catalog = JSON.parse(readFileSync(new URL('../src/catalog.json',import.meta.url),'utf8'));

test('drops a breakdown segment that only repeats the label', () => {
  assert.equal(displayLabel('Outreach · Children 0-14 ? Children 0-14'), 'Outreach · Children 0-14');
  assert.equal(displayLabel('Beneficiaries (headcount) · Seniors ≥65 ? Seniors ≥65'), 'Beneficiaries (headcount) · Seniors ≥65');
  assert.equal(displayLabel('Beneficiaries (people) · Youth 15-35 ? Youth 15-35'), 'Beneficiaries (people) · Youth 15-35');
});

test('keeps genuine breakdowns and replaces the separator', () => {
  assert.equal(displayLabel('Children 0-14 ? Male'), 'Children 0-14 · Male');
  assert.equal(displayLabel('Subtotal ? Female'), 'Subtotal · Female');
  assert.equal(displayLabel('Individuals reached (Outreach) ? Total'), 'Individuals reached (Outreach) · Total');
  assert.equal(displayLabel('Material topic information ? Why is this topic material?'), 'Material topic information · Why is this topic material?');
  assert.equal(displayLabel('Newsletter ? Used? (Yes/No)'), 'Newsletter · Used? (Yes/No)');
});

test('no catalogue label renders with a duplicated segment', () => {
  for (const metric of catalog.metrics) {
    const shown = displayLabel(metric.label);
    const parts = shown.split(' · ').map(part => part.trim());
    assert.equal(new Set(parts).size, parts.length, metric.id + ': ' + shown);
  }
  for (const definition of catalog.records) {
    const shown = displayLabel(definition.label);
    const parts = shown.split(' · ').map(part => part.trim());
    assert.equal(new Set(parts).size, parts.length, definition.id + ': ' + shown);
  }
});

test('Community Care figures name what they count', () => {
  // Attendance and people share catalogue labels, so the id decides.
  assert.equal(displayLabel('Total beneficiaries / recipients supported', 'beneficiary_attendance'), 'Total attendance entries — every visit counted');
  assert.equal(displayLabel('Total beneficiaries / recipients supported', 'beneficiary_people'), 'Unique people — each person counted once per month');
  assert.equal(displayLabel('Total Individuals reached (Outreach)', 'outreach'), 'Unique people reached (outreach) — each person counted once per month');
  assert.equal(displayLabel('Beneficiaries / recipients supported ? Male', 'beneficiary_attendance_male'), 'Attendance entries · Male');
  assert.equal(displayLabel('Beneficiaries / recipients supported ? Male', 'beneficiary_people_male'), 'Unique people · Male');
  assert.equal(displayLabel('Individuals reached (Outreach) ? Female', 'outreach_female'), 'Unique people reached (outreach) · Female');
  assert.equal(displayLabel('Beneficiaries (headcount) · Seniors ≥65 ? Seniors ≥65', 'beneficiary_attendance_age_4'), 'Attendance entries · Seniors ≥65');
  assert.equal(displayLabel('Beneficiaries (people) · Youth 15-35 ? Youth 15-35', 'beneficiary_people_age_1'), 'Unique people · Youth 15-35');
  assert.equal(displayLabel('Outreach · Children 0-14 ? Children 0-14', 'outreach_age_0'), 'Unique people reached (outreach) · Children 0-14');
  // The two derived totals of one family must not read the same.
  assert.equal(displayLabel('Beneficiaries / recipients supported ? Total', 'beneficiary_attendance_gender_total'), 'Attendance entries · All genders (total)');
  assert.equal(displayLabel('Beneficiaries / recipients supported ? TOTAL', 'beneficiary_attendance_age_total'), 'Attendance entries · All ages (total)');
});

test('every Community Care unique/total label states its basis', () => {
  for (const metric of catalog.metrics) {
    if (!/^(outreach|beneficiary_attendance|beneficiary_people)/.test(metric.id)) continue;
    const shown = displayLabel(metric.label, metric.id);
    // The yearly distinct metrics say "unique participants" (once for the
    // whole year), the monthly ones "unique people" (once per month).
    assert.match(shown, /unique (people|participants)|attendance entries/i, metric.id + ': ' + shown);
    assert.doesNotMatch(shown, /headcount/i, metric.id + ': ' + shown);
    const parts = shown.split(' · ').map(part => part.trim());
    assert.equal(new Set(parts).size, parts.length, metric.id + ': ' + shown);
  }
});

test('units name what is counted', () => {
  assert.equal(displayUnit('Number (headcount)', 'beneficiary_attendance'), 'Number of visits');
  assert.equal(displayUnit('Number (headcount)', 'beneficiary_attendance_age_4'), 'Number of visits');
  assert.equal(displayUnit('Number (headcount)', 'outreach'), 'Number of people');
  assert.equal(displayUnit('Number of people', 'beneficiary_people'), 'Number of people');
  assert.equal(displayUnit('Number', 'programmes'), 'Number');
  assert.equal(displayUnit('kg', 'recycle_0'), 'kg');
});
