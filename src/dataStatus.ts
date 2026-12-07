// Why a blank figure or record is blank — shown in the dashboard so HQ
// staff can tell at a glance whether a gap can be closed or not.
//
// Two kinds of blank:
//   'unavailable' — no source exists and no verified number can be
//     supplied (nothing is measured, logged or recorded anywhere).
//   'needs-input' — the information exists with HQ or the teams, but no
//     system holds it, so a person must supply it.
//
// Only blank figures are listed. A figure that later gets a value stops
// showing its status on screen (the tag only renders for a null value),
// and tests/dataStatus.test.ts guards the list against going stale.
// A metric can also be filled in one year and blank in another (the
// volunteer snapshot is filled for FY2026 but blank for FY2025): its
// entry exists for the blank year and renders only there.
export type DataStatus = 'unavailable' | 'needs-input';
export type DataStatusEntry = {status: DataStatus; reason: string};

export function statusLabel(status: DataStatus): string {
  return status === 'unavailable' ? 'No source' : 'Needs HQ input';
}

const unavailable = (reason: string): DataStatusEntry => ({status: 'unavailable', reason});
const needsInput = (reason: string): DataStatusEntry => ({status: 'needs-input', reason});

const metricStatus: Record<string, DataStatusEntry> = {
  // Recycling weights cannot be supplied — nothing is weighed anywhere.
  recycle_0: unavailable('No recycling weights are recorded anywhere — nothing is weighed.'),
  recycle_1: unavailable('No recycling weights are recorded anywhere — nothing is weighed.'),
  recycle_2: unavailable('No recycling weights are recorded anywhere — nothing is weighed.'),
  recycle_3: unavailable('No recycling weights are recorded anywhere — nothing is weighed.'),
  recycle_4: unavailable('No recycling weights are recorded anywhere — nothing is weighed.'),
  recycle_5: unavailable('No recycling weights are recorded anywhere — nothing is weighed.'),
  // No training records exist in CaritaHub at all.
  training_hours: unavailable('No training records exist in CaritaHub.'),
  // No March snapshot exists for past years — the register keeps current
  // status only, with no record of past status, so a past snapshot cannot
  // be reconstructed. (The current year's snapshot is filled; the tag only
  // renders where the value is blank.)
  active_volunteers: unavailable('No snapshot for this year exists — the register keeps current status only, with no record of past status.'),
  // Eco activities are not recorded in any system; HQ must confirm what ran.
  eco_points: needsInput('Confirm how many collection / Eco points the centres have, or that there are none.'),
  eco_education: needsInput('Confirm what Eco-Mission educational activities ran and how many sessions.'),
  eco_education_reach: needsInput('Confirm the participants reached by Eco-Mission education.'),
  eco_events: needsInput('Confirm what Eco-Point activities or collection events ran.'),
  eco_reach: needsInput('Confirm the residents reached at Eco points.'),
  // Advocacy figures live in the teams' own records, not in any system.
  advocacy_activities: needsInput('Compile from the teams\u2019 own event records — no system holds it.'),
  advocacy_reach: needsInput('Compile from the teams\u2019 own publicity records — no system holds it.'),
  collaborations: needsInput('Compile jointly delivered programmes from programme records.'),
};
for (let i = 0; i <= 8; i++) {
  metricStatus['channel_' + i + '_touchpoints'] = needsInput('Compile from comms records — no system holds it.');
  metricStatus['channel_' + i + '_reach'] = needsInput('Compile from comms records — no system holds it.');
  metricStatus['channel_' + i + '_used'] = needsInput('A quick yes/no from HQ.');
}
for (let i = 0; i <= 4; i++) {
  metricStatus['volunteer_age_' + i + '_male'] = unavailable('No snapshot for this year exists — the register keeps current status only, with no record of past status.');
  metricStatus['volunteer_age_' + i + '_female'] = unavailable('No snapshot for this year exists — the register keeps current status only, with no record of past status.');
}

export function statusForMetric(metricId: string): DataStatusEntry | undefined {
  return metricStatus[metricId];
}

// A calculated figure (a sum or ratio of other figures) that is blank
// because its inputs are blank: it has no source of its own. Only the
// dashboard applies this, for a null calculated value — a filled
// calculated figure never shows the tag.
export function statusForCalculatedBlank(): DataStatusEntry {
  return unavailable('Calculated from blank inputs.');
}

const recordStatus: Record<string, DataStatusEntry> = {
  list_0: needsInput('Descriptions and outcomes need HQ wording.'),
  list_1: needsInput('HQ finance to supply the amount and a brief description.'),
  list_2: needsInput('Volunteer team to supply the entries.'),
  list_3: needsInput('Comms team to supply the entries.'),
  list_4: needsInput('HQ to supply the entries.'),
  list_5: needsInput('HQ to pick 20 partners and supply start dates — CaritaHub holds no start dates.'),
  list_6: needsInput('HQ to confirm any awards won in FY2026, or confirm none.'),
};
for (let i = 7; i <= 14; i++) {
  recordStatus['list_' + i] = needsInput('HQ to describe how the group is engaged, and the key topics and feedback.');
}
for (let i = 15; i <= 26; i++) {
  recordStatus['list_' + i] = needsInput('HQ narrative input.');
}
for (let i = 0; i <= 5; i++) {
  recordStatus['metadata_' + i] = needsInput('HQ admin at sign-off.');
  for (let j = 0; j <= 2; j++) recordStatus['signoff_' + i + '_' + j] = needsInput('Named person and date at sign-off.');
}

export function statusForRecord(recordId: string): DataStatusEntry | undefined {
  return recordStatus[recordId];
}
