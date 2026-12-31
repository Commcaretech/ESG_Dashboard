import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  inspectCaritaHubHeaders,
  normaliseCaritaHubExport,
  parseCalendarDate,
} from '../src/caritahubHeaders.ts';
import {bukitBatok, nanyang} from './fixtures/caritahubFixtures.ts';

const memberHeaders = ['Activity Name', 'Gender', 'AAC Centres', 'Name/Member ID',
  'Name/Date of Birth', 'Session Detail/Date', 'Session Detail/AAC Centres'];
const volunteerHeaders = ['AAC Centres', 'Hours', 'Date', 'Started At', 'Ended At'];
const snapshotHeaders = ['ID', 'Age', 'Gender', 'My AAC Centres', 'Volunteer Status', 'Date of Birth'];

test('detects the three verified CaritaHub export types', () => {
  assert.equal(inspectCaritaHubHeaders(memberHeaders).type, 'memberAttendance');
  assert.equal(inspectCaritaHubHeaders(volunteerHeaders).type, 'volunteerAttendance');
  assert.equal(inspectCaritaHubHeaders(snapshotHeaders).type, 'volunteers');
  // ESGHub template headers are not a CaritaHub export.
  assert.equal(inspectCaritaHubHeaders(
    ['metric_id', 'year', 'period', 'scope', 'value', 'source', 'remarks']).type, null);
  assert.equal(inspectCaritaHubHeaders(['Something', 'Else']).type, null);
});

test('checklist names the exact CaritaHub field to tick for missing columns', () => {
  const inspection = inspectCaritaHubHeaders(
    ['Gender', 'Name/Member ID', 'Session Detail/Date', 'Session Detail/AAC Centres']);
  assert.equal(inspection.type, 'memberAttendance');
  assert.deepEqual(inspection.missingEssential, []);
  const activity = inspection.fields.find(field => field.spec.key === 'activityName');
  assert.equal(activity?.found, null);
  assert.equal(activity?.spec.caritaHubField, 'Activity Name');

  const noId = inspectCaritaHubHeaders(['Activity Name', 'Session Detail/Date', 'AAC Centres']);
  assert.equal(noId.type, 'memberAttendance');
  assert.deepEqual(noId.missingEssential.map(field => field.caritaHubField), ['Name/Member ID']);
});

test('personal columns are flagged and never read', () => {
  const headers = [...memberHeaders, 'Name', 'NRIC'];
  const inspection = inspectCaritaHubHeaders(headers);
  assert.deepEqual(inspection.personalColumns, ['Name', 'NRIC']);
  const normalised = normaliseCaritaHubExport(headers, [[
    'Board Games', 'FEMALE', bukitBatok, 'fake-a', '1961-04-01', '2026-04-01',
    bukitBatok, 'Should Not Appear', 'S0000000A',
  ]]);
  assert.equal(JSON.stringify(normalised.memberRows).includes('Should Not Appear'), false);
  assert.equal(JSON.stringify(normalised.memberRows).includes('S0000000A'), false);
});

test('session centre wins, AAC Centres is the fallback', () => {
  const both = normaliseCaritaHubExport(memberHeaders, [[
    'Board Games', 'FEMALE', nanyang, 'fake-a', '1961-04-01', '2026-04-01', bukitBatok,
  ]]);
  assert.equal(both.memberRows[0].centreName, bukitBatok);

  const fallbackHeaders = memberHeaders.filter(h => h !== 'Session Detail/AAC Centres');
  const fallback = normaliseCaritaHubExport(fallbackHeaders, [[
    'Board Games', 'FEMALE', nanyang, 'fake-a', '1961-04-01', '2026-04-01',
  ]]);
  assert.equal(fallback.memberRows[0].centreName, nanyang);

  const blankSession = normaliseCaritaHubExport(memberHeaders, [[
    'Board Games', 'FEMALE', nanyang, 'fake-a', '1961-04-01', '2026-04-01', '',
  ]]);
  assert.equal(blankSession.memberRows[0].centreName, nanyang);
});

test('status and centre breakdowns are counted for warnings', () => {
  const headers = [...volunteerHeaders, 'Status'];
  const normalised = normaliseCaritaHubExport(headers, [
    [bukitBatok, 1.5, '2026-04-01', null, null, 'Attended'],
    [bukitBatok, 2, '2026-04-02', null, null, 'attended'],
    ['Tzu Chi SEEN @ Sengkang', 3, '2026-04-02', null, null, 'Absent'],
    [nanyang, 1, '2026-03-31', null, null, 'Cancelled'],
  ]);
  assert.equal(normalised.inspection.type, 'volunteerAttendance');
  assert.equal(normalised.hasStatusColumn, true);
  assert.deepEqual(normalised.statusCounts,
    [['Absent', 1], ['attended', 1], ['Attended', 1], ['Cancelled', 1]]);
  assert.deepEqual(normalised.centreCounts,
    [[bukitBatok, 2], [nanyang, 1], ['Tzu Chi SEEN @ Sengkang', 1]]);
  assert.deepEqual(normalised.financialYears, [[2026, 3], [2025, 1]]);
});

test('volunteers list splits multi-centre listings per centre', () => {
  const normalised = normaliseCaritaHubExport(snapshotHeaders, [
    ['fake-v1', 65, 'FEMALE', `${bukitBatok}, ${nanyang}`, 'Active', '1961-12-30'],
    ['fake-v2', 50, 'MALE', 'Tzu Chi SEEN @ Sengkang; ' + bukitBatok, 'Active', null],
    ['fake-v3', 70, 'FEMALE', '', 'Inactive', null],
  ]);
  assert.equal(normalised.inspection.type, 'volunteers');
  assert.deepEqual(normalised.snapshotRows.map(row => row.centreName),
    [bukitBatok, nanyang, 'Tzu Chi SEEN @ Sengkang', bukitBatok, '']);
  assert.equal(normalised.snapshotAvailable.age, true);
  assert.equal(normalised.snapshotAvailable.status, true);
});

test('date cells parse in every format staff may produce', () => {
  const expected = {year: 2026, month: 4, day: 1};
  assert.deepEqual(parseCalendarDate('2026-04-01'), expected); // CaritaHub ISO text
  assert.deepEqual(parseCalendarDate('2026-04-01 00:00:00'), expected);
  assert.deepEqual(parseCalendarDate('01/04/2026'), expected); // re-saved in Excel, day-first
  assert.deepEqual(parseCalendarDate('1/4/2026'), expected);
  assert.deepEqual(parseCalendarDate('01-04-2026'), expected);
  assert.deepEqual(parseCalendarDate(new Date(Date.UTC(2026, 3, 1))), expected); // Excel Date cell
  assert.deepEqual(parseCalendarDate(46113), expected); // bare Excel serial
  assert.equal(parseCalendarDate('2026-02-30'), null);
  assert.equal(parseCalendarDate('not a date'), null);
  assert.equal(parseCalendarDate(''), null);
  assert.equal(parseCalendarDate(null), null);
  assert.equal(parseCalendarDate(42), null);
});
