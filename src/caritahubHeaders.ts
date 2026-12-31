import {
  isCalendarDate,
  type CalendarDate,
  type MemberAttendanceRow,
  type VolunteerAttendanceRow,
  type VolunteerSnapshotRow,
} from './caritahubImport.ts';

/**
 * Header mapping and row normalisation for CaritaHub exports.
 *
 * Header names below are verified from real CaritaHub exports (31 Dec
 * 2026): the exported file's headers are exactly the field-picker labels.
 * Aliases are accepted defensively for files staff re-saved or renamed.
 * Everything here runs in the browser; member/volunteer rows are only
 * normalised for aggregation and are never sent or stored.
 */

export type RawCell = string | number | boolean | Date | null | undefined;
export type HeaderMapping<Field extends string> = Partial<Record<Field, string>>;
export type CaritaHubExportType = 'memberAttendance' | 'volunteerAttendance' | 'volunteers';

export type MemberAttendanceField =
  | 'centreName' | 'activityName' | 'sessionDate' | 'memberId'
  | 'gender' | 'dateOfBirth' | 'status';
export type VolunteerAttendanceField = 'centreName' | 'sessionDate' | 'hours' | 'status';
export type VolunteerSnapshotField =
  | 'centreName' | 'volunteerId' | 'status' | 'gender' | 'dateOfBirth' | 'ageYears';

export type FieldRequirement = 'essential' | 'recommended' | 'optional';

export type ExportFieldSpec = {
  key: string;
  /** Checklist label shown to staff. */
  label: string;
  /** Exact field to tick in the CaritaHub export picker. */
  caritaHubField: string;
  /** Accepted file headers; the verified CaritaHub header is first. */
  headers: string[];
  requirement: FieldRequirement;
  /** What this column fills, or what stays blank without it. */
  fills: string;
};

export type ExportSpec = {
  label: string;
  /** Where staff export it from in CaritaHub. */
  where: string;
  fields: ExportFieldSpec[];
};

export const caritaHubExportSpecs: Record<CaritaHubExportType, ExportSpec> = {
  memberAttendance: {
    label: 'Member Attendance export',
    where: 'CaritaHub → Reports → AAC Activities → Member Attendance',
    fields: [
      {key: 'activityName', label: 'Activity Name', caritaHubField: 'Activity Name',
        headers: ['Activity Name'], requirement: 'recommended',
        fills: 'Fills programme counts and programme highlights. Without it those stay blank.'},
      {key: 'gender', label: 'Gender', caritaHubField: 'Gender',
        headers: ['Gender'], requirement: 'recommended',
        fills: 'Fills the male/female splits. Without it only headline totals fill.'},
      {key: 'memberId', label: 'Member ID', caritaHubField: 'Name/Member ID',
        headers: ['Name/Member ID', 'Member ID'], requirement: 'essential',
        fills: 'Needed to count each person once for the year.'},
      {key: 'dateOfBirth', label: 'Date of Birth', caritaHubField: 'Name/Date of Birth',
        headers: ['Name/Date of Birth', 'Date of Birth'], requirement: 'recommended',
        fills: 'Fills the age bands. Without it age bands stay blank.'},
      {key: 'sessionDate', label: 'Session Date', caritaHubField: 'Session Detail/Date',
        headers: ['Session Detail/Date', 'Session Date', 'Date'], requirement: 'essential',
        fills: 'Needed to place each visit in its month.'},
      {key: 'centreName', label: 'Centre', caritaHubField: 'Session Detail/AAC Centres',
        headers: ['Session Detail/AAC Centres', 'AAC Centres'], requirement: 'essential',
        fills: 'Needed to record each visit under Bukit Batok or Nanyang.'},
      {key: 'status', label: 'Status', caritaHubField: 'Status',
        headers: ['Status', 'Session Status'], requirement: 'optional',
        fills: 'Lets ESGHub leave out rows that were not Attended. Without it, filter to Attended in CaritaHub before exporting.'},
    ],
  },
  volunteerAttendance: {
    label: 'Volunteer Attendance export',
    where: 'CaritaHub → Reports → Volunteer Attendance',
    fields: [
      {key: 'centreName', label: 'Centre', caritaHubField: 'AAC Centres',
        headers: ['AAC Centres'], requirement: 'essential',
        fills: 'Needed to record hours under Bukit Batok or Nanyang.'},
      {key: 'hours', label: 'Hours', caritaHubField: 'Hours',
        headers: ['Hours'], requirement: 'essential',
        fills: 'The volunteer hours for each session.'},
      {key: 'sessionDate', label: 'Date', caritaHubField: 'Date',
        headers: ['Date', 'Session Detail/Date', 'Session Date'], requirement: 'essential',
        fills: 'Needed to place hours in their month.'},
      {key: 'status', label: 'Status', caritaHubField: 'Status',
        headers: ['Status', 'Session Status'], requirement: 'optional',
        fills: 'Lets ESGHub leave out rows that were not Attended. Without it, filter to Attended in CaritaHub before exporting.'},
    ],
  },
  volunteers: {
    label: 'Volunteers list export',
    where: 'CaritaHub → Volunteers',
    fields: [
      {key: 'volunteerId', label: 'ID', caritaHubField: 'ID',
        headers: ['ID', 'Volunteer ID'], requirement: 'recommended',
        fills: 'Stops the same volunteer being counted twice for one centre.'},
      {key: 'ageYears', label: 'Age', caritaHubField: 'Age',
        headers: ['Age'], requirement: 'recommended',
        fills: 'With Gender, fills the age-by-gender split. Date of Birth can be used instead.'},
      {key: 'gender', label: 'Gender', caritaHubField: 'Gender',
        headers: ['Gender'], requirement: 'recommended',
        fills: 'With Age, fills the age-by-gender split. Without it only the headcount fills.'},
      {key: 'centreName', label: 'Centre', caritaHubField: 'My AAC Centres',
        headers: ['My AAC Centres', 'Applicant AAC Centre', 'AAC Centres'], requirement: 'essential',
        fills: 'Needed to record volunteers under Bukit Batok or Nanyang. A volunteer listed for both centres counts in each.'},
      {key: 'status', label: 'Volunteer Status', caritaHubField: 'Volunteer Status',
        headers: ['Volunteer Status', 'Status'], requirement: 'recommended',
        fills: 'Lets ESGHub count Active volunteers only. Without it, filter the list to Active before exporting.'},
      {key: 'dateOfBirth', label: 'Date of Birth', caritaHubField: 'Date of Birth',
        headers: ['Date of Birth', 'Name/Date of Birth'], requirement: 'optional',
        fills: 'Used for the age split only when Age is not in the file.'},
    ],
  },
};

export type FieldStatus = {spec: ExportFieldSpec; found: string | null};

export type HeaderInspection = {
  type: CaritaHubExportType | null;
  fields: FieldStatus[];
  missingEssential: ExportFieldSpec[];
  /** Personal-detail columns present in the file (ignored, never stored). */
  personalColumns: string[];
  headers: string[];
};

export function normaliseHeaderName(header: string): string {
  return header.replace(/^\uFEFF/, '').trim().replace(/\s+/g, ' ').toLowerCase();
}

const personalHeaderNames = new Set([
  'name', 'member name', 'volunteer name', 'full name', 'name/name',
  'nric', 'fin', 'ic', 'phone', 'mobile', 'contact number', 'email',
  'email address', 'address', 'residential address',
]);

function headerIndex(headers: string[]): Map<string, number> {
  const index = new Map<string, number>();
  headers.forEach((header, i) => {
    const name = normaliseHeaderName(header);
    if (name && !index.has(name)) index.set(name, i);
  });
  return index;
}

function findHeader(index: Map<string, number>, aliases: string[]): string | null {
  for (const alias of aliases) {
    if (index.has(normaliseHeaderName(alias))) return alias;
  }
  return null;
}

/**
 * Work out which CaritaHub export a file is from its headers, and which
 * expected columns are present or missing. Detection uses distinctive
 * columns (Member ID, My AAC Centres / Volunteer Status, Hours) so a
 * file missing a recommended column is still recognised and the
 * checklist can name the field to tick.
 */
export function inspectCaritaHubHeaders(headers: string[]): HeaderInspection {
  const index = headerIndex(headers);
  const has = (aliases: string[]) => findHeader(index, aliases) !== null;
  const memberId = has(['Name/Member ID', 'Member ID']);
  const activityName = has(['Activity Name']);
  const sessionDetailDate = has(['Session Detail/Date']);
  const hours = has(['Hours']);
  const myCentres = has(['My AAC Centres']);
  const volunteerStatus = has(['Volunteer Status']);
  const idAgeGender = has(['ID', 'Volunteer ID']) && has(['Age']) && has(['Gender']);

  let type: CaritaHubExportType | null = null;
  if ((memberId && (sessionDetailDate || activityName)) || (activityName && sessionDetailDate)) {
    type = 'memberAttendance';
  } else if (myCentres || volunteerStatus || (idAgeGender && !hours)) {
    type = 'volunteers';
  } else if (hours && (has(['Date']) || has(['AAC Centres']))) {
    type = 'volunteerAttendance';
  }

  const personalColumns = headers.filter(header => personalHeaderNames.has(normaliseHeaderName(header)));
  if (!type) return {type: null, fields: [], missingEssential: [], personalColumns, headers};

  const fields = caritaHubExportSpecs[type].fields.map(spec => ({
    spec,
    found: findHeader(index, spec.headers),
  }));
  return {
    type,
    fields,
    missingEssential: fields
      .filter(field => !field.found && field.spec.requirement === 'essential')
      .map(field => field.spec),
    personalColumns,
    headers,
  };
}

export function cellText(cell: RawCell): string {
  if (cell === null || cell === undefined || cell instanceof Date) return '';
  return String(cell).trim();
}

export function cellNumber(cell: RawCell): number | null {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null;
  if (typeof cell !== 'string') return null;
  const text = cell.trim().replaceAll(',', '');
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/**
 * Parse a date cell defensively. CaritaHub writes ISO text
 * (yyyy-mm-dd); Excel date cells arrive as Date at UTC midnight; a file
 * re-saved in Excel may hold dd/mm/yyyy text or a bare Excel serial.
 */
export function parseCalendarDate(cell: RawCell): CalendarDate | null {
  if (cell instanceof Date) {
    if (!Number.isFinite(cell.getTime())) return null;
    const date = {year: cell.getUTCFullYear(), month: cell.getUTCMonth() + 1, day: cell.getUTCDate()};
    return isCalendarDate(date) ? date : null;
  }
  if (typeof cell === 'number') {
    // Bare Excel serial (date formatting lost). 20000 ≈ Oct 1954,
    // 90000 ≈ Jun 2146; anything outside is not a date in our data.
    if (!Number.isFinite(cell) || cell < 20000 || cell > 90000) return null;
    const parsed = new Date(Date.UTC(1899, 11, 30) + Math.floor(cell) * 86_400_000);
    const date = {year: parsed.getUTCFullYear(), month: parsed.getUTCMonth() + 1, day: parsed.getUTCDate()};
    return isCalendarDate(date) ? date : null;
  }
  if (typeof cell !== 'string') return null;
  const text = cell.trim();
  if (!text) return null;
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/.exec(text);
  if (match) {
    const date = {year: Number(match[1]), month: Number(match[2]), day: Number(match[3])};
    return isCalendarDate(date) ? date : null;
  }
  // Day-first, as displayed in CaritaHub and Singapore generally.
  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[ T].*)?$/.exec(text);
  if (match) {
    const date = {year: Number(match[3]), month: Number(match[2]), day: Number(match[1])};
    return isCalendarDate(date) ? date : null;
  }
  return null;
}

export type NormalisedExport = {
  inspection: HeaderInspection;
  /** Data rows in the file, before any centre expansion. */
  rowsRead: number;
  memberRows: MemberAttendanceRow[];
  volunteerRows: VolunteerAttendanceRow[];
  snapshotRows: VolunteerSnapshotRow[];
  /** Column availability flags for the aggregators. */
  memberAvailable: {activityName: boolean; gender: boolean; dateOfBirth: boolean};
  snapshotAvailable: {status: boolean; gender: boolean; age: boolean};
  hasStatusColumn: boolean;
  /** Row counts by status value as written in the file. */
  statusCounts: [string, number][];
  /** Row counts by centre string as written in the file. */
  centreCounts: [string, number][];
  /** Session-date counts by financial year (attendance exports). */
  financialYears: [number, number][];
};

function countValues(values: string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const value of values) {
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en-SG'));
}

/**
 * Turn raw sheet rows into normalised aggregator rows. Only the mapped
 * columns are read; personal columns (Name, NRIC, …) are never touched.
 */
export function normaliseCaritaHubExport(headers: string[], rows: RawCell[][]): NormalisedExport {
  const inspection = inspectCaritaHubHeaders(headers);
  const index = headerIndex(headers);
  const column = (aliases: string[]): number => {
    for (const alias of aliases) {
      const found = index.get(normaliseHeaderName(alias));
      if (found !== undefined) return found;
    }
    return -1;
  };
  const cell = (row: RawCell[], aliases: string[]): RawCell => {
    const at = column(aliases);
    return at < 0 ? null : row[at] ?? null;
  };
  const present = (key: string) =>
    inspection.fields.some(field => field.spec.key === key && field.found !== null);

  const result: NormalisedExport = {
    inspection,
    rowsRead: rows.length,
    memberRows: [],
    volunteerRows: [],
    snapshotRows: [],
    memberAvailable: {
      activityName: present('activityName'),
      gender: present('gender'),
      dateOfBirth: present('dateOfBirth'),
    },
    snapshotAvailable: {
      status: present('status'),
      gender: present('gender'),
      age: present('ageYears') || present('dateOfBirth'),
    },
    hasStatusColumn: present('status'),
    statusCounts: [],
    centreCounts: [],
    financialYears: [],
  };
  if (!inspection.type) return result;

  const statuses: string[] = [];
  const centres: string[] = [];
  const years = new Map<number, number>();
  const noteDate = (date: CalendarDate | null) => {
    if (date) {
      const fy = date.month >= 4 ? date.year : date.year - 1;
      years.set(fy, (years.get(fy) ?? 0) + 1);
    }
  };

  if (inspection.type === 'memberAttendance') {
    for (const row of rows) {
      // Session Detail/AAC Centres is the session's centre; fall back to
      // AAC Centres when the session column is absent or blank.
      const centreName = cellText(cell(row, ['Session Detail/AAC Centres'])) ||
        cellText(cell(row, ['AAC Centres']));
      const status = cellText(cell(row, ['Status', 'Session Status']));
      const sessionDate = parseCalendarDate(cell(row, ['Session Detail/Date', 'Session Date', 'Date']));
      statuses.push(status);
      centres.push(centreName);
      noteDate(sessionDate);
      result.memberRows.push({
        centreName,
        activityName: cellText(cell(row, ['Activity Name'])),
        sessionDate,
        memberId: cellText(cell(row, ['Name/Member ID', 'Member ID'])),
        gender: cellText(cell(row, ['Gender'])),
        dateOfBirth: parseCalendarDate(cell(row, ['Name/Date of Birth', 'Date of Birth'])),
        status: status || null,
      });
    }
  } else if (inspection.type === 'volunteerAttendance') {
    for (const row of rows) {
      const centreName = cellText(cell(row, ['AAC Centres']));
      const status = cellText(cell(row, ['Status', 'Session Status']));
      const sessionDate = parseCalendarDate(cell(row, ['Date', 'Session Detail/Date', 'Session Date']));
      statuses.push(status);
      centres.push(centreName);
      noteDate(sessionDate);
      const hours = cell(row, ['Hours']);
      result.volunteerRows.push({
        centreName,
        sessionDate,
        hours: typeof hours === 'number' || typeof hours === 'string' ? hours : null,
        status: status || null,
      });
    }
  } else {
    for (const row of rows) {
      const status = cellText(cell(row, ['Volunteer Status', 'Status']));
      statuses.push(status);
      // My AAC Centres may list several centres; the volunteer counts
      // in each Bukit Batok / Nanyang centre listed.
      const centreText = cellText(cell(row, ['My AAC Centres', 'Applicant AAC Centre', 'AAC Centres']));
      const parts = centreText.split(/[,;\n|]+/).map(part => part.trim()).filter(Boolean);
      const ageCell = cell(row, ['Age']);
      const base = {
        volunteerId: cellText(cell(row, ['ID', 'Volunteer ID'])),
        status: status || null,
        gender: cellText(cell(row, ['Gender'])),
        dateOfBirth: parseCalendarDate(cell(row, ['Date of Birth', 'Name/Date of Birth'])),
        ageYears: cellNumber(ageCell),
      };
      if (!parts.length) {
        centres.push('');
        result.snapshotRows.push({...base, centreName: ''});
      } else {
        for (const part of parts) {
          centres.push(part);
          result.snapshotRows.push({...base, centreName: part});
        }
      }
    }
  }

  result.statusCounts = countValues(statuses);
  result.centreCounts = countValues(centres);
  result.financialYears = [...years.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  return result;
}

/** Generic mapping helper kept for template-style header maps. */
export function mapRawRows<Field extends string>(
  headers: string[],
  rows: RawCell[][],
  mapping: HeaderMapping<Field>,
): {rows: Partial<Record<Field, RawCell>>[]; missingFields: Field[]} {
  const index = headerIndex(headers);
  const fieldIndex = new Map<Field, number>();
  const missingFields: Field[] = [];
  for (const [field, header] of Object.entries(mapping) as [Field, string | undefined][]) {
    if (!header) continue;
    const at = index.get(normaliseHeaderName(header));
    if (at === undefined) missingFields.push(field);
    else fieldIndex.set(field, at);
  }
  return {
    missingFields,
    rows: rows.map(row => {
      const mapped: Partial<Record<Field, RawCell>> = {};
      for (const [field, at] of fieldIndex) mapped[field] = row[at];
      return mapped;
    }),
  };
}
