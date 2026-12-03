import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {displayLabel} from '../src/displayLabel.ts';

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

test('annual unique-participant labels state the whole-year basis', () => {
  for (const metric of catalog.metrics) {
    if (!metric.id.startsWith('beneficiary_people_distinct')) continue;
    assert.equal(metric.rule, 'annual', metric.id);
    assert.equal(displayLabel(metric.label), metric.label, metric.id);
    assert.match(metric.label, /once|year/i, metric.id);
  }
});
