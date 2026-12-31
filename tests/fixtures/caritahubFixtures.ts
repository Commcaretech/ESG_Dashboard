import type {
  CalendarDate,
  MemberAttendanceRow,
  VolunteerAttendanceRow,
  VolunteerSnapshotRow,
} from '../../src/caritahubImport.ts';

/** Synthetic rows only — fake IDs, no real member or volunteer data. */

export const bukitBatok = 'Tzu Chi SEEN @ Bukit Batok';
export const nanyang = 'Tzu Chi SEEN @ Nanyang';
export const date = (year: number, month: number, day: number): CalendarDate => ({year, month, day});

export const memberAttendanceFixture: MemberAttendanceRow[] = [
  // Bukit Batok, April 2026. Person A turns 65 on the session date.
  {centreName: bukitBatok, activityName: 'Morning Exercise', sessionDate: date(2026, 4, 1), memberId: 'fake-a', gender: 'Female', dateOfBirth: date(1961, 4, 1), status: 'Attended'},
  {centreName: bukitBatok, activityName: 'Morning Exercise', sessionDate: date(2026, 4, 8), memberId: 'fake-a', gender: 'Female', dateOfBirth: date(1961, 4, 1), status: 'Attended'},
  // Person B is 14 in April and 15 by the FY-end people basis.
  {centreName: bukitBatok, activityName: 'Board Games', sessionDate: date(2026, 4, 2), memberId: 'fake-b', gender: 'Male', dateOfBirth: date(2011, 5, 1), status: 'Attended'},
  // Unknown gender and missing DOB: headline only for splits/bands.
  {centreName: bukitBatok, activityName: 'Board Games', sessionDate: date(2026, 12, 30), memberId: 'fake-c', gender: 'Unknown', dateOfBirth: null, status: 'Attended'},
  // Same person in both centres: counted once in each centre.
  {centreName: nanyang, activityName: 'Tea Time', sessionDate: date(2026, 12, 30), memberId: 'fake-a', gender: 'Female', dateOfBirth: date(1961, 4, 1), status: 'Attended'},
  {centreName: nanyang, activityName: 'Tea Time', sessionDate: date(2026, 12, 29), memberId: 'fake-d', gender: 'Male', dateOfBirth: date(1976, 3, 31), status: 'Attended'},
  // Excluded rows: blank ID, Test AAC, future date, previous FY, absent.
  {centreName: bukitBatok, activityName: 'Morning Exercise', sessionDate: date(2026, 4, 1), memberId: '', gender: 'Female', dateOfBirth: date(1960, 1, 1), status: 'Attended'},
  {centreName: 'Test AAC', activityName: 'Test Activity', sessionDate: date(2026, 4, 1), memberId: 'fake-test', gender: 'Male', dateOfBirth: date(1960, 1, 1), status: 'Attended'},
  {centreName: bukitBatok, activityName: 'Future Activity', sessionDate: date(2026, 12, 31), memberId: 'fake-future', gender: 'Male', dateOfBirth: date(1960, 1, 1), status: 'Attended'},
  {centreName: bukitBatok, activityName: 'Old Activity', sessionDate: date(2026, 3, 31), memberId: 'fake-old', gender: 'Male', dateOfBirth: date(1960, 1, 1), status: 'Attended'},
  {centreName: bukitBatok, activityName: 'Morning Exercise', sessionDate: date(2026, 4, 3), memberId: 'fake-absent', gender: 'Male', dateOfBirth: date(1960, 1, 1), status: 'Absent'},
];

export const volunteerAttendanceFixture: VolunteerAttendanceRow[] = [
  {centreName: bukitBatok, sessionDate: date(2026, 4, 1), hours: '1.25', status: 'Attended'},
  {centreName: bukitBatok, sessionDate: date(2026, 4, 2), hours: 2.5, status: 'Attended'},
  {centreName: bukitBatok, sessionDate: date(2026, 12, 30), hours: '0.00', status: 'Attended'},
  {centreName: nanyang, sessionDate: date(2026, 12, 30), hours: 3, status: 'Attended'},
  {centreName: nanyang, sessionDate: date(2026, 12, 30), hours: 'not-a-number', status: 'Attended'},
  {centreName: nanyang, sessionDate: date(2026, 12, 31), hours: 9, status: 'Attended'},
];

export const volunteerSnapshotFixture: VolunteerSnapshotRow[] = [
  {centreName: bukitBatok, volunteerId: 'fake-v1', status: 'Active', gender: 'Female', dateOfBirth: date(1961, 12, 30)},
  {centreName: bukitBatok, volunteerId: 'fake-v2', status: 'Active', gender: 'Male', ageYears: 50},
  {centreName: bukitBatok, volunteerId: 'fake-v2', status: 'Active', gender: 'Male', ageYears: 50},
  {centreName: bukitBatok, volunteerId: 'fake-v3', status: 'Inactive', gender: 'Female', ageYears: 70},
  {centreName: nanyang, volunteerId: 'fake-v1', status: 'Active', gender: 'Female', dateOfBirth: date(1961, 12, 30)},
  {centreName: nanyang, volunteerId: 'fake-v4', status: 'Active', gender: 'Unknown', ageYears: null},
];
