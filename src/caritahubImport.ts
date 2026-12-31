import Decimal from 'decimal.js-light';
import {centreLabels, centreScopes, type CentreId} from './centres.ts';
import {key, type Metric, type MetricValue, type Narrative} from './report.ts';
import type {Entry} from './importCsv.ts';

/**
 * Pure aggregation for CaritaHub exports.
 *
 * The browser-only file reader and the exact CaritaHub header names live
 * elsewhere. This module receives normalised rows, applies the same rules
 * as the builders that produced the live ESGHub figures, and returns only
 * aggregate import entries. Member/volunteer rows are never returned.
 */

export type CalendarDate = {year: number; month: number; day: number};

export type AggregateEntry = {
  scope: CentreId;
  metric_id: string;
  period: number;
  value: number;
  source: string;
  remarks: string;
};

export type HighlightCandidate = {
  activityName: string;
  attendanceEntries: number;
  uniquePeople: number;
  sessions: number;
  firstSession: CalendarDate;
  lastSession: CalendarDate;
};

export type MemberAttendanceRow = {
  centreName?: string | null;
  activityName?: string | null;
  sessionDate?: CalendarDate | null;
  memberId?: string | number | null;
  gender?: string | null;
  dateOfBirth?: CalendarDate | null;
  status?: string | null;
};

export type VolunteerAttendanceRow = {
  centreName?: string | null;
  sessionDate?: CalendarDate | null;
  hours?: number | string | null;
  status?: string | null;
};

export type VolunteerSnapshotRow = {
  centreName?: string | null;
  volunteerId?: string | number | null;
  status?: string | null;
  gender?: string | null;
  dateOfBirth?: CalendarDate | null;
  ageYears?: number | string | null;
};

export type MemberAttendanceOptions = {
  /** Financial year, e.g. 2026 for 1 Apr 2026–31 Mar 2027. */
  year: number;
  /** Rows after this date are excluded as future-dated. */
  today: CalendarDate;
  /**
   * Annual distinct-people rows are emitted only when the caller has
   * confirmed that the export covers the financial year from 1 April.
   */
  includeAnnualPeople: boolean;
  /** Periods staff confirmed the export covers, for explicit zero months. */
  confirmedCoveredPeriods?: Iterable<number>;
  /** Centres staff confirmed are in scope, even if a centre has no rows. */
  confirmedCentres?: Iterable<CentreId>;
  /** Export range for source lines when it is wider than accepted rows. */
  sourceRange?: {first: CalendarDate; last: CalendarDate};
  /** Column availability, so partial exports can still fill what they can. */
  availableFields?: {
    activityName?: boolean;
    gender?: boolean;
    dateOfBirth?: boolean;
  };
};

export type VolunteerAttendanceOptions = {
  year: number;
  today: CalendarDate;
  confirmedCoveredPeriods?: Iterable<number>;
  confirmedCentres?: Iterable<CentreId>;
  sourceRange?: {first: CalendarDate; last: CalendarDate};
};

export type VolunteerSnapshotOptions = {
  year: number;
  currentFinancialYear: number;
  snapshotDate: CalendarDate;
  /** Required before writing a current list into a completed past FY. */
  confirmedPastYearSnapshot?: boolean;
  /** Set only when staff filtered the list to Active before exporting. */
  assumeActiveIfStatusMissing?: boolean;
  confirmedCentres?: Iterable<CentreId>;
  availableFields?: {
    status?: boolean;
    gender?: boolean;
    age?: boolean;
  };
};

export type AggregationWarnings = {
  rowsRead: number;
  rowsAccepted: number;
  blankMemberId: number;
  invalidSessionDate: number;
  outOfFinancialYear: number;
  futureDated: number;
  excludedCentre: number;
  nonAttended: number;
  blankActivityName: number;
  unknownGenderEntries: number;
  unbandedEntries: number;
  unknownGenderPeople: number;
  unbandedPeople: number;
  invalidHours: number;
  inactiveVolunteers: number;
  duplicateVolunteerRows: number;
  unknownGenderVolunteers: number;
  unbandedVolunteers: number;
  annualPeopleWithheld: boolean;
  snapshotBlocked: boolean;
  messages: string[];
};

export type MemberAttendanceResult = {
  entriesByCentre: Record<CentreId, AggregateEntry[]>;
  highlightsByCentre: Record<CentreId, HighlightCandidate[]>;
  highlightTieAtCutoff: Record<CentreId, boolean>;
  detectedCentres: CentreId[];
  detectedRange: {first: CalendarDate; last: CalendarDate} | null;
  /**
   * Periods inside the detected range with no accepted rows for a centre.
   * The zero-months confirmation is offered only when this is non-empty.
   */
  zeroMonthCandidates: Record<CentreId, number[]>;
  warnings: AggregationWarnings;
};

export type VolunteerAttendanceResult = {
  entriesByCentre: Record<CentreId, AggregateEntry[]>;
  detectedCentres: CentreId[];
  detectedRange: {first: CalendarDate; last: CalendarDate} | null;
  zeroMonthCandidates: Record<CentreId, number[]>;
  warnings: AggregationWarnings;
};

export type VolunteerSnapshotResult = {
  entriesByCentre: Record<CentreId, AggregateEntry[]>;
  detectedCentres: CentreId[];
  warnings: AggregationWarnings;
};

const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function emptyWarnings(rowsRead: number): AggregationWarnings {
  return {
    rowsRead,
    rowsAccepted: 0,
    blankMemberId: 0,
    invalidSessionDate: 0,
    outOfFinancialYear: 0,
    futureDated: 0,
    excludedCentre: 0,
    nonAttended: 0,
    blankActivityName: 0,
    unknownGenderEntries: 0,
    unbandedEntries: 0,
    unknownGenderPeople: 0,
    unbandedPeople: 0,
    invalidHours: 0,
    inactiveVolunteers: 0,
    duplicateVolunteerRows: 0,
    unknownGenderVolunteers: 0,
    unbandedVolunteers: 0,
    annualPeopleWithheld: false,
    snapshotBlocked: false,
    messages: [],
  };
}

function emptyEntries(): Record<CentreId, AggregateEntry[]> {
  return {bukit_batok: [], nanyang: []};
}

function cleanText(value: string | number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value).trim();
}

function normaliseWords(value: string | null | undefined): string {
  return cleanText(value).replace(/\s+/g, ' ').toUpperCase();
}

export function centreScopeForName(name: string | null | undefined): CentreId | null {
  const normalised = normaliseWords(name);
  if (normalised === 'TZU CHI SEEN @ BUKIT BATOK') return 'bukit_batok';
  if (normalised === 'TZU CHI SEEN @ NANYANG') return 'nanyang';
  return null;
}

export function isCalendarDate(value: CalendarDate | null | undefined): value is CalendarDate {
  if (!value) return false;
  const {year, month, day} = value;
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day <= days;
}

function compareDates(a: CalendarDate, b: CalendarDate): number {
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

export function financialYearForDate(date: CalendarDate): number {
  return date.month >= 4 ? date.year : date.year - 1;
}

/** Apr = 1 … Dec = 9, Jan = 10 … Mar = 12. */
export function periodForDate(date: CalendarDate): number {
  return ((date.month - 4 + 12) % 12) + 1;
}

export function ageOn(dateOfBirth: CalendarDate, on: CalendarDate): number | null {
  if (!isCalendarDate(dateOfBirth) || !isCalendarDate(on) || compareDates(dateOfBirth, on) > 0) return null;
  let age = on.year - dateOfBirth.year;
  if (on.month < dateOfBirth.month || (on.month === dateOfBirth.month && on.day < dateOfBirth.day)) age--;
  return age;
}

/** ESG bands: 0–14, 15–35, 36–49, 50–64, 65+. */
export function ageBandIndex(age: number | null | undefined): number | null {
  if (age === null || age === undefined || !Number.isFinite(age) || age < 0) return null;
  if (age <= 14) return 0;
  if (age <= 35) return 1;
  if (age <= 49) return 2;
  if (age <= 64) return 3;
  return 4;
}

function formatDate(date: CalendarDate): string {
  return `${date.day} ${monthShort[date.month - 1]} ${date.year}`;
}

function formatRange(first: CalendarDate, last: CalendarDate): string {
  return compareDates(first, last) === 0 ? formatDate(first) : `${formatDate(first)}–${formatDate(last)}`;
}

type Gender = 'male' | 'female' | null;

function genderOf(value: string | null | undefined): Gender {
  const normalised = normaliseWords(value);
  if (normalised === 'MALE') return 'male';
  if (normalised === 'FEMALE') return 'female';
  return null;
}

function isAttended(status: string | null | undefined): boolean {
  const normalised = normaliseWords(status);
  return !normalised || normalised === 'ATTENDED';
}

function validPeriods(periods: Iterable<number> | undefined): Set<number> {
  return new Set([...(periods ?? [])].filter(period => Number.isInteger(period) && period >= 1 && period <= 12));
}

/**
 * Confirmed covered periods, with future months removed: a month that
 * has not happened yet can never be recorded as a confirmed zero, even
 * if the caller passes it.
 */
function coveredPeriodsFor(
  periods: Iterable<number> | undefined,
  year: number,
  today: CalendarDate,
): Set<number> {
  const currentFy = financialYearForDate(today);
  const lastElapsed = year < currentFy ? 12 : year > currentFy ? 0 : periodForDate(today);
  return new Set([...validPeriods(periods)].filter(period => period <= lastElapsed));
}

/**
 * Periods inside the detected export range that have no accepted rows
 * for a detected centre. Empty when every centre has rows in every
 * month of the range — in that case no zero-months confirmation is
 * offered. Future months are never candidates: the detected range ends
 * at the last accepted session, and future-dated rows are excluded.
 */
function zeroMonthCandidates(
  accepted: {scope: CentreId; period: number}[],
  detectedCentres: CentreId[],
  detectedRange: {first: CalendarDate; last: CalendarDate} | null,
): Record<CentreId, number[]> {
  const candidates: Record<CentreId, number[]> = {bukit_batok: [], nanyang: []};
  if (!detectedRange) return candidates;
  const first = periodForDate(detectedRange.first);
  const last = periodForDate(detectedRange.last);
  for (const scope of detectedCentres) {
    const present = new Set(accepted.filter(row => row.scope === scope).map(row => row.period));
    for (let period = first; period <= last; period++) {
      if (!present.has(period)) candidates[scope].push(period);
    }
  }
  return candidates;
}

type AcceptedMemberRow = {
  scope: CentreId;
  activityName: string;
  sessionDate: CalendarDate;
  period: number;
  memberId: string;
  gender: Gender;
  rawGender: string;
  dateOfBirth: CalendarDate | null;
};

function canonicalValue<T>(values: T[], keyOf: (value: T) => string): T {
  const counts = new Map<string, {value: T; count: number; first: number}>();
  values.forEach((value, index) => {
    const id = keyOf(value);
    const existing = counts.get(id);
    if (existing) existing.count++;
    else counts.set(id, {value, count: 1, first: index});
  });
  return [...counts.values()].sort((a, b) => b.count - a.count || a.first - b.first)[0].value;
}

export function aggregateMemberAttendance(
  rows: MemberAttendanceRow[],
  options: MemberAttendanceOptions,
): MemberAttendanceResult {
  const warnings = emptyWarnings(rows.length);
  const available = {
    activityName: options.availableFields?.activityName !== false,
    gender: options.availableFields?.gender !== false,
    dateOfBirth: options.availableFields?.dateOfBirth !== false,
  };
  const accepted: AcceptedMemberRow[] = [];

  for (const row of rows) {
    const memberId = cleanText(row.memberId);
    if (!memberId) {
      warnings.blankMemberId++;
      continue;
    }
    if (!isCalendarDate(row.sessionDate)) {
      warnings.invalidSessionDate++;
      continue;
    }
    if (!isAttended(row.status)) {
      warnings.nonAttended++;
      continue;
    }
    const scope = centreScopeForName(row.centreName);
    if (!scope) {
      warnings.excludedCentre++;
      continue;
    }
    if (compareDates(row.sessionDate, options.today) > 0) {
      warnings.futureDated++;
      continue;
    }
    if (financialYearForDate(row.sessionDate) !== options.year) {
      warnings.outOfFinancialYear++;
      continue;
    }
    const activityName = cleanText(row.activityName).replace(/\s+/g, ' ');
    if (available.activityName && !activityName) warnings.blankActivityName++;
    accepted.push({
      scope,
      activityName,
      sessionDate: row.sessionDate,
      period: periodForDate(row.sessionDate),
      memberId,
      gender: genderOf(row.gender),
      rawGender: normaliseWords(row.gender),
      dateOfBirth: isCalendarDate(row.dateOfBirth) ? row.dateOfBirth : null,
    });
  }

  warnings.rowsAccepted = accepted.length;
  const confirmedCentres = new Set(options.confirmedCentres ?? []);
  const detectedCentres = centreScopes.filter(scope => confirmedCentres.has(scope) || accepted.some(row => row.scope === scope));
  const sortedDates = accepted.map(row => row.sessionDate).sort(compareDates);
  const detectedRange = sortedDates.length ? {first: sortedDates[0], last: sortedDates[sortedDates.length - 1]} : null;
  const entriesByCentre = emptyEntries();
  const highlightsByCentre: Record<CentreId, HighlightCandidate[]> = {bukit_batok: [], nanyang: []};
  const highlightTieAtCutoff: Record<CentreId, boolean> = {bukit_batok: false, nanyang: false};
  const coveredPeriods = coveredPeriodsFor(options.confirmedCoveredPeriods, options.year, options.today);

  if (!available.activityName) warnings.messages.push('This export has no Activity Name column, so programme counts and highlights cannot be filled.');
  if (!available.gender) warnings.messages.push('This export has no Gender column, so gender splits cannot be filled.');
  if (!available.dateOfBirth) warnings.messages.push('This export has no Date of Birth column, so age bands cannot be filled.');
  if (!options.includeAnnualPeople && accepted.length) {
    warnings.annualPeopleWithheld = true;
    warnings.messages.push('Annual unique-people figures were not filled because full financial-year coverage was not confirmed.');
  }

  for (const scope of detectedCentres) {
    const centreRows = accepted.filter(row => row.scope === scope);
    const centreDates = centreRows.map(row => row.sessionDate).sort(compareDates);
    const range = options.sourceRange
      ? formatRange(options.sourceRange.first, options.sourceRange.last)
      : centreDates.length
        ? formatRange(centreDates[0], centreDates[centreDates.length - 1])
        : formatRange({year: options.year, month: 4, day: 1}, {year: options.year + 1, month: 3, day: 31});
    const source = `CaritaHub Member Attendance (Attended), ${centreLabels[scope]}, ${range}`;
    const periods = new Set([...centreRows.map(row => row.period), ...coveredPeriods]);

    for (const period of [...periods].sort((a, b) => a - b)) {
      const monthRows = centreRows.filter(row => row.period === period);
      const unknownGender = available.gender ? monthRows.filter(row => !row.gender).length : 0;
      const bandCounts = [0, 0, 0, 0, 0];
      let unbanded = 0;
      for (const row of monthRows) {
        const band = ageBandIndex(row.dateOfBirth ? ageOn(row.dateOfBirth, row.sessionDate) : null);
        if (band === null) { if (available.dateOfBirth) unbanded++; }
        else bandCounts[band]++;
      }
      warnings.unknownGenderEntries += unknownGender;
      warnings.unbandedEntries += unbanded;

      if (available.activityName) {
        const activities = new Set(monthRows.map(row => row.activityName).filter(Boolean));
        // A month with attendance but no activity names at all is missing
        // data, not a confirmed zero programme count.
        if (!monthRows.length || activities.size) {
          entriesByCentre[scope].push({
            scope,
            metric_id: 'programmes',
            period,
            value: activities.size,
            source,
            remarks: 'Distinct activity names with attended sessions in the month.',
          });
        }
      }

      entriesByCentre[scope].push({
        scope,
        metric_id: 'beneficiary_attendance',
        period,
        value: monthRows.length,
        source,
        remarks: 'Attendance entries count every visit.' +
          (unknownGender ? ` ${unknownGender.toLocaleString('en-SG')} ${unknownGender === 1 ? 'entry has' : 'entries have'} no recorded gender.` : '') +
          (available.dateOfBirth && unbanded ? ` ${unbanded.toLocaleString('en-SG')} ${unbanded === 1 ? 'entry has' : 'entries have'} no usable date of birth for age bands.` : ''),
      });

      if (available.gender) {
        for (const gender of ['male', 'female'] as const) {
          entriesByCentre[scope].push({
            scope,
            metric_id: `beneficiary_attendance_${gender}`,
            period,
            value: monthRows.filter(row => row.gender === gender).length,
            source,
            remarks: 'Gender as recorded in CaritaHub; entries with no recorded gender are in the headline total only.',
          });
        }
      }
      if (available.dateOfBirth) {
        bandCounts.forEach((value, band) => entriesByCentre[scope].push({
          scope,
          metric_id: `beneficiary_attendance_age_${band}`,
          period,
          value,
          source,
          remarks: 'Age at session date.' +
            (unbanded ? ` ${unbanded.toLocaleString('en-SG')} ${unbanded === 1 ? 'entry is' : 'entries are'} not in any age band because no usable date of birth was recorded.` : ''),
        }));
      }
    }

    if (options.includeAnnualPeople) {
      const byMember = new Map<string, AcceptedMemberRow[]>();
      for (const row of centreRows) {
        const memberRows = byMember.get(row.memberId) ?? [];
        memberRows.push(row);
        byMember.set(row.memberId, memberRows);
      }
      const people = [...byMember.values()].map(memberRows => {
        const rawGender = canonicalValue(memberRows.map(row => row.rawGender), value => value);
        const dateOfBirth = canonicalValue(
          memberRows.map(row => row.dateOfBirth),
          value => value ? `${value.year}-${value.month}-${value.day}` : '',
        );
        return {gender: genderOf(rawGender), dateOfBirth};
      });
      const unknownGender = available.gender ? people.filter(person => !person.gender).length : 0;
      const bandCounts = [0, 0, 0, 0, 0];
      let unbanded = 0;
      const ageBasis = {year: options.year + 1, month: 3, day: 31};
      for (const person of people) {
        const band = ageBandIndex(person.dateOfBirth ? ageOn(person.dateOfBirth, ageBasis) : null);
        if (band === null) { if (available.dateOfBirth) unbanded++; }
        else bandCounts[band]++;
      }
      warnings.unknownGenderPeople += unknownGender;
      warnings.unbandedPeople += unbanded;

      const peopleSource = `CaritaHub Member Attendance (Attended), deduplicated by Member ID, ${range}`;
      const peopleRemarks = `Counted once for the whole financial year FY${options.year}.` +
        (unknownGender ? ` ${unknownGender.toLocaleString('en-SG')} ${unknownGender === 1 ? 'person has' : 'people have'} no recorded gender.` : '');
      const annualValues: {suffix: string; value: number; remarks: string}[] = [
        {suffix: '', value: people.length, remarks: peopleRemarks},
      ];
      if (available.gender) {
        annualValues.push(
          {suffix: '_male', value: people.filter(person => person.gender === 'male').length, remarks: peopleRemarks},
          {suffix: '_female', value: people.filter(person => person.gender === 'female').length, remarks: peopleRemarks},
        );
      }
      if (available.dateOfBirth) {
        bandCounts.forEach((value, band) => annualValues.push({
          suffix: `_age_${band}`,
          value,
          remarks: `Age at 31 Mar ${options.year + 1} (financial year-end).` +
            (unbanded ? ` ${unbanded.toLocaleString('en-SG')} ${unbanded === 1 ? 'person is' : 'people are'} not in any age band because no usable date of birth was recorded.` : ''),
        }));
      }
      for (const prefix of ['beneficiary_people', 'outreach'] as const) {
        for (const annual of annualValues) {
          entriesByCentre[scope].push({
            scope,
            metric_id: prefix + annual.suffix,
            period: 0,
            value: annual.value,
            source: peopleSource,
            remarks: prefix === 'outreach'
              ? `${annual.remarks} Outreach = same distinct people as Unique people.`
              : annual.remarks,
          });
        }
      }
    }

    if (available.activityName) {
      const byActivity = new Map<string, AcceptedMemberRow[]>();
      for (const row of centreRows) {
        if (!row.activityName) continue;
        const activityRows = byActivity.get(row.activityName) ?? [];
        activityRows.push(row);
        byActivity.set(row.activityName, activityRows);
      }
      const ranked = [...byActivity.entries()].map(([activityName, activityRows]) => {
        const dates = activityRows.map(row => row.sessionDate).sort(compareDates);
        return {
          activityName,
          attendanceEntries: activityRows.length,
          uniquePeople: new Set(activityRows.map(row => row.memberId)).size,
          sessions: new Set(activityRows.map(row => `${row.sessionDate.year}-${row.sessionDate.month}-${row.sessionDate.day}`)).size,
          firstSession: dates[0],
          lastSession: dates[dates.length - 1],
        };
      }).sort((a, b) =>
        b.attendanceEntries - a.attendanceEntries ||
        b.uniquePeople - a.uniquePeople ||
        a.activityName.localeCompare(b.activityName, 'en-SG'));
      highlightsByCentre[scope] = ranked.slice(0, 5);
      highlightTieAtCutoff[scope] = ranked.length > 5 &&
        ranked[4].attendanceEntries === ranked[5].attendanceEntries &&
        ranked[4].uniquePeople === ranked[5].uniquePeople;
    }
  }

  return {entriesByCentre, highlightsByCentre, highlightTieAtCutoff, detectedCentres, detectedRange,
    zeroMonthCandidates: zeroMonthCandidates(accepted, detectedCentres, detectedRange), warnings};
}

export function aggregateVolunteerAttendance(
  rows: VolunteerAttendanceRow[],
  options: VolunteerAttendanceOptions,
): VolunteerAttendanceResult {
  const warnings = emptyWarnings(rows.length);
  type Accepted = {scope: CentreId; sessionDate: CalendarDate; period: number; hours: Decimal};
  const accepted: Accepted[] = [];

  for (const row of rows) {
    if (!isCalendarDate(row.sessionDate)) {
      warnings.invalidSessionDate++;
      continue;
    }
    if (!isAttended(row.status)) {
      warnings.nonAttended++;
      continue;
    }
    const scope = centreScopeForName(row.centreName);
    if (!scope) {
      warnings.excludedCentre++;
      continue;
    }
    if (compareDates(row.sessionDate, options.today) > 0) {
      warnings.futureDated++;
      continue;
    }
    if (financialYearForDate(row.sessionDate) !== options.year) {
      warnings.outOfFinancialYear++;
      continue;
    }
    let hours: Decimal;
    try {
      if (row.hours === null || row.hours === undefined || cleanText(row.hours) === '') throw new Error('blank');
      hours = new Decimal(row.hours);
    } catch {
      warnings.invalidHours++;
      continue;
    }
    if (!Number.isFinite(hours.toNumber()) || hours.isNegative()) {
      warnings.invalidHours++;
      continue;
    }
    accepted.push({scope, sessionDate: row.sessionDate, period: periodForDate(row.sessionDate), hours});
  }

  warnings.rowsAccepted = accepted.length;
  const confirmedCentres = new Set(options.confirmedCentres ?? []);
  const detectedCentres = centreScopes.filter(scope => confirmedCentres.has(scope) || accepted.some(row => row.scope === scope));
  const sortedDates = accepted.map(row => row.sessionDate).sort(compareDates);
  const detectedRange = sortedDates.length ? {first: sortedDates[0], last: sortedDates[sortedDates.length - 1]} : null;
  const entriesByCentre = emptyEntries();
  const coveredPeriods = coveredPeriodsFor(options.confirmedCoveredPeriods, options.year, options.today);

  for (const scope of detectedCentres) {
    const centreRows = accepted.filter(row => row.scope === scope);
    const centreDates = centreRows.map(row => row.sessionDate).sort(compareDates);
    const range = options.sourceRange
      ? formatRange(options.sourceRange.first, options.sourceRange.last)
      : centreDates.length
        ? formatRange(centreDates[0], centreDates[centreDates.length - 1])
        : formatRange({year: options.year, month: 4, day: 1}, {year: options.year + 1, month: 3, day: 31});
    const source = `CaritaHub Volunteer Attendance (Attended), ${centreLabels[scope]}, ${range}`;
    const periods = new Set([...centreRows.map(row => row.period), ...coveredPeriods]);
    for (const period of [...periods].sort((a, b) => a - b)) {
      const total = centreRows
        .filter(row => row.period === period)
        .reduce((sum, row) => sum.plus(row.hours), new Decimal(0));
      entriesByCentre[scope].push({
        scope,
        metric_id: 'volunteer_hours',
        period,
        value: total.toDecimalPlaces(2).toNumber(),
        source,
        remarks: 'Attended volunteer hours for the month; stored to two decimals and shown rounded to whole hours.',
      });
    }
  }

  return {entriesByCentre, detectedCentres, detectedRange,
    zeroMonthCandidates: zeroMonthCandidates(accepted, detectedCentres, detectedRange), warnings};
}

export function aggregateVolunteerSnapshot(
  rows: VolunteerSnapshotRow[],
  options: VolunteerSnapshotOptions,
): VolunteerSnapshotResult {
  const warnings = emptyWarnings(rows.length);
  const entriesByCentre = emptyEntries();
  const available = {
    status: options.availableFields?.status !== false,
    gender: options.availableFields?.gender !== false,
    age: options.availableFields?.age !== false,
  };

  if (options.year > options.currentFinancialYear) {
    warnings.snapshotBlocked = true;
    warnings.messages.push('A current Volunteers list cannot be recorded as a future financial year snapshot.');
    return {entriesByCentre, detectedCentres: [], warnings};
  }
  if (options.year < options.currentFinancialYear && !options.confirmedPastYearSnapshot) {
    warnings.snapshotBlocked = true;
    warnings.messages.push(`A current Volunteers list cannot show who was active last March. Confirm explicitly before writing today's snapshot into FY${options.year}.`);
    return {entriesByCentre, detectedCentres: [], warnings};
  }
  if (!available.status && !options.assumeActiveIfStatusMissing) {
    warnings.snapshotBlocked = true;
    warnings.messages.push('This export has no Status column. Filter the Volunteers list to Active before exporting, or include Status.');
    return {entriesByCentre, detectedCentres: [], warnings};
  }
  if (!available.gender) warnings.messages.push('This export has no Gender column, so the volunteer age-by-gender split cannot be filled.');
  if (!available.age) warnings.messages.push('This export has no age or Date of Birth column, so the volunteer age-by-gender split cannot be filled.');

  type Accepted = {scope: CentreId; gender: Gender; age: number | null};
  const accepted: Accepted[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const scope = centreScopeForName(row.centreName);
    if (!scope) {
      warnings.excludedCentre++;
      continue;
    }
    const status = normaliseWords(row.status);
    const active = available.status ? status === 'ACTIVE' : options.assumeActiveIfStatusMissing;
    if (!active) {
      warnings.inactiveVolunteers++;
      continue;
    }
    const volunteerId = cleanText(row.volunteerId);
    if (volunteerId) {
      const identity = `${scope}:${volunteerId}`;
      if (seen.has(identity)) {
        warnings.duplicateVolunteerRows++;
        continue;
      }
      seen.add(identity);
    }
    let age: number | null = null;
    if (row.ageYears !== null && row.ageYears !== undefined && cleanText(row.ageYears) !== '') {
      const parsed = Number(row.ageYears);
      age = Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
    } else if (isCalendarDate(row.dateOfBirth)) {
      age = ageOn(row.dateOfBirth, options.snapshotDate);
    }
    accepted.push({scope, gender: genderOf(row.gender), age});
  }

  warnings.rowsAccepted = accepted.length;
  const confirmedCentres = new Set(options.confirmedCentres ?? []);
  const detectedCentres = centreScopes.filter(scope => confirmedCentres.has(scope) || accepted.some(row => row.scope === scope));
  const pastYear = options.year < options.currentFinancialYear;

  for (const scope of detectedCentres) {
    const centreRows = accepted.filter(row => row.scope === scope);
    const source = `CaritaHub Volunteers list (Active), ${centreLabels[scope]}, snapshot ${formatDate(options.snapshotDate)}`;
    const remarks = pastYear
      ? `Current CaritaHub Volunteers list recorded for FY${options.year} at staff confirmation; this is not a reconstructed March snapshot. Age at snapshot date.`
      : 'Interim snapshot; the March snapshot replaces it at financial year-end. Age at snapshot date.';
    entriesByCentre[scope].push({
      scope,
      metric_id: 'active_volunteers',
      period: 12,
      value: centreRows.length,
      source,
      remarks,
    });

    if (available.gender && available.age) {
      const counts = Array.from({length: 5}, () => ({male: 0, female: 0}));
      for (const row of centreRows) {
        const band = ageBandIndex(row.age);
        if (!row.gender) warnings.unknownGenderVolunteers++;
        if (band === null) warnings.unbandedVolunteers++;
        if (row.gender && band !== null) counts[band][row.gender]++;
      }
      counts.forEach((count, band) => {
        for (const gender of ['male', 'female'] as const) {
          entriesByCentre[scope].push({
            scope,
            metric_id: `volunteer_age_${band}_${gender}`,
            period: 12,
            value: count[gender],
            source,
            remarks,
          });
        }
      });
    }
  }

  return {entriesByCentre, detectedCentres, warnings};
}

export type CaritaPreviewRow = {
  scope: CentreId;
  entry: Entry;
  metric: Metric;
  previous?: MetricValue;
  unchanged: boolean;
};

export function caritaPreviewKey(row: Pick<CaritaPreviewRow, 'scope' | 'entry'>): string {
  return `${row.scope}:${key(row.entry.metric_id, row.entry.period)}`;
}

/**
 * Convert aggregate entries to the existing import preview shape. Saved
 * values are per centre because a CaritaHub file may contain both centres.
 */
export function buildCaritaPreview(
  entriesByCentre: Record<CentreId, AggregateEntry[]>,
  metrics: Metric[],
  savedByCentre: Partial<Record<CentreId, Map<string, MetricValue>>>,
): CaritaPreviewRow[] {
  const metricIndex = new Map(metrics.map(metric => [metric.id, metric]));
  const rows: CaritaPreviewRow[] = [];
  for (const scope of centreScopes) {
    const saved = savedByCentre[scope] ?? new Map<string, MetricValue>();
    for (const aggregate of entriesByCentre[scope]) {
      const metric = metricIndex.get(aggregate.metric_id);
      if (!metric || metric.depends) throw new Error(`CaritaHub import produced a non-editable metric: ${aggregate.metric_id}`);
      const previous = saved.get(key(aggregate.metric_id, aggregate.period));
      const entry: Entry = {
        metric_id: aggregate.metric_id,
        period: aggregate.period,
        value: aggregate.value,
        source: aggregate.source,
        remarks: aggregate.remarks,
        expected_updated_at: previous?.updated_at ?? null,
      };
      rows.push({
        scope,
        entry,
        metric,
        previous,
        // Unchanged means the figure itself is the same. The generated
        // source/remarks almost always differ from the saved ones (new
        // export range), so comparing them marked every equal figure as
        // a change to save. Equal figures are labelled Unchanged and
        // excluded from the save count and from saving.
        unchanged: previous !== undefined && previous.value === entry.value,
      });
    }
  }
  return rows;
}

/**
 * CaritaHub mode pre-ticks changed Replace rows. Add rows are saved by
 * default in the dialog; unchanged rows are never saved.
 */
export function initialSelectedReplacements(rows: CaritaPreviewRow[]): Set<string> {
  return new Set(rows.filter(row => row.previous && !row.unchanged).map(caritaPreviewKey));
}

export type HighlightUpdate = {
  slot: number;
  fields: (string | null)[];
  source: string;
  remarks: string;
  previous?: Narrative;
};

/**
 * Programme-highlight updates from the top activities in an export.
 * Only the name and number fields are written; Brief Description and
 * Key Outcome / Impact are preserved exactly as entered (HQ wording).
 * Slots beyond the candidate list are left untouched.
 */
export function buildHighlightUpdates(
  candidates: HighlightCandidate[],
  existing: Narrative[],
  scope: CentreId,
  range: {first: CalendarDate; last: CalendarDate} | null,
): HighlightUpdate[] {
  const source = `CaritaHub Member Attendance (Attended), ${centreLabels[scope]}` +
    (range ? `, ${formatRange(range.first, range.last)}` : '');
  const remarks = 'Top five activities by attendance entries from the CaritaHub export. ' +
    'Brief Description and Key Outcome / Impact are kept as entered and still need HQ wording where blank.';
  return candidates.slice(0, 5).map((candidate, index) => {
    const slot = index + 1;
    const previous = existing.find(record => record.slot === slot);
    return {
      slot,
      fields: [
        candidate.activityName,
        `${candidate.attendanceEntries.toLocaleString('en-SG')} attendance entries`,
        `${candidate.uniquePeople.toLocaleString('en-SG')} unique participants`,
        previous?.fields[3] ?? null,
        previous?.fields[4] ?? null,
        `${candidate.sessions.toLocaleString('en-SG')} ${candidate.sessions === 1 ? 'session' : 'sessions'} ` +
          `(${formatRange(candidate.firstSession, candidate.lastSession)})`,
      ],
      source,
      remarks,
      previous,
    };
  });
}
