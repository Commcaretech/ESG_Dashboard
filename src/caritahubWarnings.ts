import type {NormalisedExport} from './caritahubHeaders.ts';
import type {
  MemberAttendanceResult,
  VolunteerAttendanceResult,
  VolunteerSnapshotResult,
} from './caritahubImport.ts';

/**
 * Plain-language preview warnings for a CaritaHub export: every exclusion
 * is counted and explained, so staff can see exactly what was left out
 * and why. Kept in a pure module so the wording is unit-tested.
 */

type AggregationResult = MemberAttendanceResult | VolunteerAttendanceResult | VolunteerSnapshotResult;

function count(n: number): string {
  return n.toLocaleString('en-SG');
}
function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

function breakdown(counts: [string, number][], exclude: (value: string) => boolean): string {
  const parts = counts.filter(([value]) => !exclude(value))
    .map(([value, n]) => `${value}: ${count(n)}`);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

export function warningLines(
  normalised: NormalisedExport,
  result: AggregationResult,
  year: number,
): string[] {
  const type = normalised.inspection.type;
  const w = result.warnings;
  const lines: string[] = [];
  if (normalised.inspection.personalColumns.length) {
    lines.push(`This file contains personal-detail columns (${normalised.inspection.personalColumns.join(', ')}). ` +
      'They are ignored — never uploaded or stored. Next time, leave them unticked in CaritaHub.');
  }
  if (!normalised.hasStatusColumn && type !== 'volunteers') {
    lines.push('This export has no Status column, so every row was counted. ' +
      'Make sure you filtered to Attended in CaritaHub before exporting.');
  }
  if (w.nonAttended) {
    lines.push(`${count(w.nonAttended)} ${plural(w.nonAttended, 'row was', 'rows were')} not Attended and ` +
      `left out${breakdown(normalised.statusCounts, v => v.trim().toUpperCase() === 'ATTENDED')}.`);
  }
  if (w.inactiveVolunteers) {
    lines.push(`${count(w.inactiveVolunteers)} ${plural(w.inactiveVolunteers, 'volunteer is', 'volunteers are')} ` +
      `not Active and left out${breakdown(normalised.statusCounts, v => v.trim().toUpperCase() === 'ACTIVE')}.`);
  }
  if (w.excludedCentre) {
    const noun = type === 'volunteers'
      ? plural(w.excludedCentre, 'centre listing is', 'centre listings are')
      : plural(w.excludedCentre, 'row is', 'rows are');
    lines.push(`${count(w.excludedCentre)} ${noun} for other centres and left out` +
      `${breakdown(normalised.centreCounts, v =>
        ['TZU CHI SEEN @ BUKIT BATOK', 'TZU CHI SEEN @ NANYANG'].includes(v.trim().replace(/\s+/g, ' ').toUpperCase()))}. ` +
      'Only Bukit Batok and Nanyang are recorded here.');
  }
  if (w.outOfFinancialYear) {
    lines.push(`${count(w.outOfFinancialYear)} ${plural(w.outOfFinancialYear, 'row is', 'rows are')} outside ` +
      `FY${year} (1 Apr ${year}–31 Mar ${year + 1}) and left out.`);
  }
  if (w.futureDated) {
    lines.push(`${count(w.futureDated)} ${plural(w.futureDated, 'row is', 'rows are')} dated after today and ` +
      'left out of every figure. Check the session dates in CaritaHub.');
  }
  if (w.blankMemberId) {
    lines.push(`${count(w.blankMemberId)} ${plural(w.blankMemberId, 'row has', 'rows have')} no Member ID and ` +
      'left out of every figure, including attendance.');
  }
  if (w.invalidSessionDate) {
    lines.push(`${count(w.invalidSessionDate)} ${plural(w.invalidSessionDate, 'row has', 'rows have')} no usable ` +
      'session date and left out.');
  }
  if (w.invalidHours) {
    lines.push(`${count(w.invalidHours)} ${plural(w.invalidHours, 'row has', 'rows have')} no usable Hours ` +
      'value and left out.');
  }
  if (w.blankActivityName) {
    lines.push(`${count(w.blankActivityName)} ${plural(w.blankActivityName, 'row has', 'rows have')} no activity ` +
      'name; counted in attendance but not in programme counts.');
  }
  if (w.duplicateVolunteerRows) {
    lines.push(`${count(w.duplicateVolunteerRows)} duplicate volunteer ${plural(w.duplicateVolunteerRows, 'row was', 'rows were')} ` +
      'left out so nobody is counted twice for one centre.');
  }
  if (w.unknownGenderEntries) {
    lines.push(`${count(w.unknownGenderEntries)} attendance ${plural(w.unknownGenderEntries, 'entry has', 'entries have')} ` +
      'no recorded gender; in the headline total only.');
  }
  if (w.unbandedEntries) {
    lines.push(`${count(w.unbandedEntries)} attendance ${plural(w.unbandedEntries, 'entry has', 'entries have')} ` +
      'no usable date of birth; not in any age band.');
  }
  if (w.unknownGenderPeople) {
    lines.push(`${count(w.unknownGenderPeople)} ${plural(w.unknownGenderPeople, 'person has', 'people have')} ` +
      'no recorded gender; in the people total only.');
  }
  if (w.unbandedPeople) {
    lines.push(`${count(w.unbandedPeople)} ${plural(w.unbandedPeople, 'person has', 'people have')} ` +
      'no usable date of birth; not in any people age band.');
  }
  if (w.unknownGenderVolunteers) {
    lines.push(`${count(w.unknownGenderVolunteers)} ${plural(w.unknownGenderVolunteers, 'volunteer has', 'volunteers have')} ` +
      'no recorded gender; in the headcount only.');
  }
  if (w.unbandedVolunteers) {
    lines.push(`${count(w.unbandedVolunteers)} ${plural(w.unbandedVolunteers, 'volunteer has', 'volunteers have')} ` +
      'no usable age; not in any age band.');
  }
  // Aggregator messages, minus the missing-column ones the checklist
  // already covers with the exact field to tick. The snapshot Status
  // block reason is kept: staff need to know why nothing filled.
  for (const message of w.messages) {
    if (!/^This export has no (Activity Name|Gender|Date of Birth|age)/.test(message)) {
      lines.push(message);
    }
  }
  return lines;
}

