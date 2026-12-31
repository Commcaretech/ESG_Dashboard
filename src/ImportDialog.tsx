import {useRef, useState} from 'react';
import {displayLabel, displayUnit} from './displayLabel';
import {importTemplate, maxFileBytes, previewImport, type Entry} from './importCsv';
import {display, key, months, type Metric, type MetricValue, type Narrative} from './report';
import {centreLabels, centreScopes, type CentreId} from './centres';
import {
  caritaHubExportSpecs,
  normaliseCaritaHubExport,
  type NormalisedExport,
} from './caritahubHeaders';
import {readCaritaHubFile} from './caritahubFile';
import {
  aggregateMemberAttendance,
  aggregateVolunteerAttendance,
  aggregateVolunteerSnapshot,
  buildCaritaPreview,
  buildHighlightUpdates,
  caritaPreviewKey,
  initialSelectedReplacements,
  periodForDate,
  type CalendarDate,
  type CaritaPreviewRow,
  type HighlightUpdate,
  type MemberAttendanceResult,
  type VolunteerAttendanceResult,
  type VolunteerSnapshotResult,
} from './caritahubImport';

export function downloadCsv(contents: string, filename: string) {
  const url = URL.createObjectURL(new Blob([contents], {type: 'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type AggregationResult = MemberAttendanceResult | VolunteerAttendanceResult | VolunteerSnapshotResult;

type Confirmations = {
  annualCoverage: boolean;
  zeroMonths: boolean;
  pastSnapshot: boolean;
  assumeActive: boolean;
};

const noConfirmations: Confirmations = {
  annualCoverage: false,
  zeroMonths: false,
  pastSnapshot: false,
  assumeActive: false,
};

function todayLocal(): CalendarDate {
  const now = new Date();
  return {year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate()};
}

const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function formatDate(date: CalendarDate): string {
  return `${date.day} ${monthShort[date.month - 1]} ${date.year}`;
}
function formatRange(range: {first: CalendarDate; last: CalendarDate}): string {
  return range.first.year === range.last.year && range.first.month === range.last.month &&
    range.first.day === range.last.day
    ? formatDate(range.first)
    : `${formatDate(range.first)}–${formatDate(range.last)}`;
}
function count(n: number): string {
  return n.toLocaleString('en-SG');
}
function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

function coveredPeriods(range: {first: CalendarDate; last: CalendarDate} | null): number[] {
  if (!range) return [];
  const first = periodForDate(range.first);
  const last = periodForDate(range.last);
  return Array.from({length: last - first + 1}, (_, i) => first + i);
}

function aggregate(
  normalised: NormalisedExport,
  year: number,
  currentFinancialYear: number,
  confirmations: Confirmations,
): AggregationResult {
  const type = normalised.inspection.type;
  const today = todayLocal();
  if (type === 'memberAttendance') {
    const options = {
      year,
      today,
      includeAnnualPeople: confirmations.annualCoverage,
      availableFields: normalised.memberAvailable,
    };
    const firstPass = aggregateMemberAttendance(normalised.memberRows, options);
    if (!confirmations.zeroMonths) return firstPass;
    return aggregateMemberAttendance(normalised.memberRows, {
      ...options,
      confirmedCoveredPeriods: coveredPeriods(firstPass.detectedRange),
    });
  }
  if (type === 'volunteerAttendance') {
    const firstPass = aggregateVolunteerAttendance(normalised.volunteerRows, {year, today});
    if (!confirmations.zeroMonths) return firstPass;
    return aggregateVolunteerAttendance(normalised.volunteerRows, {
      year,
      today,
      confirmedCoveredPeriods: coveredPeriods(firstPass.detectedRange),
    });
  }
  return aggregateVolunteerSnapshot(normalised.snapshotRows, {
    year,
    currentFinancialYear,
    snapshotDate: today,
    confirmedPastYearSnapshot: confirmations.pastSnapshot,
    assumeActiveIfStatusMissing: confirmations.assumeActive,
    availableFields: normalised.snapshotAvailable,
  });
}

function breakdown(counts: [string, number][], exclude: (value: string) => boolean): string {
  const parts = counts.filter(([value]) => !exclude(value))
    .map(([value, n]) => `${value}: ${count(n)}`);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

function warningLines(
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
    const noun = type === 'volunteers' ? 'centre listings are' : 'rows are';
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

function formatDelta(metric: Metric, previous: MetricValue | undefined, value: number): string {
  if (!previous || previous.value === null) return '—';
  const delta = value - previous.value;
  if (delta === 0) return 'No change';
  const sign = delta > 0 ? '+' : '−';
  const abs = Math.abs(delta);
  const text = metric.type === 'count'
    ? count(abs)
    : abs.toLocaleString('en-SG', {maximumFractionDigits: 2});
  return sign + text;
}

export function ImportDialog({
  metrics, templateMetrics, year, period, scope, savedByCentre, highlightsByCentre,
  currentFinancialYear, close, saveTemplate, saveCentre, saveHighlights, finish,
}: {
  metrics: Metric[];
  templateMetrics: Metric[];
  year: number;
  period: number;
  scope: CentreId;
  savedByCentre: Record<CentreId, Map<string, MetricValue>>;
  highlightsByCentre: Record<CentreId, Narrative[]>;
  currentFinancialYear: number;
  close: () => void;
  saveTemplate: (entries: Entry[]) => Promise<void>;
  saveCentre: (scope: CentreId, entries: Entry[]) => Promise<number>;
  saveHighlights: (scope: CentreId, updates: HighlightUpdate[]) => Promise<void>;
  finish: (message: string) => void;
}) {
  const [mode, setMode] = useState<'caritahub' | 'template'>('caritahub');
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState('');
  const [error, setError] = useState('');

  // Template mode state (unchanged behaviour).
  const [preview, setPreview] = useState<ReturnType<typeof previewImport>>();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const saved = savedByCentre[scope];
  const templateEntries = preview?.rows.filter(row => !row.unchanged &&
    (!row.previous || selected.has(key(row.entry.metric_id, row.entry.period))))
    .map(row => row.entry) ?? [];

  // CaritaHub mode state.
  const normalisedRef = useRef<NormalisedExport | undefined>(undefined);
  const [fileName, setFileName] = useState('');
  const [normalised, setNormalised] = useState<NormalisedExport>();
  const [result, setResult] = useState<AggregationResult>();
  const [previewRows, setPreviewRows] = useState<CaritaPreviewRow[]>([]);
  const [confirmations, setConfirmations] = useState<Confirmations>(noConfirmations);
  const [includeHighlights, setIncludeHighlights] = useState(false);
  const [caritaSelected, setCaritaSelected] = useState<Set<string>>(new Set());
  const [savedCentres, setSavedCentres] = useState<Set<CentreId>>(new Set());
  const [highlightsSaved, setHighlightsSaved] = useState<Set<CentreId>>(new Set());
  const [saveReport, setSaveReport] = useState<string[]>([]);

  const type = normalised?.inspection.type ?? null;
  const memberResult = type === 'memberAttendance' ? result as MemberAttendanceResult : undefined;
  const detectedRange = result && 'detectedRange' in result ? result.detectedRange : null;
  const dominantFy = normalised?.financialYears[0]?.[0];
  const fyMismatch = Boolean(result && type !== 'volunteers' &&
    result.warnings.rowsAccepted === 0 && result.warnings.outOfFinancialYear > 0 &&
    dominantFy !== undefined && dominantFy !== year);
  const nothingAccepted = Boolean(result && result.warnings.rowsAccepted === 0 && !fyMismatch);
  const snapshotBlocked = Boolean(result?.warnings.snapshotBlocked);
  const missingEssential = normalised?.inspection.missingEssential ?? [];
  const blocking = !type || missingEssential.length > 0 || fyMismatch || nothingAccepted || snapshotBlocked;

  const entriesToSave = (centre: CentreId): Entry[] => previewRows
    .filter(row => row.scope === centre && !row.unchanged &&
      (!row.previous || caritaSelected.has(caritaPreviewKey(row))))
    .map(row => row.entry);
  const highlightUpdates = (centre: CentreId): HighlightUpdate[] =>
    memberResult ? buildHighlightUpdates(
      memberResult.highlightsByCentre[centre], highlightsByCentre[centre], centre,
      memberResult.detectedRange) : [];
  const highlightsToSave = includeHighlights && memberResult
    ? centreScopes.filter(centre => !highlightsSaved.has(centre) && highlightUpdates(centre).length > 0)
    : [];
  const centresToSave = centreScopes.filter(centre =>
    !savedCentres.has(centre) && entriesToSave(centre).length > 0);
  const canSaveCarita = !busy && !blocking && Boolean(result) &&
    (centresToSave.length > 0 || highlightsToSave.length > 0);

  function runAggregation(next: NormalisedExport, nextConfirmations: Confirmations) {
    const aggregated = aggregate(next, year, currentFinancialYear, nextConfirmations);
    setResult(aggregated);
    const rows = buildCaritaPreview(aggregated.entriesByCentre, metrics, savedByCentre);
    setPreviewRows(rows);
    setCaritaSelected(initialSelectedReplacements(rows));
  }

  async function readCarita(file?: File) {
    setError('');
    setSaveReport([]);
    setSavedCentres(new Set());
    setHighlightsSaved(new Set());
    setIncludeHighlights(false);
    setConfirmations(noConfirmations);
    setNormalised(undefined);
    setResult(undefined);
    setPreviewRows([]);
    normalisedRef.current = undefined;
    if (!file) return;
    setFileName(file.name);
    setBusy(true);
    try {
      const data = await readCaritaHubFile(file, setStage);
      setStage('Calculating totals…');
      await new Promise(resolve => setTimeout(resolve, 0));
      const next = normaliseCaritaHubExport(data.headers, data.rows);
      normalisedRef.current = next;
      setNormalised(next);
      if (next.inspection.type && !next.inspection.missingEssential.length) {
        runAggregation(next, noConfirmations);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The file could not be read.');
    } finally {
      setBusy(false);
      setStage('');
    }
  }

  function changeConfirmation(patch: Partial<Confirmations>) {
    const next = {...confirmations, ...patch};
    setConfirmations(next);
    const current = normalisedRef.current;
    if (current?.inspection.type && !current.inspection.missingEssential.length) {
      runAggregation(current, next);
    }
  }

  async function submitCarita() {
    if (!canSaveCarita) return;
    setBusy(true);
    setError('');
    const report: string[] = [];
    const doneCentres = new Set(savedCentres);
    const doneHighlights = new Set(highlightsSaved);
    let failed = false;
    for (const centre of centresToSave) {
      setStage(`Saving ${centreLabels[centre]}…`);
      try {
        const savedCount = await saveCentre(centre, entriesToSave(centre));
        doneCentres.add(centre);
        report.push(`${centreLabels[centre]}: ${count(savedCount)} ${plural(savedCount, 'entry', 'entries')} saved.`);
      } catch (e) {
        failed = true;
        report.push(`${centreLabels[centre]}: could not be saved — ` +
          (e instanceof Error ? e.message : 'the import failed.'));
      }
    }
    for (const centre of highlightsToSave) {
      setStage(`Saving ${centreLabels[centre]} programme highlights…`);
      try {
        await saveHighlights(centre, highlightUpdates(centre));
        doneHighlights.add(centre);
        report.push(`${centreLabels[centre]}: programme highlights updated.`);
      } catch (e) {
        failed = true;
        report.push(`${centreLabels[centre]} programme highlights: could not be saved — ` +
          (e instanceof Error ? e.message : 'the save failed.'));
      }
    }
    setSavedCentres(doneCentres);
    setHighlightsSaved(doneHighlights);
    setBusy(false);
    setStage('');
    if (failed) {
      setSaveReport(report);
    } else {
      finish('Import saved. ' + report.join(' '));
    }
  }

  async function readTemplate(file?: File) {
    setPreview(undefined);
    setSelected(new Set());
    setError('');
    if (!file) return;
    if (!/\.csv$/i.test(file.name) || file.size > maxFileBytes) {
      setError('Choose a CSV file up to 2 MB.');
      return;
    }
    setBusy(true);
    try {
      const parsed = previewImport(
        new TextDecoder('utf-8', {fatal: true}).decode(await file.arrayBuffer()),
        metrics, year, scope, saved);
      setPreview(parsed);
    } catch (e) {
      setError(e instanceof TypeError ? 'Save the spreadsheet as CSV UTF-8 and try again.' :
        e instanceof Error ? e.message : 'The file could not be read.');
    } finally { setBusy(false); }
  }

  async function submitTemplate() {
    if (!templateEntries.length || preview?.errors.length || busy) return;
    setBusy(true);
    setError('');
    try { await saveTemplate(templateEntries); }
    catch (e) { setError(e instanceof Error ? e.message : 'The import failed.'); }
    finally { setBusy(false); }
  }

  const warnings = normalised && result ? warningLines(normalised, result, year) : [];
  const spec = type ? caritaHubExportSpecs[type] : undefined;

  return <dialog className="import-dialog" aria-labelledby="import-title"
    ref={node => { if (node && !node.open) node.showModal(); }}
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <h2 id="import-title">Import data for FY{year}</h2>
    <div className="import-modes" role="group" aria-label="Import method">
      <button type="button" className={'import-mode' + (mode === 'caritahub' ? ' selected' : '')}
        aria-pressed={mode === 'caritahub'} disabled={busy}
        onClick={() => { setMode('caritahub'); setError(''); }}>
        <strong>CaritaHub export</strong>
        <span>Recommended. Export from CaritaHub and upload the file — ESGHub works out the totals and fills them in.</span>
      </button>
      <button type="button" className={'import-mode' + (mode === 'template' ? ' selected' : '')}
        aria-pressed={mode === 'template'} disabled={busy}
        onClick={() => { setMode('template'); setError(''); }}>
        <strong>ESGHub CSV template</strong>
        <span>Download the template, fill in totals you have already worked out, and upload it.</span>
      </button>
    </div>

    {mode === 'caritahub' ? <>
      <p className="muted">Upload a Member Attendance, Volunteer Attendance or Volunteers list export.
        The file is read in your browser — only totals are saved, never member or volunteer rows.
        If the file contains both Bukit Batok and Nanyang, both centres are updated,
        whichever centre you are viewing.</p>
      <details className="import-help">
        <summary>How to export from CaritaHub</summary>
        <ul>
          <li><strong>Member Attendance</strong> (Reports → AAC Activities → Member Attendance):
            filter to Attended and your date range, then tick Activity Name, Gender, Name/Member ID,
            Name/Date of Birth, Session Detail/Date, Session Detail/AAC Centres and Status.</li>
          <li><strong>Volunteer Attendance</strong> (Reports → Volunteer Attendance):
            filter to Attended and your date range, then tick AAC Centres, Hours, Date and Status.</li>
          <li><strong>Volunteers</strong> (Volunteers list): tick ID, Age, Gender, My AAC Centres
            and Volunteer Status.</li>
        </ul>
        <p>Do not tick Name, NRIC, phone or email — ESGHub does not need them.
          For annual unique-people figures, export from 1 April {year}.</p>
      </details>
      <div className="import-controls">
        <label>Upload CaritaHub export (.xlsx or .csv)
          <input type="file" accept=".xlsx,.csv" disabled={busy}
            onClick={event => { event.currentTarget.value = ''; }}
            onChange={event => { void readCarita(event.currentTarget.files?.[0]); }}/>
        </label>
      </div>
      {stage && <p role="status" className="import-stage">{stage}</p>}
      {error && <p className="notice" role="alert">{error}</p>}
      {saveReport.length > 0 && <div className="notice" role="alert">
        {saveReport.map(line => <p key={line}>{line}</p>)}
        <p>Fix the problem, then save the remaining centres. Centres already saved are not saved again.</p>
      </div>}

      {normalised && !type && <div className="notice" role="alert">
        <p>This file is not a CaritaHub export ESGHub recognises. Its columns are:
          {' '}{normalised.inspection.headers.filter(Boolean).join(', ') || '(none)'}.</p>
        <p>Upload a Member Attendance, Volunteer Attendance or Volunteers list export,
          with the columns listed under “How to export from CaritaHub” above.</p>
      </div>}

      {normalised && type && spec && <>
        <p role="status">
          {fileName} · {spec.label} · {count(normalised.rowsRead)} rows read
          {result && <> · {count(result.warnings.rowsAccepted)} counted</>}
          {result && result.detectedCentres.length > 0 &&
            <> · {result.detectedCentres.map(centre => centreLabels[centre]).join(' + ')}</>}
          {detectedRange && <> · {formatRange(detectedRange)}</>}
        </p>
        <ul className="import-checklist" aria-label="Columns in this file">
          {normalised.inspection.fields.map(({spec: field, found}) =>
            <li key={field.key} className={found ? 'found' : 'missing'}>
              <span aria-hidden="true">{found ? '✓' : '✗'}</span>
              <span><strong>{field.label}</strong>
                {found
                  ? <> — column “{found}”</>
                  : <> — tick <strong>{field.caritaHubField}</strong> in CaritaHub. {field.fills}</>}
              </span>
            </li>)}
        </ul>
        {missingEssential.length > 0 && <p className="notice" role="alert">
          This export is missing {missingEssential.map(field => field.label).join(', ')}, so nothing
          can be filled from it. Tick {missingEssential.map(field => field.caritaHubField).join(', ')}
          {' '}when exporting from CaritaHub, then upload the new file.
        </p>}
        {fyMismatch && <p className="notice" role="alert">
          These sessions belong to FY{dominantFy} (1 Apr {dominantFy}–31 Mar {(dominantFy ?? 0) + 1}),
          but you are viewing FY{year}. Switch the Financial year selector to FY{dominantFy},
          then upload the file again.
        </p>}
        {nothingAccepted && !snapshotBlocked && <p className="notice" role="alert">
          Nothing in this file can be recorded for FY{year}. Check the warnings below.
        </p>}

        {result && !missingEssential.length && <>
          {(type === 'memberAttendance' || type === 'volunteerAttendance') && detectedRange &&
            <div className="import-confirmations">
              {type === 'memberAttendance' && <label>
                <input type="checkbox" disabled={busy} checked={confirmations.annualCoverage}
                  onChange={event => changeConfirmation({annualCoverage: event.target.checked})}/>
                <span>This export covers 1 Apr {year} to {formatDate(detectedRange.last)} —
                  include the annual unique-people figures.
                  {periodForDate(detectedRange.first) > 1 &&
                    <> The earliest session in this file is {formatDate(detectedRange.first)} —
                    only tick this if the export really started on 1 Apr {year}, otherwise
                    the people count will be too low.</>}
                </span>
              </label>}
              <label>
                <input type="checkbox" disabled={busy} checked={confirmations.zeroMonths}
                  onChange={event => changeConfirmation({zeroMonths: event.target.checked})}/>
                <span>Months in {formatRange(detectedRange)} with no rows for a centre really
                  had no activity — record 0 for them.</span>
              </label>
            </div>}
          {type === 'volunteers' && (year < currentFinancialYear || !normalised.hasStatusColumn) &&
            <div className="import-confirmations">
              {!normalised.hasStatusColumn && <label>
                <input type="checkbox" disabled={busy} checked={confirmations.assumeActive}
                  onChange={event => changeConfirmation({assumeActive: event.target.checked})}/>
                <span>I filtered the Volunteers list to Active before exporting.</span>
              </label>}
              {year < currentFinancialYear && <label>
                <input type="checkbox" disabled={busy} checked={confirmations.pastSnapshot}
                  onChange={event => changeConfirmation({pastSnapshot: event.target.checked})}/>
                <span>I understand this writes today’s volunteer list into FY{year}.
                  It cannot show who was active last March.</span>
              </label>}
            </div>}

          {warnings.length > 0 && <div className="import-warnings">
            <p><strong>Please check</strong></p>
            <ul>{warnings.map(line => <li key={line}>{line}</li>)}</ul>
          </div>}

          {previewRows.length > 0 && <>
            <p role="status">{count(previewRows.filter(row => !row.unchanged).length)} figures to
              add or replace · {count(previewRows.filter(row => row.unchanged).length)} unchanged</p>
            <div className="table-wrap import-preview" tabIndex={0} aria-label="Import preview">
              <table>
                <thead><tr>
                  <th>Field and period</th><th>Saved</th><th>New</th><th>Change</th><th>Action</th>
                </tr></thead>
                <tbody>
                  {centreScopes.filter(centre => previewRows.some(row => row.scope === centre))
                    .map(centre => {
                      const centreRows = previewRows.filter(row => row.scope === centre);
                      const sections = [...new Set(centreRows.map(row => row.metric.section))];
                      return [
                        <tr key={centre} className="import-group-row">
                          <th colSpan={5}>{centreLabels[centre]}
                            {savedCentres.has(centre) ? ' — saved' : ''}</th>
                        </tr>,
                        ...sections.flatMap(section => [
                          <tr key={centre + section} className="import-section-row">
                            <th colSpan={5}>{section}</th>
                          </tr>,
                          ...centreRows.filter(row => row.metric.section === section)
                            .map(({entry, metric, previous, unchanged}) => {
                              const id = caritaPreviewKey({scope: centre, entry});
                              const periodLabel = type === 'volunteers' ? 'Snapshot'
                                : entry.period ? months[entry.period - 1] : 'Annual';
                              return <tr key={id}>
                                <th scope="row">{displayLabel(metric.label, metric.id)}
                                  <small>{periodLabel} · {displayUnit(metric.unit, metric.id)}</small></th>
                                <td>{display(metric, previous?.value ?? null)}
                                  {previous && <><small>{previous.source}</small>
                                    <small>{previous.remarks}</small></>}</td>
                                <td>{display(metric, entry.value)}
                                  <small>{entry.source}</small><small>{entry.remarks}</small></td>
                                <td className="nowrap">{formatDelta(metric, previous, entry.value)}</td>
                                <td>{unchanged ? 'Unchanged' : savedCentres.has(centre) ? 'Saved' :
                                  !previous ? 'Add' :
                                  <label className="import-replace">
                                    <input type="checkbox" disabled={busy}
                                      checked={caritaSelected.has(id)}
                                      onChange={event => {
                                        const next = new Set(caritaSelected);
                                        if (event.target.checked) next.add(id);
                                        else next.delete(id);
                                        setCaritaSelected(next);
                                      }}/>Replace saved entry</label>}</td>
                              </tr>;
                            }),
                        ]),
                      ];
                    })}
                </tbody>
              </table>
            </div>
          </>}

          {memberResult && centreScopes.some(centre =>
            memberResult.highlightsByCentre[centre].length > 0) && <div className="import-highlights">
            <p><strong>Programme highlights</strong> — top activities by attendance entries in this export.
              Descriptions and outcomes are kept as entered and still need HQ wording.</p>
            {centreScopes.filter(centre => memberResult.highlightsByCentre[centre].length > 0)
              .map(centre => <div key={centre}>
                <p>{centreLabels[centre]}
                  {memberResult.highlightTieAtCutoff[centre] &&
                    ' — fifth place is tied; check the choice before updating.'}</p>
                <ol>
                  {memberResult.highlightsByCentre[centre].map(candidate =>
                    <li key={candidate.activityName}>{candidate.activityName} —{' '}
                      {count(candidate.attendanceEntries)} attendance entries,{' '}
                      {count(candidate.uniquePeople)} unique participants,{' '}
                      {count(candidate.sessions)} {plural(candidate.sessions, 'session', 'sessions')}</li>)}
                </ol>
              </div>)}
            <label className="import-replace">
              <input type="checkbox" disabled={busy} checked={includeHighlights}
                onChange={event => setIncludeHighlights(event.target.checked)}/>
              Also update programme highlights from this export
            </label>
          </div>}
        </>}
      </>}
    </> : <>
      <p className="muted">Add verified aggregate figures for {centreLabels[scope]}.
        Blank values are skipped. Enter 0 for a confirmed zero.</p>
      <div className="import-controls">
        <button onClick={() => downloadCsv(
          importTemplate(templateMetrics, year, period, scope),
          'ESGHub-Import-FY' + year + '.csv')}>Download CSV template</button>
        <label>Upload CSV UTF-8<input type="file" accept=".csv,text/csv" disabled={busy}
          onClick={event => { event.currentTarget.value = ''; }}
          onChange={event => { void readTemplate(event.currentTarget.files?.[0]); }}/></label>
      </div>
      {error && <p className="notice" role="alert">{error}</p>}
      {preview && <>
        <p role="status">{preview.rows.length} valid · {preview.blank} blank ·{' '}
          {preview.errors.length} invalid · {templateEntries.length} selected to save</p>
        {preview.errors.length > 0 && <div className="notice" role="alert">
          <p>Correct the file and upload it again before saving.</p>
          <ul>{preview.errors.slice(0, 20).map(problem => <li key={problem}>{problem}</li>)}</ul>
          {preview.errors.length > 20 && <p>Showing the first 20 errors.</p>}
        </div>}
        {preview.rows.length > 0 && <div className="table-wrap import-preview" tabIndex={0}
          aria-label="Import preview">
          <table><thead><tr>
            <th>Field and period</th><th>Saved</th><th>Incoming</th><th>Action</th>
          </tr></thead>
            <tbody>{preview.rows.map(({entry, metric, previous, unchanged}) => {
              const id = key(entry.metric_id, entry.period);
              return <tr key={id}>
                <th scope="row">{displayLabel(metric.label, metric.id)}
                  <small>{metric.section} · {entry.period ? months[entry.period - 1] : 'Annual'} ·{' '}
                    {displayUnit(metric.unit, metric.id)}</small></th>
                <td>{display(metric, previous?.value ?? null)}
                  <small>{previous?.source}</small><small>{previous?.remarks}</small></td>
                <td>{display(metric, entry.value)}
                  <small>{entry.source}</small><small>{entry.remarks}</small></td>
                <td>{unchanged ? 'Unchanged' : !previous ? 'Add' :
                  <label className="import-replace">
                    <input type="checkbox" disabled={busy} checked={selected.has(id)}
                      onChange={event => {
                        const next = new Set(selected);
                        if (event.target.checked) next.add(id);
                        else next.delete(id);
                        setSelected(next);
                      }}/>Replace saved entry</label>}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
      </>}
    </>}

    <div className="dialog-actions">
      <button disabled={busy} onClick={close}>Close</button>
      {mode === 'caritahub'
        ? <button className="primary" disabled={!canSaveCarita} onClick={() => { void submitCarita(); }}>
            {busy ? (stage || 'Please wait…')
              : savedCentres.size || highlightsSaved.size ? 'Save remaining' : 'Save import'}
          </button>
        : <button className="primary"
            disabled={busy || !templateEntries.length || !!preview?.errors.length}
            onClick={() => { void submitTemplate(); }}>
            {busy ? 'Please wait…' : 'Save import'}
          </button>}
    </div>
  </dialog>;
}
