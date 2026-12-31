import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createReport,csv,display,chartSummary,financialYearProgress,genderGap,hasChartData,periodCalendarLabel,isCurrentFinancialYear,snapshotLabel,yearProgressNote,type MetricValue} from '../src/report.ts';
const catalog = JSON.parse(readFileSync(new URL('../src/catalog.json',import.meta.url),'utf8'));
const metric = (metric_id: string, period: number, value: number | null): MetricValue =>
  ({metric_id,period,value,source:'Test evidence',remarks:'',updated_at:''});

test('financial-year progress derives the FY and the months covered', () => {
  assert.deepEqual(financialYearProgress(new Date(2026, 11, 7)), {year: 2026, elapsed: 'April to December 2026', remaining: 'January to March 2027'});
  assert.deepEqual(financialYearProgress(new Date(2027, 1, 15)), {year: 2026, elapsed: 'April 2026 to February 2027', remaining: 'March 2027'});
  assert.deepEqual(financialYearProgress(new Date(2027, 3, 1)), {year: 2027, elapsed: 'April 2027', remaining: 'May 2027 to March 2028'});
  assert.deepEqual(financialYearProgress(new Date(2026, 2, 31)), {year: 2025, elapsed: 'April 2025 to March 2026', remaining: null});
});

test('the year-progress note reads from the helper and only shows for the current FY', () => {
  const current = financialYearProgress(new Date(2026, 11, 7));
  assert.equal(yearProgressNote(current), 'FY2026 is in progress — figures cover April to December 2026 so far. January to March 2027 will be added as they occur. The volunteer snapshot is interim until March, and the people count is interim until the year ends.');
  assert.equal(isCurrentFinancialYear(2026, new Date(2026, 11, 7)), true);
  assert.equal(isCurrentFinancialYear(2025, new Date(2026, 11, 7)), false);
  assert.equal(isCurrentFinancialYear(2026, new Date(2027, 1, 15)), true);
  assert.equal(isCurrentFinancialYear(2027, new Date(2027, 1, 15)), false);
  // In March the year is complete, so the note drops its middle sentence.
  assert.equal(yearProgressNote(financialYearProgress(new Date(2026, 2, 31))), 'FY2025 is in progress — figures cover April 2025 to March 2026 so far. The volunteer snapshot is interim until March, and the people count is interim until the year ends.');
});

test('the snapshot label is interim for the current year, March for a completed year', () => {
  assert.equal(snapshotLabel(true),'Interim snapshot');
  assert.equal(snapshotLabel(false),'March snapshot');
});

test('people and entries with no recorded gender are the headline minus the splits', () => {
  // FY2025 Bukit Batok: 1 person (gender not recorded) and 5 entries.
  assert.equal(genderGap(2907,1988,918),1);
  assert.equal(genderGap(96366,75334,21027),5);
  assert.equal(genderGap(100,60,40),null);
  assert.equal(genderGap(100,60,41),null);
  assert.equal(genderGap(null,60,40),null);
  assert.equal(genderGap(100,null,40),null);
  assert.equal(genderGap(100,60,null),null);
});

test('missing, explicit zero, partial and selected month', () => {
  const report = createReport(catalog.metrics,[metric('programmes',1,0),metric('programmes',2,null),metric('programmes',3,7)]);
  assert.deepEqual(report.result('programmes',0),{value:7,known:2,expected:12});
  assert.deepEqual(report.result('programmes',1),{value:0,known:1,expected:1});
  assert.deepEqual(report.result('programmes',2),{value:null,known:0,expected:1});
  assert.equal(display(catalog.metrics[0],0),'0');
  assert.equal(display(catalog.metrics[0],null),'—');
});

test('volunteer hours display rounds to the nearest whole hour', () => {
  const hours = catalog.metrics.find((entry: {id: string}) => entry.id === 'volunteer_hours');
  // Half-up: .5 rounds up, .9 rounds up, whole values unchanged.
  assert.equal(display(hours,2303.50),'2,304');
  assert.equal(display(hours,3004.50),'3,005');
  assert.equal(display(hours,34407.50),'34,408');
  assert.equal(display(hours,13584.90),'13,585');
  assert.equal(display(hours,12981.00),'12,981');
  assert.equal(display(hours,26565.90),'26,566');
  assert.equal(display(hours,279.00),'279');
  assert.equal(display(hours,null),'—');
  // Display-only: the underlying value keeps its decimals, and other
  // metrics are unaffected.
  const report = createReport(catalog.metrics,[metric('volunteer_hours',1,2303.50),metric('volunteer_hours',2,3004.50)]);
  assert.equal(report.result('volunteer_hours',0).value,5308);
  assert.equal(display(hours,report.result('volunteer_hours',0).value),'5,308');
  assert.equal(display(catalog.metrics[0],1234.5),'1,234.5');
});

test('snapshots use March and March data does not leak across reports', () => {
  for (const id of ['active_volunteers','eco_points']) {
    assert.equal(createReport(catalog.metrics,[metric(id,11,5)]).result(id,0).value,null);
    const newYear = createReport(catalog.metrics,[metric(id,1,11),metric(id,12,0)]);
    assert.equal(newYear.result(id,0).value,0);
    assert.equal(newYear.result(id,1).value,11);
    assert.equal(newYear.result(id,11).value,null);
  }
});

test('annual values, explicit No, people counts and decimal derived quantities', () => {
  const report = createReport(catalog.metrics,[
    metric('advocacy_reach',0,11),metric('channel_0_used',0,0),metric('beneficiary_people',0,5),
    metric('recycle_0',1,1.25),metric('recycle_1',2,2.5),metric('volunteer_age_0_male',1,4),metric('volunteer_age_1_male',12,5),
  ]);
  assert.equal(report.result('advocacy_reach',5).value,11);
  const flag = catalog.metrics.find((entry: {id: string}) => entry.id === 'channel_0_used');
  assert.equal(display(flag,report.result(flag.id,5).value),'No');
  // People count once for the whole year: the annual value reads on the
  // full-year view (and on any month view), and monthly rows do not exist.
  assert.equal(report.result('beneficiary_people',0).value,5);
  assert.equal(report.result('beneficiary_people',5).value,5);
  assert.deepEqual(report.result('recyclables_collected',0),{value:3.75,known:2,expected:72});
  assert.equal(report.result('volunteer_male',0).value,9);
  assert.equal(report.result('volunteer_male',12).value,5);
  assert.equal(report.result('volunteer_age_0_female_pct',1).value,null);
  const decimals = createReport(catalog.metrics,[metric('recycle_0',1,0.1),metric('recycle_1',1,0.2)]);
  assert.equal(decimals.result('recyclables_collected',1).value,0.3);
});

test('a ratio uses the months with data', () => {
  // The volunteer age split is a March snapshot by design, so its
  // Female % rows must compute on the full-year view from March alone.
  const snapshot = createReport(catalog.metrics,[
    metric('volunteer_age_4_female',12,193),metric('volunteer_age_4_male',12,73),
  ]);
  const fullYear = snapshot.result('volunteer_age_4_female_pct',0).value;
  assert.ok(fullYear !== null && Math.abs(fullYear - 193 / 266 * 100) < 1e-9);
  const march = snapshot.result('volunteer_age_4_female_pct',12).value;
  assert.ok(march !== null && Math.abs(march - 193 / 266 * 100) < 1e-9);
  // No inputs at all still gives no ratio.
  assert.equal(createReport(catalog.metrics,[]).result('volunteer_age_4_female_pct',0).value,null);
  // A ratio with only some months uses the months it has.
  const partial = createReport(catalog.metrics,[
    metric('volunteer_age_4_female',1,10),metric('volunteer_age_4_male',12,10),
  ]);
  assert.equal(partial.result('volunteer_age_4_female_pct',0).value,50);
});

test('a ratio with both parts zero is 0%, not missing', () => {
  // No children volunteers at all: the 0–14 Female % is 0%, while a
  // band with no inputs at all still reads blank.
  const empty = createReport(catalog.metrics,[
    metric('volunteer_age_0_female',12,0),metric('volunteer_age_0_male',12,0),
  ]);
  assert.equal(empty.result('volunteer_age_0_female_pct',0).value,0);
  assert.equal(empty.result('volunteer_age_0_female_pct',12).value,0);
  assert.equal(createReport(catalog.metrics,[]).result('volunteer_age_0_female_pct',0).value,null);
});

test('critical workbook coordinates and unique IDs', () => {
  assert.equal(new Set(catalog.metrics.map((m: {id: string}) => m.id)).size,catalog.metrics.length);
  const lookup = Object.fromEntries(catalog.metrics.map((m: {id: string}) => [m.id,m]));
  assert.equal(lookup.eco_points.cells[11],'P49');
  assert.equal(lookup.active_volunteers.output,'C9');
  assert.equal(lookup.outreach_age_4.cells[11],'O28');
  assert.equal(lookup.volunteer_age_4_female.cells[11],'AD25');
  assert.equal(lookup.channel_8_reach.cells[11],'AE22');
  assert.equal(lookup.channel_8_used.cells[0],'C22');
  assert.equal(lookup.recyclables_collected.output,'C54');
});

test('CSV keeps blanks and zero distinct and protects spreadsheet cells', () => {
  assert.equal(csv([[null,0,'=1+1','  @SUM(A1)','\ttext','a"b','＋1']]),
    '\uFEFF"","0","\'=1+1","\'  @SUM(A1)","\'\ttext","a""b","\'＋1"');
});

test('the chart empty state gives way to real observations, including zero', () => {
  const report = createReport(catalog.metrics,[]);
  assert.equal(hasChartData(Array.from({length:12},(_,i) => report.result('programmes',i+1).value)),false);
  assert.equal(hasChartData([null,0,null]),true);
});


test('period labels carry the calendar year across the financial year', () => {
  assert.equal(periodCalendarLabel(2026, 0), 'Full year');
  assert.equal(periodCalendarLabel(2026, 1), 'Apr 2026');
  assert.equal(periodCalendarLabel(2026, 9), 'Dec 2026');
  assert.equal(periodCalendarLabel(2026, 10), 'Jan 2027');
  assert.equal(periodCalendarLabel(2026, 12), 'Mar 2027');
});

test('chart summary totals recorded months and names the peak', () => {
  assert.equal(chartSummary([10, null, 25, 25]), '60 programmes in the months recorded · peak Jun (25)');
  assert.equal(chartSummary([null, null]), null);
  assert.equal(chartSummary([0]), '0 programmes in the months recorded · peak Apr (0)');
});
