import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  aggregateMemberAttendance,
  aggregateVolunteerAttendance,
  aggregateVolunteerSnapshot,
  ageBandIndex,
  ageOn,
  buildCaritaPreview,
  buildHighlightUpdates,
  initialSelectedReplacements,
  type AggregateEntry,
} from '../src/caritahubImport.ts';
import {normaliseCaritaHubExport} from '../src/caritahubHeaders.ts';
import {metricValuesByCentre} from '../src/centres.ts';
import type {MetricValue} from '../src/report.ts';
import {
  bukitBatok,
  date,
  memberAttendanceFixture,
  nanyang,
  volunteerAttendanceFixture,
  volunteerSnapshotFixture,
} from './fixtures/caritahubFixtures.ts';

const catalog = JSON.parse(readFileSync(new URL('../src/catalog.json', import.meta.url), 'utf8'));
const today = date(2026, 12, 30);

function value(entries: AggregateEntry[], metricId: string, period: number) {
  return entries.find(entry => entry.metric_id === metricId && entry.period === period)?.value;
}

test('member attendance aggregates programmes, entries, splits, bands and distinct people', () => {
  const result = aggregateMemberAttendance(memberAttendanceFixture, {
    year: 2026,
    today,
    includeAnnualPeople: true,
    confirmedCoveredPeriods: [2],
  });
  const bb = result.entriesByCentre.bukit_batok;
  const ny = result.entriesByCentre.nanyang;

  assert.deepEqual(result.detectedCentres, ['bukit_batok', 'nanyang']);
  assert.equal(value(bb, 'programmes', 1), 2);
  assert.equal(value(bb, 'beneficiary_attendance', 1), 3);
  assert.equal(value(bb, 'beneficiary_attendance_female', 1), 2);
  assert.equal(value(bb, 'beneficiary_attendance_male', 1), 1);
  assert.equal(value(bb, 'beneficiary_attendance_age_0', 1), 1);
  assert.equal(value(bb, 'beneficiary_attendance_age_4', 1), 2);
  // Confirmed covered May has explicit zeros.
  assert.equal(value(bb, 'programmes', 2), 0);
  assert.equal(value(bb, 'beneficiary_attendance', 2), 0);
  // December unknown-gender/missing-DOB row is headline only.
  assert.equal(value(bb, 'beneficiary_attendance', 9), 1);
  assert.equal(value(bb, 'beneficiary_attendance_female', 9), 0);
  assert.equal(value(bb, 'beneficiary_attendance_age_4', 9), 0);

  // Distinct people: A, B and C in Bukit Batok; A also counts in Nanyang.
  assert.equal(value(bb, 'beneficiary_people', 0), 3);
  assert.equal(value(bb, 'outreach', 0), 3);
  assert.equal(value(bb, 'beneficiary_people_female', 0), 1);
  assert.equal(value(bb, 'beneficiary_people_male', 0), 1);
  // B is 15 at 31 Mar 2027, so the people band is Youth, not Children.
  assert.equal(value(bb, 'beneficiary_people_age_0', 0), 0);
  assert.equal(value(bb, 'beneficiary_people_age_1', 0), 1);
  assert.equal(value(bb, 'beneficiary_people_age_4', 0), 1);
  assert.equal(value(ny, 'beneficiary_people', 0), 2);

  assert.equal(result.warnings.blankMemberId, 1);
  assert.equal(result.warnings.excludedCentre, 1);
  assert.equal(result.warnings.futureDated, 1);
  assert.equal(result.warnings.outOfFinancialYear, 1);
  assert.equal(result.warnings.nonAttended, 1);
  assert.equal(result.warnings.unknownGenderEntries, 1);
  assert.equal(result.warnings.unbandedEntries, 1);
  assert.equal(result.warnings.unknownGenderPeople, 1);
  assert.equal(result.warnings.unbandedPeople, 1);
  assert.equal(result.highlightsByCentre.bukit_batok[0].activityName, 'Board Games');
  assert.equal(result.highlightsByCentre.bukit_batok[0].sessions, 2);
});

test('annual people are withheld without confirmed full-year coverage', () => {
  const result = aggregateMemberAttendance(memberAttendanceFixture, {
    year: 2026,
    today,
    includeAnnualPeople: false,
  });
  assert.equal(result.warnings.annualPeopleWithheld, true);
  assert.equal(result.entriesByCentre.bukit_batok.some(entry => entry.period === 0), false);
  assert.equal(value(result.entriesByCentre.bukit_batok, 'beneficiary_attendance', 1), 3);
});

test('partial member export fills only the columns it has', () => {
  const result = aggregateMemberAttendance(memberAttendanceFixture, {
    year: 2026,
    today,
    includeAnnualPeople: true,
    availableFields: {activityName: false, gender: false, dateOfBirth: false},
  });
  const bb = result.entriesByCentre.bukit_batok;
  assert.equal(value(bb, 'beneficiary_attendance', 1), 3);
  assert.equal(value(bb, 'beneficiary_people', 0), 3);
  assert.equal(bb.some(entry => entry.metric_id === 'programmes'), false);
  assert.equal(bb.some(entry => entry.metric_id.includes('_male')), false);
  assert.equal(bb.some(entry => entry.metric_id.includes('_age_')), false);
  assert.equal(result.warnings.messages.length, 3);
});

test('canonical people gender and DOB use the most frequent value', () => {
  const rows = [
    {centreName: bukitBatok, activityName: 'A', sessionDate: date(2026, 4, 1), memberId: 'fake-x', gender: 'Unknown', dateOfBirth: null, status: 'Attended'},
    {centreName: bukitBatok, activityName: 'A', sessionDate: date(2026, 4, 2), memberId: 'fake-x', gender: 'Female', dateOfBirth: date(1960, 1, 1), status: 'Attended'},
    {centreName: bukitBatok, activityName: 'A', sessionDate: date(2026, 4, 3), memberId: 'fake-x', gender: 'Female', dateOfBirth: date(1960, 1, 1), status: 'Attended'},
  ];
  const result = aggregateMemberAttendance(rows, {year: 2026, today, includeAnnualPeople: true});
  const bb = result.entriesByCentre.bukit_batok;
  assert.equal(value(bb, 'beneficiary_people', 0), 1);
  assert.equal(value(bb, 'beneficiary_people_female', 0), 1);
  assert.equal(value(bb, 'beneficiary_people_age_4', 0), 1);
});

test('volunteer hours sum by month and centre, with explicit covered zeros', () => {
  const result = aggregateVolunteerAttendance(volunteerAttendanceFixture, {
    year: 2026,
    today,
    confirmedCoveredPeriods: [2],
  });
  assert.equal(value(result.entriesByCentre.bukit_batok, 'volunteer_hours', 1), 3.75);
  assert.equal(value(result.entriesByCentre.bukit_batok, 'volunteer_hours', 2), 0);
  assert.equal(value(result.entriesByCentre.bukit_batok, 'volunteer_hours', 9), 0);
  assert.equal(value(result.entriesByCentre.nanyang, 'volunteer_hours', 9), 3);
  assert.equal(result.warnings.invalidHours, 1);
  assert.equal(result.warnings.futureDated, 1);
});

test('volunteer snapshot counts active volunteers per centre and age by gender', () => {
  const result = aggregateVolunteerSnapshot(volunteerSnapshotFixture, {
    year: 2026,
    currentFinancialYear: 2026,
    snapshotDate: today,
  });
  const bb = result.entriesByCentre.bukit_batok;
  const ny = result.entriesByCentre.nanyang;
  assert.equal(value(bb, 'active_volunteers', 12), 2);
  assert.equal(value(bb, 'volunteer_age_4_female', 12), 1);
  assert.equal(value(bb, 'volunteer_age_3_male', 12), 1);
  // Same volunteer also counts in Nanyang; unknown volunteer is total-only.
  assert.equal(value(ny, 'active_volunteers', 12), 2);
  assert.equal(value(ny, 'volunteer_age_4_female', 12), 1);
  assert.equal(result.warnings.duplicateVolunteerRows, 1);
  assert.equal(result.warnings.inactiveVolunteers, 1);
  assert.equal(result.warnings.unknownGenderVolunteers, 1);
  assert.equal(result.warnings.unbandedVolunteers, 1);
});

test('snapshot into a past FY is blocked without explicit confirmation', () => {
  const blocked = aggregateVolunteerSnapshot(volunteerSnapshotFixture, {
    year: 2025,
    currentFinancialYear: 2026,
    snapshotDate: today,
  });
  assert.equal(blocked.warnings.snapshotBlocked, true);
  assert.deepEqual(blocked.entriesByCentre, {bukit_batok: [], nanyang: []});

  const confirmed = aggregateVolunteerSnapshot(volunteerSnapshotFixture, {
    year: 2025,
    currentFinancialYear: 2026,
    snapshotDate: today,
    confirmedPastYearSnapshot: true,
  });
  assert.equal(value(confirmed.entriesByCentre.bukit_batok, 'active_volunteers', 12), 2);
  assert.match(confirmed.entriesByCentre.bukit_batok[0].remarks, /not a reconstructed March snapshot/);
});

test('preview conversion carries expected versions and pre-ticks replacements', () => {
  const aggregate = aggregateVolunteerAttendance([
    {centreName: bukitBatok, sessionDate: date(2026, 4, 1), hours: 2, status: 'Attended'},
    {centreName: nanyang, sessionDate: date(2026, 4, 1), hours: 3, status: 'Attended'},
  ], {year: 2026, today});
  const saved = new Map<string, MetricValue>([[
    'volunteer_hours:1',
    {metric_id: 'volunteer_hours', period: 1, value: 1, source: 'Old', remarks: '', updated_at: '2026-12-01T00:00:00Z'},
  ]]);
  const preview = buildCaritaPreview(aggregate.entriesByCentre, catalog.metrics, {bukit_batok: saved});
  assert.equal(preview.length, 2);
  assert.equal(preview[0].entry.expected_updated_at, '2026-12-01T00:00:00Z');
  assert.deepEqual([...initialSelectedReplacements(preview)], ['bukit_batok:volunteer_hours:1']);
});

test('verified CaritaHub headers normalise and aggregate end to end', () => {
  const headers = ['Activity Name', 'Gender', 'AAC Centres', 'Name/Member ID',
    'Name/Date of Birth', 'Session Detail/Date', 'Session Detail/AAC Centres', 'Status'];
  const rows = [
    ['Board Games', 'FEMALE', bukitBatok, 'fake-a', '1961-04-01', '2026-04-01', bukitBatok, 'Attended'],
    ['Board Games', 'FEMALE', bukitBatok, 'fake-a', '1961-04-01', '2026-04-08', bukitBatok, 'Attended'],
    ['Tea Time', 'MALE', nanyang, 'fake-b', '1976-03-31', '2026-12-30', nanyang, 'Attended'],
    ['Tea Time', 'MALE', nanyang, 'fake-b', '1976-03-31', '2026-12-30', nanyang, 'Absent'],
  ];
  const normalised = normaliseCaritaHubExport(headers, rows);
  assert.equal(normalised.inspection.type, 'memberAttendance');
  assert.deepEqual(normalised.inspection.missingEssential, []);
  assert.deepEqual(normalised.statusCounts, [['Attended', 3], ['Absent', 1]]);
  const result = aggregateMemberAttendance(normalised.memberRows, {
    year: 2026, today, includeAnnualPeople: true, availableFields: normalised.memberAvailable,
  });
  assert.equal(value(result.entriesByCentre.bukit_batok, 'beneficiary_attendance', 1), 2);
  assert.equal(value(result.entriesByCentre.bukit_batok, 'beneficiary_people', 0), 1);
  assert.equal(value(result.entriesByCentre.nanyang, 'beneficiary_attendance', 9), 1);
  assert.equal(result.warnings.nonAttended, 1);
});

test('highlight updates write name and numbers, preserving HQ wording', () => {
  const candidates = [{
    activityName: 'Board Games', attendanceEntries: 5314, uniquePeople: 209,
    sessions: 229, firstSession: date(2026, 4, 1), lastSession: date(2026, 12, 30),
  }];
  const existing = [{
    record_type: 'list_0', slot: 1,
    fields: ['Old Name', '1 entry', '1 person', 'HQ description', 'HQ outcome', '1 session'],
    source: 'Old source', remarks: 'Old remarks', updated_at: '2026-12-01T00:00:00Z',
  }];
  const updates = buildHighlightUpdates(candidates, existing, 'nanyang',
    {first: date(2026, 4, 1), last: date(2026, 12, 30)});
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].fields, [
    'Board Games', '5,314 attendance entries', '209 unique participants',
    'HQ description', 'HQ outcome', '229 sessions (1 Apr 2026–30 Dec 2026)',
  ]);
  assert.equal(updates[0].previous, existing[0]);
  assert.match(updates[0].source, /CaritaHub Member Attendance \(Attended\), Nanyang, 1 Apr 2026–30 Dec 2026/);
});


test('age bands change on the birthday itself', () => {
  assert.equal(ageOn(date(2011, 4, 1), date(2026, 4, 1)), 15);
  assert.equal(ageBandIndex(14), 0);
  assert.equal(ageBandIndex(15), 1);
  assert.equal(ageBandIndex(35), 1);
  assert.equal(ageBandIndex(36), 2);
  assert.equal(ageBandIndex(49), 2);
  assert.equal(ageBandIndex(50), 3);
  assert.equal(ageBandIndex(64), 3);
  assert.equal(ageBandIndex(65), 4);
});

test('highlight tie at fifth place is flagged', () => {
  const rows = ['A', 'B', 'C', 'D', 'E', 'F'].map((activityName, index) => ({
    centreName: bukitBatok,
    activityName,
    sessionDate: date(2026, 4, index + 1),
    memberId: `fake-${index}`,
    gender: 'Female',
    dateOfBirth: date(1960, 1, 1),
    status: 'Attended',
  }));
  const result = aggregateMemberAttendance(rows, {year: 2026, today, includeAnnualPeople: false});
  assert.equal(result.highlightsByCentre.bukit_batok.length, 5);
  assert.equal(result.highlightTieAtCutoff.bukit_batok, true);
});

test('confirmed centre with no rows can receive explicit zeros', () => {
  const result = aggregateVolunteerSnapshot([], {
    year: 2026,
    currentFinancialYear: 2026,
    snapshotDate: today,
    confirmedCentres: ['nanyang'],
  });
  assert.equal(value(result.entriesByCentre.nanyang, 'active_volunteers', 12), 0);
  assert.equal(value(result.entriesByCentre.nanyang, 'volunteer_age_4_female', 12), 0);
});

test('preview compares against the non-open centre saved values too', () => {
  // Regression (31 Dec 2026): both-centres upload from Bukit Batok view
  // showed Nanyang old values as blank/Add. Saved rows grouped by scope
  // must reach the preview for both centres.
  const aggregate = aggregateMemberAttendance([
    {centreName: bukitBatok, activityName: 'A', sessionDate: date(2026, 12, 1), memberId: 'fake-a', gender: 'Female', dateOfBirth: date(1960, 1, 1), status: 'Attended'},
    {centreName: nanyang, activityName: 'B', sessionDate: date(2026, 12, 1), memberId: 'fake-b', gender: 'Male', dateOfBirth: date(1960, 1, 1), status: 'Attended'},
    {centreName: nanyang, activityName: 'B', sessionDate: date(2026, 12, 2), memberId: 'fake-c', gender: 'Male', dateOfBirth: date(1960, 1, 1), status: 'Attended'},
  ], {year: 2026, today, includeAnnualPeople: true});
  const savedRows: MetricValue[] = [
    {metric_id: 'beneficiary_attendance', period: 9, value: 1, source: 'Old NY source', remarks: 'Old', updated_at: '2026-12-07T00:00:00Z', scope: 'nanyang'},
    {metric_id: 'beneficiary_attendance', period: 9, value: 1, source: 'Old BB source', remarks: 'Old', updated_at: '2026-12-07T00:00:00Z', scope: 'bukit_batok'},
  ];
  const preview = buildCaritaPreview(aggregate.entriesByCentre, catalog.metrics,
    metricValuesByCentre(savedRows));
  const ny = preview.find(row => row.scope === 'nanyang' &&
    row.entry.metric_id === 'beneficiary_attendance' && row.entry.period === 9);
  assert.equal(ny?.previous?.value, 1);
  assert.equal(ny?.entry.value, 2);
  assert.equal(ny?.entry.expected_updated_at, '2026-12-07T00:00:00Z');
  assert.equal(ny?.unchanged, false);
  assert.equal(initialSelectedReplacements(preview).has('nanyang:beneficiary_attendance:9'), true);
  // Bukit Batok figure is identical; only source/remarks differ. It is
  // Unchanged and excluded from the save selection.
  const bb = preview.find(row => row.scope === 'bukit_batok' &&
    row.entry.metric_id === 'beneficiary_attendance' && row.entry.period === 9);
  assert.equal(bb?.unchanged, true);
  assert.equal(initialSelectedReplacements(preview).has('bukit_batok:beneficiary_attendance:9'), false);
});

test('full-range both-centre export has no zero-month candidates', () => {
  // Regression (31 Dec 2026): Apr-Dec export with rows in every month
  // for both centres wrongly prompted the zero-months confirmation.
  const rows = [bukitBatok, nanyang].flatMap(centreName =>
    [4, 5, 6, 7, 8, 9, 10, 11, 12].map(month => ({
      centreName, activityName: 'A', sessionDate: date(2026, month, 1),
      memberId: `fake-${centreName}-${month}`, gender: 'Female',
      dateOfBirth: date(1960, 1, 1), status: 'Attended',
    })));
  const result = aggregateMemberAttendance(rows, {year: 2026, today, includeAnnualPeople: true});
  assert.deepEqual(result.zeroMonthCandidates, {bukit_batok: [], nanyang: []});
});

test('genuine gap month is a zero-month candidate for that centre only', () => {
  const row = (centreName: string, month: number) => ({
    centreName, activityName: 'A', sessionDate: date(2026, month, 1),
    memberId: `fake-${centreName}-${month}`, gender: 'Female',
    dateOfBirth: date(1960, 1, 1), status: 'Attended',
  });
  const result = aggregateMemberAttendance(
    [row(bukitBatok, 4), row(bukitBatok, 6), row(nanyang, 4), row(nanyang, 5), row(nanyang, 6)],
    {year: 2026, today, includeAnnualPeople: false});
  assert.deepEqual(result.zeroMonthCandidates.bukit_batok, [2]);
  assert.deepEqual(result.zeroMonthCandidates.nanyang, []);
  // Confirming coverage zero-fills the gap month.
  const confirmed = aggregateMemberAttendance(
    [row(bukitBatok, 4), row(bukitBatok, 6), row(nanyang, 4), row(nanyang, 5), row(nanyang, 6)],
    {year: 2026, today, includeAnnualPeople: false, confirmedCoveredPeriods: [1, 2, 3]});
  assert.equal(value(confirmed.entriesByCentre.bukit_batok, 'beneficiary_attendance', 2), 0);
});

test('future months are never zero-filled', () => {
  const rows = [{
    centreName: bukitBatok, activityName: 'A', sessionDate: date(2026, 12, 1),
    memberId: 'fake-a', gender: 'Female', dateOfBirth: date(1960, 1, 1), status: 'Attended',
  }];
  const result = aggregateMemberAttendance(rows, {
    year: 2026, today, includeAnnualPeople: false,
    confirmedCoveredPeriods: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  });
  const periods = result.entriesByCentre.bukit_batok.map(entry => entry.period);
  assert.equal(Math.max(...periods), 9);
  assert.deepEqual(result.zeroMonthCandidates.bukit_batok, []);
  const hours = aggregateVolunteerAttendance(
    [{centreName: nanyang, sessionDate: date(2026, 12, 1), hours: 2, status: 'Attended'}],
    {year: 2026, today, confirmedCoveredPeriods: [9, 10, 11, 12]});
  assert.deepEqual(hours.entriesByCentre.nanyang.map(entry => entry.period), [9]);
  assert.deepEqual(hours.zeroMonthCandidates, {bukit_batok: [], nanyang: []});
});
