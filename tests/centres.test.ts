import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {centreLabelFor, centreLabels, centreScopes, combineMetricValues, isTotalView, metricValuesByCentre, rowsByCentre, scopesForView, viewLabel} from '../src/centres.ts';
import {createReport, type MetricValue} from '../src/report.ts';

const catalog = JSON.parse(readFileSync(new URL('../src/catalog.json',import.meta.url),'utf8'));
const value = (metric_id: string, period: number, v: number | null, scope: string, source = 'Test evidence'): MetricValue =>
  ({metric_id,period,value:v,source,remarks:'',updated_at:'2026-12-01T00:00:00Z',scope});

test('catalog lists the two centres and no longer carries the legacy single scope', () => {
  assert.deepEqual(catalog.centres,[
    {id:'bukit_batok',label:'Bukit Batok'},
    {id:'nanyang',label:'Nanyang'},
  ]);
  assert.deepEqual(centreScopes,catalog.centres.map((c: {id: string}) => c.id));
  assert.equal('scope' in catalog,false);
  assert.equal(centreLabels.bukit_batok,'Bukit Batok');
  assert.equal(centreLabels.nanyang,'Nanyang');
});

test('view selection reads one scope per centre and both for Total', () => {
  assert.deepEqual(scopesForView('bukit_batok'),['bukit_batok']);
  assert.deepEqual(scopesForView('nanyang'),['nanyang']);
  assert.deepEqual(scopesForView('total'),['bukit_batok','nanyang']);
  assert.equal(isTotalView('total'),true);
  assert.equal(isTotalView('bukit_batok'),false);
  assert.equal(viewLabel('bukit_batok'),'Bukit Batok');
  assert.equal(viewLabel('total'),'All centres (Total)');
  assert.equal(centreLabelFor('bukit_batok'),'Bukit Batok');
  assert.equal(centreLabelFor('total'),'Total');
  assert.equal(centreLabelFor(undefined),'');
});

test('Total combines values across centres and keeps provenance labelled', () => {
  const combined = combineMetricValues([
    value('programmes',4,113,'bukit_batok','GlowBB BB'),
    value('programmes',4,22,'nanyang','GlowBB NY'),
    value('programmes',5,126,'bukit_batok','GlowBB BB'),
    value('programmes',6,null,'bukit_batok','GlowBB BB'),
    value('programmes',6,null,'nanyang','GlowBB NY'),
    value('volunteer_hours',1,1.25,'bukit_batok','CaritaHub BB'),
  ]);
  const byId = new Map(combined.map(row => [row.metric_id + ':' + row.period,row]));
  assert.equal(byId.get('programmes:4')?.value,135);
  assert.equal(byId.get('programmes:4')?.scope,'total');
  assert.equal(byId.get('programmes:4')?.source,'Bukit Batok: GlowBB BB · Nanyang: GlowBB NY');
  // A month reported by one centre only keeps that centre's value.
  assert.equal(byId.get('programmes:5')?.value,126);
  assert.equal(byId.get('programmes:5')?.source,'Bukit Batok: GlowBB BB');
  // Blank in both centres stays blank, not zero.
  assert.equal(byId.get('programmes:6')?.value,null);
  assert.equal(byId.get('volunteer_hours:1')?.value,1.25);
  assert.equal(combined.length,4);
});

test('Total aggregates follow the metric rules and derived metrics recompute', () => {
  const report = createReport(catalog.metrics,combineMetricValues([
    value('programmes',4,113,'bukit_batok'),
    value('programmes',4,22,'nanyang'),
    value('programmes',5,126,'bukit_batok'),
    // March snapshot: the Total March figure is the two centres added.
    value('active_volunteers',12,448,'bukit_batok'),
    value('active_volunteers',12,100,'nanyang'),
    value('active_volunteers',11,50,'bukit_batok'),
    // Derived gender total recomputes from the combined age bands.
    value('volunteer_age_0_male',1,4,'bukit_batok'),
    value('volunteer_age_0_male',1,6,'nanyang'),
    value('volunteer_age_1_male',12,5,'bukit_batok'),
  ]));
  assert.equal(report.result('programmes',4).value,135);
  assert.deepEqual(report.result('programmes',0),{value:261,known:2,expected:12});
  assert.equal(report.result('active_volunteers',0).value,548);
  assert.equal(report.result('active_volunteers',12).value,548);
  assert.equal(report.result('active_volunteers',11).value,50);
  assert.equal(report.result('volunteer_male',0).value,15);
  assert.equal(report.result('volunteer_male',1).value,10);
});

test('a centre view is unchanged by combining — it never sees the other centre', () => {
  const bb = createReport(catalog.metrics,[
    value('programmes',4,113,'bukit_batok'),
    value('active_volunteers',12,448,'bukit_batok'),
  ]);
  assert.equal(bb.result('programmes',0).value,113);
  assert.equal(bb.result('active_volunteers',0).value,448);
});

test('saved values group by each row scope, whichever centre is open', () => {
  // Regression (31 Dec 2026 first real use): uploading a both-centres
  // file from the Bukit Batok view showed every Nanyang figure as Add
  // with no saved value. Grouping by row scope keeps both centres.
  const rows = [
    value('programmes', 9, 71, 'nanyang'),
    value('programmes', 9, 105, 'bukit_batok'),
    value('beneficiary_people', 0, 1983, 'nanyang'),
    value('beneficiary_people', 0, 2696, 'bukit_batok'),
    value('programmes', 9, 1, 'community_care'),
  ];
  const byCentre = metricValuesByCentre(rows);
  assert.equal(byCentre.bukit_batok.get('programmes:9')?.value, 105);
  assert.equal(byCentre.nanyang.get('programmes:9')?.value, 71);
  assert.equal(byCentre.nanyang.get('beneficiary_people:0')?.value, 1983);
  assert.equal(byCentre.bukit_batok.size, 2);
  assert.equal(byCentre.nanyang.size, 2);
  assert.deepEqual(rowsByCentre(rows).nanyang.map(row => row.metric_id),
    ['programmes', 'beneficiary_people']);
});
