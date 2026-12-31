import assert from 'node:assert/strict';
import {test} from 'node:test';
import {normaliseCaritaHubExport} from '../src/caritahubHeaders.ts';
import {aggregateMemberAttendance} from '../src/caritahubImport.ts';
import {warningLines} from '../src/caritahubWarnings.ts';
import {bukitBatok, date, nanyang} from './fixtures/caritahubFixtures.ts';

const headers = ['Activity Name', 'Gender', 'AAC Centres', 'Name/Member ID',
  'Name/Date of Birth', 'Session Detail/Date', 'Session Detail/AAC Centres', 'Status'];

test('exclusion summary renders counts with breakdowns when exclusions are non-zero', () => {
  const rows = [
    ['Board Games', 'FEMALE', bukitBatok, 'fake-a', '1961-04-01', '2026-04-01', bukitBatok, 'Attended'],
    ['Board Games', 'FEMALE', bukitBatok, 'fake-a', '1961-04-01', '2026-04-08', bukitBatok, 'Absent'],
    ['Tea Time', 'MALE', nanyang, 'fake-b', '1976-03-31', '2026-12-30', nanyang, 'Attended'],
    ['Tea Time', 'MALE', 'Tzu Chi SEEN @ Sengkang', 'fake-c', '1976-03-31', '2026-12-30',
      'Tzu Chi SEEN @ Sengkang', 'Attended'],
    ['Old Activity', 'MALE', bukitBatok, 'fake-d', '1960-01-01', '2026-03-31', bukitBatok, 'Attended'],
  ];
  const normalised = normaliseCaritaHubExport(headers, rows);
  const result = aggregateMemberAttendance(normalised.memberRows, {
    year: 2026, today: date(2026, 12, 30), includeAnnualPeople: true,
    availableFields: normalised.memberAvailable,
  });
  const lines = warningLines(normalised, result, 2026);
  assert.ok(lines.some(line => /1 row was not Attended and left out \(Absent: 1\)/.test(line)), lines.join('\n'));
  assert.ok(lines.some(line => /1 row is for other centres and left out/.test(line) &&
    line.includes('Tzu Chi SEEN @ Sengkang: 1')), lines.join('\n'));
  assert.ok(lines.some(line => /1 row is outside FY2026/.test(line)), lines.join('\n'));
});

test('clean export produces no exclusion warnings', () => {
  const rows = [
    ['Board Games', 'FEMALE', bukitBatok, 'fake-a', '1961-04-01', '2026-04-01', bukitBatok, 'Attended'],
  ];
  const normalised = normaliseCaritaHubExport(headers, rows);
  const result = aggregateMemberAttendance(normalised.memberRows, {
    year: 2026, today: date(2026, 12, 30), includeAnnualPeople: true,
    availableFields: normalised.memberAvailable,
  });
  assert.deepEqual(warningLines(normalised, result, 2026), []);
});
