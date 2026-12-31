import {useEffect, useMemo, useState, type FormEvent, type ReactElement} from 'react';
import type {ReportingClient} from './neon';
import {Brand} from './Brand';
import {ImportDialog, downloadCsv} from './ImportDialog';
import type {Entry} from './importCsv';
import {callWithPermissionRetry} from './importSave';
import type {HighlightUpdate} from './caritahubImport';
import catalog from './catalog.json';
import {centreLabelFor, centreLabels, centreScopes, combineMetricValues, isTotalView, metricValuesByCentre, rowsByCentre, scopesForView, viewLabel, type CentreId, type CentreView} from './centres';
import {displayLabel, displayUnit} from './displayLabel';
import {statusForCalculatedBlank, statusForMetric, statusForRecord, statusLabel} from './dataStatus';
import {SettingsPanel} from './Settings';
import {DEFAULT_SHOW_COVERAGE} from './preferences';
import {allMonths, createReport, csv, display, chartSummary, financialYearProgress, genderGap, hasChartData, periodCalendarLabel, isCurrentFinancialYear, key, months, snapshotLabel, yearProgressNote, type Metric, type MetricValue, type Narrative, type Provenance, type RecordDefinition, type Result} from './report';

const metrics: Metric[] = catalog.metrics;
const definitions: RecordDefinition[] = catalog.records;
const bySection = new Map(catalog.sections.map(section => [section, metrics.filter(metric => metric.section === section)]));
// Overview cards are grouped so HQ reads three chunks, not six competing
// numbers: Reach, Participation, Volunteering (3 groups x 2 cards).
const overviewGroups: {label: string; ids: string[]}[] = [
  {label: 'Reach', ids: ['programmes', 'outreach']},
  {label: 'Participation', ids: ['beneficiary_attendance', 'beneficiary_people']},
  {label: 'Volunteering', ids: ['active_volunteers', 'volunteer_hours']},
];
const overviewLabels: Record<string, string> = {
  outreach: 'Unique people reached (outreach)',
  beneficiary_attendance: 'Total attendance entries (every visit counted)',
  beneficiary_people: 'Unique people (once in the year)',
};
// One line per section, so staff can tell the sections apart at a glance.
// Volunteers has its own subtitle below: the snapshot is interim for the
// year in progress, March for a completed year.
const sectionSubtitles: Record<string, string> = {
  'Community Care': 'Programme and beneficiary figures. Attendance counts every visit; people are counted once for the whole year.',
  'Knowledge Sharing & Advocacy': 'Programmes, people reached and the channels used.',
  'Collaborative Programmes': 'Programmes delivered jointly with partners.',
  'Stakeholder Engagement': 'Annual lists of the groups Tzu Chi engages with, and how.',
  Partnerships: 'Partner organisations, new partners and partners at risk.',
};
function volunteerSubtitle(year: number, now: Date): string {
  return 'Volunteers, hours and training. The active-volunteer figure is ' + (isCurrentFinancialYear(year, now) ? 'an interim snapshot.' : 'a March snapshot.');
}
// The gender-gap note: names how many people and entries have no recorded
// gender, so HQ sees one total instead of two. Null when there is no gap.
function genderGapNote(peopleGap: number | null, attendanceGap: number | null): string | null {
  const parts: string[] = [];
  if (peopleGap !== null) parts.push(peopleGap === 1 ? '1 person has' : peopleGap.toLocaleString('en-SG') + ' people have');
  if (attendanceGap !== null) parts.push(attendanceGap === 1 ? '1 attendance entry has' : attendanceGap.toLocaleString('en-SG') + ' attendance entries have');
  if (!parts.length) return null;
  return parts.join(' and ') + ' no recorded gender, so the gender splits add up to less than the headline total' + (parts.length > 1 ? 's' : '') + '.';
}
// One small line icon per nav item (stroke, currentColor) — no emoji,
// no external assets.
const sectionIcons: Record<string, ReactElement> = {
  Overview: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></>,
  'Community Care': <path d="M12 20.5C7 16.5 3.5 13.3 3.5 9.6 3.5 7 5.5 5 8 5c1.6 0 3.1.8 4 2.1C12.9 5.8 14.4 5 16 5c2.5 0 4.5 2 4.5 4.6 0 3.7-3.5 6.9-8.5 10.9Z"/>,
  Volunteers: <><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.6"/><path d="M15.6 14.7c2.8-.3 4.7 1.4 5.2 3.9"/></>,
  'Knowledge Sharing & Advocacy': <><path d="M4 10v4h2.5L11 17.5v-11L6.5 10H4Z"/><path d="M14.5 9.5a4 4 0 0 1 0 5"/><path d="M17.2 7a7.5 7.5 0 0 1 0 10"/></>,
  'Collaborative Programmes': <><path d="M10 14a4.5 4.5 0 0 0 6.4.4l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.5 1.5"/><path d="M14 10a4.5 4.5 0 0 0-6.4-.4l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.5-1.5"/></>,
  'Stakeholder Engagement': <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H9.5L4 19.5V6.5Z"/>,
  Partnerships: <><circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6"/></>,
};
type Year = {year: number; catalog_version: number};
type Report = {year: number; centre: CentreView; values: MetricValue[]; narratives: Narrative[]};
type Edit = {metric: Metric; period: number} | {definition: RecordDefinition; slot: number};

// A centre view reads its own scope. The Total view reads both centre
// scopes and combines the metric values in code (combineMetricValues);
// narrative records stay per-centre and are shown labelled instead.
async function loadScopeRows<T>(client: ReportingClient, year: number, table: string, columns: string, id: string, period: string, scope: string) {
  const result: T[] = [];
  const size = 500;
  for (let offset = 0;; offset += size) {
    const {data, error} = await client.from(table).select(columns).eq('year', year)
      .eq('scope', scope).order(id).order(period).range(offset, offset + size - 1);
    if (error) throw error;
    result.push(...((data ?? []) as T[]));
    if ((data?.length ?? 0) < size) return result;
  }
}

async function loadReport(client: ReportingClient, year: number, view: CentreView): Promise<Report> {
  const scopes = scopesForView(view);
  const [valueSets, narrativeSets] = await Promise.all([
    Promise.all(scopes.map(scope => loadScopeRows<MetricValue>(client, year, 'metric_values','metric_id,period,value,source,remarks,updated_at,scope','metric_id','period',scope))),
    Promise.all(scopes.map(scope => loadScopeRows<Narrative>(client, year, 'narrative_records','record_type,slot,fields,source,remarks,updated_at,scope','record_type','slot',scope))),
  ]);
  const values = isTotalView(view) ? combineMetricValues(valueSets.flat()) : valueSets.flat();
  return {year, centre: view, values, narratives: narrativeSets.flat()};
}

// Surface the real backend error (code + message) in save failures, so HQ
// staff — and anyone diagnosing a failed save — can see why it failed
// instead of a generic message. Returns '' when no details are present.
function errorDetail(error: {code?: unknown; message?: unknown} | null | undefined) {
  const code = typeof error?.code === 'string' ? error.code : '';
  const message = typeof error?.message === 'string' ? error.message : '';
  const detail = [code, message].filter(Boolean).join(': ');
  return detail ? ` (${detail})` : '';
}

export function Dashboard({client, isAdmin, canEdit, notify, signOut}: {client: ReportingClient; isAdmin: boolean; canEdit: boolean; notify: (message: string) => void; signOut: () => void}) {
  const [page, setPage] = useState('Overview');
  const [year, setYear] = useState(2026);
  const [centre, setCentre] = useState<CentreView>('bukit_batok');
  const [period, setPeriod] = useState(0);
  const [years, setYears] = useState<Year[]>();
  const [data, setData] = useState<Report>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState(false);
  const [edit, setEdit] = useState<Edit>();
  const [importOpen, setImportOpen] = useState(false);
  const [importLoading, setImportLoading] = useState(false);
  // Saved values for both centres, loaded when the import dialog opens:
  // a CaritaHub file may contain both centres, so the preview needs each
  // centre's saved figures, not just the centre being viewed.
  const [importData, setImportData] = useState<{
    savedByCentre: Record<CentreId, Map<string, MetricValue>>;
    highlightsByCentre: Record<CentreId, Narrative[]>;
  }>();
  const [navCollapsed, setNavCollapsed] = useState(false);
  // Coverage counts (Partial 9/12, 97/223, …) are hidden by default and
  // shown only when an admin turns them on in Settings. Like the centre
  // selection, this is session state: it resets to off on every load.
  const [showCoverage, setShowCoverage] = useState(DEFAULT_SHOW_COVERAGE);
  const [notice, setNotice] = useState('');
  const [metricSearch, setMetricSearch] = useState('');
  const report = useMemo(() => createReport(metrics, data?.values ?? []), [data]);
  const narrativeIndex = useMemo(() => new Map(data?.narratives.map(row => [key(row.record_type, row.slot),row])), [data]);
  const periodLabel = period ? months[period-1] : 'Full year';
  const contextPeriod = periodCalendarLabel(year, period);
  const now = new Date();
  const progress = financialYearProgress(now);
  const total = isTotalView(centre);
  const currentYear = isCurrentFinancialYear(year, now);
  // People and entries with no recorded gender, for the Community Care
  // note: the headline total minus the male and female splits.
  const peopleGenderGap = genderGap(report.result('beneficiary_people', period).value, report.result('beneficiary_people_male', period).value, report.result('beneficiary_people_female', period).value);
  const attendanceGenderGap = genderGap(report.result('beneficiary_attendance', period).value, report.result('beneficiary_attendance_male', period).value, report.result('beneficiary_attendance_female', period).value);
  const gapNote = genderGapNote(peopleGenderGap, attendanceGenderGap);
  const canLoad = years?.some(y => y.year === year && y.catalog_version === catalog.version);

  useEffect(() => {
    let active = true;
    client.from('reporting_years').select('year,catalog_version').order('year').then(({data, error}) => {
      if (!active) return;
      if (error) setError(true);
      else setYears(data ?? []);
    }, () => {if (active) setError(true);});
    return () => {active = false;};
  }, [client, attempt]);

  useEffect(() => {
    if (!canLoad) return;
    let active = true;
    void loadReport(client, year, centre).then(result => {if (active) setData(result);})
      .catch(() => {if (active) setError(true);});
    return () => {active = false;};
  }, [client, year, centre, canLoad, attempt]);

  const visible = bySection.get(page) ?? [];
  const filtered = visible.filter(m => (displayLabel(m.label, m.id) + ' ' + m.label + ' ' + m.group + ' ' + m.unit).toLowerCase().includes(metricSearch.trim().toLowerCase()));
  function navigate(next: string) {
    setPage(next);
    setMetricSearch('');
    setNotice('');
  }
  // Same recorded-vs-expected count the Overview shows, for one section.
  function sectionCoverage(section: string) {
    const stats = (bySection.get(section) ?? []).filter(m => !m.depends && m.type !== 'flag').map(m => report.result(m.id, period));
    return {known: stats.reduce((n, s) => n + s.known, 0), expected: stats.reduce((n, s) => n + s.expected, 0)};
  }
  function exportReport() {
    const rows: (string | number | null)[][] = [[
      'FY','Scope','Section','Field ID','Field','Period','Record slot','Value','Unit','Status','Available inputs','Expected inputs','Workbook cell','Source','Remarks',
    ]];
    for (const m of page === 'Overview' ? metrics : visible) {
      const result = report.result(m.id, period);
      const exactPeriod = m.rule === 'annual' ? 0 : period || (m.rule === 'year_end' ? 12 : 0);
      const detail = report.values.get(key(m.id, exactPeriod));
      const annualMetric = m.rule === 'annual';
      rows.push([year,centre,m.section,m.id,m.label,annualMetric ? 'Annual' : periodLabel,null,
        m.type === 'flag' && result.value !== null ? display(m,result.value) : result.value,
        m.unit,status(result),result.known,result.expected,reference(m,period),detail?.source ?? '',detail?.remarks ?? '']);
      if (!period && !annualMetric && !m.depends && m.rule !== 'year_end') {
        for (const month of allMonths) {
          const input = report.values.get(key(m.id,month));
          rows.push([year,centre,m.section,m.id,m.label,months[month-1],null,input?.value ?? null,m.unit,
            input?.value == null ? 'Blank' : 'Reported',input?.value == null ? 0 : 1,1,reference(m,month),input?.source ?? '',input?.remarks ?? '']);
        }
      }
    }
    for (const definition of definitions.filter(d => page === 'Overview' || d.section === page)) {
      const records = data?.narratives.filter(row => row.record_type === definition.id) ?? [];
      const slots = records.length ? records : [{slot: 1, fields: [], source: '', remarks: '', scope: centre}];
      for (const record of slots) definition.fields.forEach((field,i) => {
        const value = record.fields[i] ?? null;
        rows.push([year,record.scope ?? centre,definition.section,definition.id,definition.label + ' · ' + field,
          'Annual',record.slot,value,'',value === null ? 'Blank' : 'Reported',null,null,definition.cells[record.slot-1][i],record.source,record.remarks]);
      });
    }
    downloadCsv(csv(rows),'ESGHub-FY' + year + '-' + centre + '-' + periodLabel.replaceAll(' ','-') + '.csv');
  }

  async function openImport() {
    if (total || importLoading) return;
    setImportLoading(true);
    try {
      // Fetch the centres one at a time and group rows by each row's own
      // scope. First real use (31 Dec 2026) showed the non-open centre's
      // saved values missing from the preview when both centres were
      // fetched in parallel and mapped by array position; sequential
      // fetches plus scope grouping remove both failure modes, so the
      // preview always compares against both centres' saved figures.
      const valueRows: MetricValue[] = [];
      const narrativeRows: Narrative[] = [];
      for (const scope of centreScopes) {
        valueRows.push(...await loadScopeRows<MetricValue>(client, year, 'metric_values','metric_id,period,value,source,remarks,updated_at,scope','metric_id','period',scope));
        narrativeRows.push(...await loadScopeRows<Narrative>(client, year, 'narrative_records','record_type,slot,fields,source,remarks,updated_at,scope','record_type','slot',scope));
      }
      const narrativesByCentre = rowsByCentre(narrativeRows);
      setImportData({
        savedByCentre: metricValuesByCentre(valueRows),
        highlightsByCentre: {
          bukit_batok: narrativesByCentre.bukit_batok.filter(row => row.record_type === 'list_0'),
          nanyang: narrativesByCentre.nanyang.filter(row => row.record_type === 'list_0'),
        },
      });
      setImportOpen(true);
    } catch {
      setNotice('The import window could not be opened. Check your connection and try again.');
    } finally {
      setImportLoading(false);
    }
  }

  // One import RPC per centre. The parameter is named `scope` in the
  // live database — do not rename it. A first-save 42501 is retried once
  // automatically (see importSave.ts).
  async function rpcImport(scope: CentreId, entries: Entry[]): Promise<number> {
    const {data, error} = await callWithPermissionRetry(async () =>
      client.rpc('import_metric_values', {report_year: year, version: catalog.version, scope, entries}));
    if (error?.code === '40001' || error?.code === '23505') throw new Error('A saved entry changed during review. Close this window, reload the report and preview the file again.');
    if (error) throw new Error(`Import could not be saved${errorDetail(error)}. Confirm your editor access and that the CSV import migration is installed.`);
    return typeof data === 'number' ? data : entries.length;
  }

  async function saveTemplate(entries: Entry[]) {
    // Template imports write to the centre being viewed; the Total view
    // adds both centres together and cannot take an import. The dialog
    // cannot open in the Total view, so this is a backstop.
    if (total) throw new Error('Choose a centre to import data — the Total view adds both centres together.');
    const savedCount = await rpcImport(centre as CentreId, entries);
    finishImport(savedCount + (savedCount === 1 ? ' entry imported.' : ' entries imported.'));
  }

  async function saveHighlights(scope: CentreId, updates: HighlightUpdate[]) {
    for (const update of updates) {
      const identity = {year, scope, catalog_version: catalog.version, record_type: 'list_0', slot: update.slot};
      const body = {fields: update.fields, source: update.source, remarks: update.remarks};
      const response = update.previous
        ? await client.from('narrative_records').update(body).match(identity)
          .eq('updated_at', update.previous.updated_at).select('updated_at').maybeSingle()
        : await client.from('narrative_records').insert({...identity, ...body})
          .select('updated_at').single();
      if (response.error?.code === '23505' || (!response.error && !response.data)) {
        throw new Error(`Programme highlight ${update.slot} changed during review. Reload the report and preview the file again.`);
      }
      if (response.error) {
        throw new Error(`Programme highlight ${update.slot} could not be saved${errorDetail(response.error)}.`);
      }
    }
  }

  function finishImport(message: string) {
    setImportOpen(false);
    setImportData(undefined);
    setData(undefined);
    setNotice(message);
    setAttempt(n => n + 1);
  }

  async function save(target: Edit, body: Record<string, unknown>, previous?: Provenance) {
    // Editing is only offered in centre views. A Total figure is the two
    // centres added together, so it has no single row to update — it must
    // be edited in its centre. The editor cannot open in the Total view,
    // so this is a backstop, not a path staff can reach.
    if (total) throw new Error('Choose a centre to edit an entry — Total figures are the two centres added together.');
    const metric = 'metric' in target;
    const table = metric ? 'metric_values' : 'narrative_records';
    const identifiers = metric ? {metric_id: target.metric.id, period: target.period}
      : {record_type: target.definition.id, slot: target.slot};
    const identity = {year,scope:centre,catalog_version:catalog.version,...identifiers};
    let response;
    if (previous) {
      response = await client.from(table).update(body).match(identity)
        .eq('updated_at',previous.updated_at).select('updated_at').maybeSingle();
    } else {
      response = await client.from(table).insert({...identity,...body}).select('updated_at').single();
    }
    if (response.error?.code === '23505' || (!response.error && !response.data)) {
      throw new Error('Another editor changed this entry. Close the form, reload the report and review the latest entry.');
    }
    if (response.error) throw new Error(`The entry could not be saved${errorDetail(response.error)}. Check your access and the field values.`);
    setEdit(undefined);
    setData(undefined);
    setNotice('Entry saved.');
    setAttempt(n => n+1);
  }

  // The centre is part of the guard so switching centre never shows the
  // previous centre's figures while the new view loads.
  const ready = data?.year === year && data?.centre === centre && !error;
  return <>
    <header className="site-header"><Brand/><div className="header-actions"><span className="role">HQ {isAdmin ? 'admin' : canEdit ? 'editor' : 'viewer'}</span><button onClick={signOut}>Sign out</button></div></header>
    <div className={'layout' + (navCollapsed ? ' layout--nav-collapsed' : '')}>
      <nav aria-label="Reporting sections" className={navCollapsed ? 'nav--collapsed' : undefined}>
        <div className="nav-head">
          <span className="nav-title">Sections</span>
          <button type="button" className="nav-toggle" aria-expanded={!navCollapsed}
            aria-label={navCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={navCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setNavCollapsed(value => !value)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {navCollapsed ? <path d="m10 6 6 6-6 6"/> : <path d="m14 6-6 6 6 6"/>}
            </svg>
          </button>
        </div>
        {['Overview', ...catalog.sections].map(section => {
          // Overview gets no count; sections with no numeric inputs
          // (Stakeholder Engagement, Partnerships) have expected 0.
          // The counts render only when an admin has turned them on in
          // Settings — they are hidden by default.
          const {known, expected} = section === 'Overview' ? {known: 0, expected: 0} : sectionCoverage(section);
          const showCoverageCount = showCoverage && ready && section !== 'Overview' && expected > 0;
          return <button key={section} className={page === section ? 'selected' : ''} aria-current={page === section ? 'page' : undefined}
            title={section} aria-label={showCoverageCount ? `${section}, ${known} of ${expected} inputs recorded` : section}
            onClick={() => navigate(section)}>
            <span className="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{sectionIcons[section]}</svg></span>
            <span className="nav-label">{section}</span>
            {showCoverageCount && <span className="nav-count" aria-hidden="true">{known} / {expected}</span>}
          </button>;
        })}
        {isAdmin && <button className={page === 'Settings' ? 'selected' : ''} aria-current={page === 'Settings' ? 'page' : undefined}
          title="Settings" aria-label="Settings" onClick={() => navigate('Settings')}>
          <span className="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg></span>
          <span className="nav-label">Settings</span>
        </button>}
      </nav>
      <main id="report" aria-busy={page !== 'Settings' && !ready}>
        {page !== 'Settings' && <div className="print-header" aria-hidden="true">
          <strong>ESGHub — FY{year} (Apr {year}–Mar {year + 1}) · {viewLabel(centre)} · {contextPeriod}</strong>
          <span>{currentYear ? 'Interim figures · volunteer snapshot interim until March' : 'March volunteer snapshot'} · Printed {now.toLocaleDateString('en-SG', {day: 'numeric', month: 'long', year: 'numeric'})}</span>
        </div>}
        {page === 'Settings' && isAdmin ? <>
          <section className="report-intro">
            <div><p className="eyebrow">Administration</p>
              <h1>Settings</h1>
              <p className="muted">Manage who can sign in to ESGHub and what they can do. New accounts wait here until an administrator approves them.</p></div>
          </section>
          <SettingsPanel client={client} notify={notify} showCoverage={showCoverage} onShowCoverage={setShowCoverage}/>
        </> : <>
        <section className="report-intro">
          <div><p className="eyebrow">FY{year} · {viewLabel(centre)}</p>
            <h1>{page === 'Overview' ? 'Reporting overview' : page}</h1>
            <p className="muted">{page === 'Overview' ? 'Review available ESG figures and identify gaps in the FY report.' : page === 'Volunteers' ? volunteerSubtitle(year, now) : sectionSubtitles[page] ?? 'Review workbook fields and their supporting sources.'}</p></div>
          <div className="report-actions">
            {canEdit && <button className="primary" disabled={!ready || total || importLoading} title={total ? 'Choose a centre to import data' : undefined} onClick={() => {void openImport();}}>{importLoading ? 'Loading…' : 'Import data'}</button>}
            <button disabled={!ready} onClick={exportReport}>Export CSV</button>
          </div>
        </section>
        <div className="context-bar">
          <div className="context-summary" aria-label="Current report context">
            <strong>FY{year}</strong><span>Apr {year}–Mar {year + 1}</span>
            <span aria-hidden="true">·</span><span>{contextPeriod}</span>
            <span aria-hidden="true">·</span><span>{viewLabel(centre)}</span>
            {currentYear && <span className="badge badge--partial">Interim</span>}
          </div>
          <div className="context-controls">
            <label>Financial year<select value={year} onChange={event => {setYear(+event.target.value);setError(false);setNotice('');}}>
              {(years?.length ? years : [{year:2026}]).map(y => <option key={y.year} value={y.year}>FY{y.year} (Apr {y.year}–Mar {y.year + 1})</option>)}
            </select></label>
            <label>Period<select value={period} onChange={event => setPeriod(+event.target.value)}>
              <option value={0}>Full year</option>{months.map((month,i) => <option key={month} value={i+1}>{periodCalendarLabel(year, i + 1)}</option>)}
            </select></label>
            <div className="centre-switch" role="group" aria-label="Centre">
              {centreScopes.map(id => <button key={id} type="button" aria-pressed={centre === id}
                className={centre === id ? 'selected' : ''} onClick={() => {setCentre(id);setError(false);setNotice('');}}>{centreLabels[id]}</button>)}
              <button type="button" aria-pressed={total} className={total ? 'selected' : ''}
                onClick={() => {setCentre('total');setError(false);setNotice('');}}>Total</button>
            </div>
            <button className="ghost" onClick={() => {setData(undefined);setError(false);setAttempt(n => n+1);}}>Reload report</button>
          </div>
          {total && <p className="context-warning">Total adds Bukit Batok and Nanyang together. Enter or import figures in a centre view — Total figures cannot be edited here. People and volunteers linked to both centres count once in each centre and twice in the Total.</p>}
        </div>
        {notice && <p className="notice notice--success" role="status">{notice}</p>}
        <section className="status-panel" aria-label="How to read this report">
          {currentYear && <p>{yearProgressNote(progress)}</p>}
          {page === 'Community Care' && gapNote && <p>{gapNote}</p>}
          {canEdit && !total && visible.some(m => m.rule !== 'annual' && !m.depends) && !period && page !== 'Overview' &&
            <p>To enter monthly figures, choose a month in the Period selector above — the Enter button then appears on each monthly row. Annual fields can be edited here.</p>}
          <details className="how-to-read">
            <summary>How to read these figures</summary>
            {page === 'Volunteers'
              ? <p>Include only non-Tzu Chi volunteers or volunteers outside VMS. The active-volunteer figure is {currentYear ? 'an interim snapshot' : 'a March snapshot'}. Gender and age counts are the snapshot profile, not a sum of months.</p>
              : <p>Attendance entries count every visit — one person at 10 sessions counts 10 times. Unique people and outreach count each person once for the whole year — someone attending in January and again in March counts once. The figures answer different questions; do not add them together.</p>}
            <p>Blank figures say why they are blank: <strong>No source</strong> means the figure cannot be filled from any record; <strong>Needs HQ input</strong> means HQ or the teams must supply it.</p>
          </details>
        </section>
        {error ? <p className="notice" role="alert">The report could not be loaded. Check your connection or try reloading.</p>
          : years && !canLoad ? <p className="notice">This financial year has no accessible reporting catalog.</p>
          : !ready ? <div className="skeleton-wrap" role="status" aria-label="Loading your report">
              <p className="skeleton-text">Loading your report…</p>
              <div className="kpi-groups" aria-hidden="true">{overviewGroups.map(group =>
                <div className="kpi-group" key={group.label}><h2 className="kpi-group-label">{group.label}</h2>
                  {group.ids.map(id => <div className="card kpi skeleton-card" key={id}><span className="skeleton-line skeleton-line--short"/><span className="skeleton-line skeleton-line--value"/></div>)}
                </div>)}</div>
              <div className="card skeleton-table" aria-hidden="true">{[0,1,2,3].map(row => <span className="skeleton-line" key={row}/>)}</div>
            </div>
          : page === 'Overview' ? <>
            <div className="kpi-groups">{overviewGroups.map(group =>
              <section className="kpi-group" key={group.label} aria-label={group.label}>
                <h2 className="kpi-group-label">{group.label}</h2>
                {group.ids.map(id => {
                  const metric = metrics.find(m => m.id === id)!;
                  const stat = report.result(id,period);
                  return <article className="card kpi" key={id}><h3>{overviewLabels[id] ?? metric.label}</h3>
                    <strong>{display(metric,stat.value)}</strong>
                    {id === 'beneficiary_people' && <small className="kpi-caption">Same distinct-people count as outreach</small>}
                    <small>{showCoverage && coverage(stat)}{!period && metric.rule === 'year_end' ? snapshotLabel(currentYear) : ''}</small></article>;
                })}
              </section>)}</div>
            <div className="overview-grid">
              <Chart values={allMonths.map(month => report.result('programmes',month).value)} selected={period} context={'FY' + year + ' · ' + viewLabel(centre) + ' · ' + contextPeriod}/>
              {showCoverage && <section className="card"><h2>Numeric reporting coverage</h2><p className="muted">Available inputs for {periodLabel.toLowerCase()}. Confirmed zero counts as available.</p>
                <p className="muted coverage-hint">Coverage counts recorded inputs out of the inputs expected for this view — 12 for a monthly figure, 1 for an annual figure. Start with Community Care: import verified monthly figures, or choose a month above to enter them one at a time.</p>
                <p className="muted coverage-hint">Blank figures are marked in each section: No source means the figure cannot be filled from any record; Needs HQ input means HQ or the teams must supply it.</p>
                {catalog.sections.map(section => {
                  const {known, expected} = sectionCoverage(section);
                  return <div className="coverage" key={section}>
                    <div><button className="link" onClick={() => navigate(section)}>{section}</button><small>{expected ? known + ' / ' + expected : 'Annual records'}</small></div>
                    {expected > 0 && <progress aria-label={section + ' numeric coverage'} value={known} max={expected}/>}
                  </div>;
                })}
              </section>}
            </div>
          </> : <>
            {visible.length > 0 && <div className="find-figure">
              <label className="search">Find a figure<input type="search" placeholder="Search figures by name or group…" value={metricSearch} onChange={event => setMetricSearch(event.target.value)}/></label>
              {metricSearch.trim() && <><span className="muted" role="status">{filtered.length} {filtered.length === 1 ? 'figure' : 'figures'} found</span>
                <button type="button" className="ghost" onClick={() => setMetricSearch('')}>Clear search</button></>}
            </div>}
            {visible.length > 0 && <div className="group-jumps" aria-label="Jump to a group">
              {[...new Set(visible.map(m => m.group))].map(group =>
                <button key={group} type="button" className="jump-chip"
                  onClick={() => document.getElementById('group-' + groupSlug(group))?.scrollIntoView({behavior: 'smooth', block: 'start'})}>
                  {displayLabel(group)}</button>)}
            </div>}
            {visible.length > 0 && !filtered.length && <div className="empty-state" role="status"><p>No figures match your search.</p><p className="muted">Try a different word, or clear the search to see every figure in this section.</p></div>}
            {[...new Set(filtered.map(m => m.group))].map(group => <section className="card section-card group-section" id={'group-' + groupSlug(group)} key={group}>
              <h2>{displayLabel(group)}</h2><div className="table-wrap"><table><thead><tr>
                <th className="col-field">Workbook field</th><th className="number col-value">Value</th>{showCoverage && <th className="col-coverage" title="Recorded inputs out of the inputs expected for this view — 12 for a monthly figure, 1 for an annual figure">Coverage</th>}<th className="col-source">Source and remarks</th>{canEdit && !total && <th className="col-action">Action</th>}
              </tr></thead><tbody>{filtered.filter(m => m.group === group).map(m => {
                const stat = report.result(m.id,period);
                const p = m.rule === 'annual' ? 0 : period || (m.rule === 'year_end' ? 12 : 0);
                const input = report.values.get(key(m.id,p));
                const monthlySources = !period && m.rule === 'sum' && !m.depends
                  ? allMonths.flatMap(month => {
                    const row = report.values.get(key(m.id,month));
                    return row ? [{month,row}] : [];
                  }) : [];
                // A blank figure with a known status says why it is blank:
                // "No source" (it cannot be filled) or "Needs HQ input".
                // A filled figure never shows the tag, whatever the map says.
                // A blank calculated figure has no source of its own: its
                // inputs are blank, so it is tagged the same way.
                const dataStatus = stat.value === null ? statusForMetric(m.id) ?? (m.depends ? statusForCalculatedBlank() : undefined) : undefined;
                return <tr key={m.id} className={m.depends ? 'row-calculated' : undefined}><th scope="row" className="col-field">{displayLabel(m.label, m.id)}{m.depends && <span className="badge badge--calculated">Calculated</span>}<small>{displayUnit(m.unit, m.id)} · {reference(m,period)}{m.rule === 'annual' ? ' · Annual' : m.rule === 'year_end' && !period ? ' · ' + snapshotLabel(currentYear) : ''}</small></th>
                  <td className="number col-value">{display(m,stat.value)}{dataStatus && <span className={'badge status-pill ' + (dataStatus.status === 'unavailable' ? 'badge--blank' : 'badge--partial')}>{statusLabel(dataStatus.status)}</span>}</td>{showCoverage && <td className="coverage col-coverage">{coverage(stat)}</td>}
                  <td className="col-source">{m.depends ? (dataStatus?.reason ?? 'Calculated from workbook inputs') : monthlySources.length ? <details className="monthly-sources"><summary>Monthly sources ({monthlySources.length})</summary>
                    {monthlySources.map(({month,row}) => <p className="monthly-source" key={month}><strong>{periodCalendarLabel(year, month)}</strong><span>{row.source}{row.remarks ? ' — ' + row.remarks : ''}</span></p>)}</details>
                    : <>{input?.source || dataStatus?.reason || '—'}{input?.remarks && <small>{input.remarks}</small>}</>}</td>
                  {canEdit && !total && <td className="col-action">{!m.depends && (period > 0 || m.rule === 'annual')
                    ? <button aria-label={'Edit ' + displayLabel(m.label, m.id)} onClick={() => setEdit({metric:m,period:p})}>{input ? 'Edit' : 'Enter'}</button>
                    : !m.depends && !period && <span className="action-hint">Select a month above</span>}</td>}
                </tr>;
              })}</tbody></table></div>
            </section>)}
            <section className="card section-card"><h2>Annual records</h2>
              {definitions.filter(d => d.section === page).map(definition => {
                const records = data?.narratives.filter(r => r.record_type === definition.id && (r.fields.some(v => v !== null) || r.source || r.remarks)) ?? [];
                const emptySlot = Array.from({length:definition.limit},(_,i) => i+1).find(slot => !records.some(r => r.slot === slot));
                const recordStatus = statusForRecord(definition.id);
                // Programme highlights are entered but their descriptions
                // and outcomes (fields 4 and 5) are still blank.
                const highlightsIncomplete = definition.id === 'list_0' && records.some(row => row.fields[3] == null || row.fields[4] == null);
                return <details className="record" key={definition.id}>
                  <summary>{displayLabel(definition.label)}{records.length
                    ? <span className="badge badge--reported">{records.length + (records.length === 1 ? ' entry' : ' entries')}</span>
                    : <span className="badge badge--blank">Blank</span>}</summary>
                  <p className="muted">{definition.section} · {definition.range}</p>
                  {highlightsIncomplete && recordStatus && <p className="muted">{statusLabel(recordStatus.status)} — {recordStatus.reason}</p>}
                  {!records.length && <div className="empty-state"><p>No entries yet.</p>
                    <p className="muted">This record asks for: {definition.fields.map(field => field.replaceAll('\n', ' ')).join(' · ')}</p>
                    {recordStatus && <p className="muted">{statusLabel(recordStatus.status)} — {recordStatus.reason}</p>}</div>}
                  {records.map(row => definition.id === 'list_0'
                    ? <article className="record-entry highlight-card" key={(row.scope ?? centre) + ':' + row.slot}>
                        <div className="highlight-head">
                          <span className="highlight-rank" aria-label={'Rank ' + row.slot}>{row.slot}</span>
                          <h3>{row.fields[0] ?? '—'}</h3>
                          {total && <span className="badge badge--centre">{centreLabelFor(row.scope)}</span>}
                        </div>
                        <dl className="highlight-metrics">
                          {[1, 2, 5].map(i => <div key={definition.fields[i]}><dt>{definition.fields[i]}</dt><dd>{row.fields[i] ?? '—'}</dd></div>)}
                        </dl>
                        {[3, 4].map(i => <div className="highlight-prose" key={definition.fields[i]}>
                          <h4>{definition.fields[i]}</h4><p>{row.fields[i] ?? '—'}</p></div>)}
                        <p className="muted record-provenance">Source: {row.source || '—'}{row.remarks ? ' · Remarks: ' + row.remarks : ''}</p>
                        {canEdit && !total && <button onClick={() => setEdit({definition,slot:row.slot})}>Edit entry</button>}
                      </article>
                    : <div className="record-entry" key={(row.scope ?? centre) + ':' + row.slot}>
                        {total && <p><span className="badge badge--centre">{centreLabelFor(row.scope)}</span></p>}
                        <dl className="record-grid">{definition.fields.map((label,i) => <div key={label}><dt>{label}</dt><dd>{row.fields[i] ?? definition.fixed_context?.[row.slot]?.[i] ?? '—'}</dd></div>)}
                          <div><dt>Source</dt><dd>{row.source || '—'}</dd></div>
                          <div><dt>Remarks</dt><dd>{row.remarks || '—'}</dd></div></dl>
                        {canEdit && !total && <button onClick={() => setEdit({definition,slot:row.slot})}>Edit entry</button>}
                      </div>)}
                  {canEdit && !total && emptySlot && <button onClick={() => setEdit({definition,slot:emptySlot})}>{definition.limit === 1 ? 'Enter details' : 'Add entry'}</button>}
                </details>;
              })}
            </section>
          </>}
        </>}
      </main>
    </div>
    {edit && <Editor target={edit} close={() => setEdit(undefined)} save={save}
      previous={'metric' in edit ? report.values.get(key(edit.metric.id,edit.period)) : narrativeIndex.get(key(edit.definition.id,edit.slot))}/>}
    {importOpen && canEdit && importData && <ImportDialog metrics={metrics} templateMetrics={visible.length ? visible : metrics}
      year={year} period={period} scope={centre as CentreId}
      savedByCentre={importData.savedByCentre} highlightsByCentre={importData.highlightsByCentre}
      currentFinancialYear={progress.year}
      close={() => {setImportOpen(false); setImportData(undefined);}}
      saveTemplate={saveTemplate} saveCentre={rpcImport} saveHighlights={saveHighlights}
      finish={finishImport}/>}
  </>;
}

function reference(metric: Metric, period: number) {
  return period && metric.rule !== 'annual' ? metric.cells[period-1] ?? 'Derived' : metric.output;
}
function status(stat: Result) {
  return stat.known === 0 ? 'Blank' : stat.known < stat.expected ? 'Partial' : stat.value === null ? 'Undefined' : 'Reported';
}
function coverage(stat: Result) {
  const label = status(stat);
  const tone = label === 'Blank' ? 'blank' : label === 'Partial' ? 'partial'
    : label === 'Reported' ? 'reported' : 'review';
  // "Undefined" means the expected inputs are there but the value cannot
  // be computed (e.g. a percentage with no denominator yet).
  const text = label === 'Undefined' ? 'Needs review' : label;
  return <>
    <span className={'badge badge--' + tone} title={stat.known + ' of ' + stat.expected + ' expected inputs recorded'}>{text}</span>
    <span className="coverage-count">{stat.known}/{stat.expected}</span>
  </>;
}
function Chart({values,selected,context}: {values: (number | null)[];selected:number;context:string}) {
  const maximum = Math.max(1,...values.map(value => value ?? 0));
  const summary = chartSummary(values);
  const peak = values.indexOf(Math.max(...values.map(value => value ?? -Infinity)));
  return <section className="card chart-card"><h2>Community programmes by month</h2>
    <p className="muted chart-context">{context}</p>
    {summary && <p className="chart-takeaway">{summary}</p>}
    {!hasChartData(values) ? <div className="empty-chart"><span aria-hidden="true">▥</span><p>Monthly programme figures will appear here when available.</p></div>
      : <div className="chart" role="list" aria-label="Full-year monthly programme counts">
        {values.map((value,i) => <div role="listitem" aria-label={months[i] + ': ' + (value ?? 'blank')} key={months[i]} className={selected === i+1 ? 'highlight' : ''}>
          <span className={selected === i+1 || i === peak ? 'chart-value chart-value--strong' : 'chart-value'}>{value === null ? '—' : value.toLocaleString('en-SG')}</span><i className={value === null ? 'missing' : ''} style={{height:value === null ? 5 : Math.max(3,100*value/maximum)}}/><small>{months[i]}</small>
        </div>)}
      </div>}
  </section>;
}

function groupSlug(group: string) {
  return group.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function Editor({target, previous, close, save}: {target: Edit; previous?: MetricValue | Narrative; close: () => void;
  save: (target: Edit, body: Record<string, unknown>, previous?: Provenance) => Promise<void>}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const m = 'metric' in target ? target.metric : undefined;
  const def = 'definition' in target ? target.definition : undefined;
  const metricValue = previous && 'value' in previous ? previous.value : null;
  const fields = previous && 'fields' in previous ? previous.fields : [];
  const fixedContext = 'slot' in target ? def?.fixed_context?.[target.slot] : undefined;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const source = String(values.get('source') ?? '').trim();
    const remarks = String(values.get('remarks') ?? '').trim();
    const raw = String(values.get('value') ?? '');
    const amount = raw === '' ? null : Number(raw);
    if (m && amount !== null && (!Number.isFinite(amount) || amount < 0 || amount > Number.MAX_SAFE_INTEGER || (m.type === 'count' && !Number.isInteger(amount)) || !source)) {
      setError('Enter a valid non-negative value and its source, or leave the value blank.');
      return;
    }
    const record = def?.fields.map((_,i) => String(values.get('field'+i) ?? '').trim() || null);
    if (def && record?.some((value,i) => value !== null &&
      (def.types[i] === 'count' ? !/^\d+$/.test(value) : def.types[i] === 'decimal' && !/^\d+(\.\d+)?$/.test(value)))) {
      setError('Enter a non-negative number using digits and a decimal point where applicable.');
      return;
    }
    setBusy(true);
    setError('');
    try {await save(target,m ? {value:amount,source,remarks} : {fields:record,source,remarks},previous);}
    catch (e) {setError(e instanceof Error ? e.message : 'The entry could not be saved.');}
    finally {setBusy(false);}
  }
  return <dialog ref={node => {if (node && !node.open) node.showModal();}} aria-labelledby="edit-title"
    onCancel={event => {event.preventDefault(); if (!busy) close();}}>
    <h2 id="edit-title">{displayLabel(m?.label ?? def?.label ?? '', m?.id)}</h2>
    <p className="muted">{'metric' in target ? (target.period ? months[target.period-1] : 'Annual') + ' · ' + displayUnit(m?.unit ?? '', m?.id) : 'Annual reporting record'} · {m ? reference(m,'period' in target ? target.period : 0) : def?.range}</p>
    <form onSubmit={submit}>
      {m && (m.type === 'flag' ? <label>Used? (Yes/No)<select name="value" defaultValue={metricValue ?? ''}><option value="">Blank</option><option value={1}>Yes</option><option value={0}>No</option></select></label>
        : <label>Value<input name="value" type="number" min={0} max={Number.MAX_SAFE_INTEGER} step={m.type === 'count' ? 1 : 'any'} defaultValue={metricValue ?? ''}/></label>)}
      {def?.fields.map((field,i) => fixedContext?.[i] ? <p key={field} className="notice">{fixedContext[i]}</p> : <label key={field}>{field}{def.types[i] === 'text' ?
        <textarea name={'field'+i} maxLength={5000} defaultValue={fields[i] ?? ''}/> :
        <input name={'field'+i} type={def.types[i] === 'date' ? 'date' : 'text'} inputMode={def.types[i] === 'decimal' ? 'decimal' : undefined} defaultValue={fields[i] ?? ''}/>}</label>)}
      <label>Source<input name="source" maxLength={500} defaultValue={previous?.source} placeholder={m?.source}/></label>
      <label>Remarks<textarea name="remarks" maxLength={2000} defaultValue={previous?.remarks}/></label>
      {m?.note && <p className="muted">{m.note}</p>}
      {error && <p role="alert" className="notice">{error}</p>}
      <div className="dialog-actions"><button type="button" disabled={busy} onClick={close}>Cancel</button><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save entry'}</button></div>
    </form>
  </dialog>;
}

