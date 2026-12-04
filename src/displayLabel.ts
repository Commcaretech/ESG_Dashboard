// Display-only label clean-up.
//
// The catalogue (src/catalog.json) is the workbook source of truth and
// must not be edited, so labels are tidied only when rendered. The
// workbook uses " ? " between a field and its breakdown (e.g.
// "Children 0-14 ? Male"), which reads as an error on screen, and a few
// labels have singular/plural slips. Exported CSVs keep the raw
// catalogue labels.
//
// Community Care needs more than tidying. The workbook gives the
// attendance-entries figures and the unique-people figures the same
// labels ("Total beneficiaries / recipients supported", and the same
// again for the Male/Female splits), so on screen the two kinds of
// figure were indistinguishable — and "headcount" reads as people when
// here it means visits. The overrides below name each figure by what
// it counts: attendance entries count every visit (one person at ten
// sessions counts ten times); unique people and outreach count each
// person once for the whole year. They need the metric id, because the label
// alone cannot tell attendance apart from people; without an id the
// generic clean-up below still applies.

const ageBands = ['Children 0-14', 'Youth 15-35', 'Adults 36-49', 'Young Seniors 50-64', 'Seniors ≥65'];

const countBasis: Record<string, {headline: string; short: string}> = {
  outreach: {
    headline: 'Unique people reached (outreach) — each person counted once for the whole year',
    short: 'Unique people reached (outreach)',
  },
  beneficiary_attendance: {
    headline: 'Total attendance entries — every visit counted',
    short: 'Attendance entries',
  },
  beneficiary_people: {
    headline: 'Unique people — each person counted once for the whole year',
    short: 'Unique people',
  },
};

function countedLabel(metricId: string): string | undefined {
  for (const [prefix, names] of Object.entries(countBasis)) {
    if (metricId === prefix) return names.headline;
    if (!metricId.startsWith(prefix + '_')) continue;
    const rest = metricId.slice(prefix.length + 1);
    if (rest === 'male') return `${names.short} · Male`;
    if (rest === 'female') return `${names.short} · Female`;
    if (rest === 'gender_total') return `${names.short} · All genders (total)`;
    if (rest === 'age_total') return `${names.short} · All ages (total)`;
    const age = /^age_([0-4])$/.exec(rest);
    if (age) return `${names.short} · ${ageBands[+age[1]]}`;
    return undefined;
  }
  return undefined;
}

export function displayLabel(label: string, metricId?: string): string {
  if (metricId) {
    const counted = countedLabel(metricId);
    if (counted) return counted;
  }
  // Drop a breakdown segment that only repeats a segment already in the
  // label, e.g. "Outreach · Children 0-14 ? Children 0-14" becomes
  // "Outreach · Children 0-14". Those Community Care age rows are
  // per-age-band totals with no further split (one row per band), so the
  // trailing segment is a workbook artefact, not a real breakdown.
  // Genuine breakdowns ("Children 0-14 ? Male", "Subtotal ? Female")
  // are untouched: their trailing segment is not already in the label.
  const split = label.split(' ? ');
  if (split.length > 1) {
    const tail = split.slice(1).join(' ? ').trim();
    if (split[0].split(' · ').some(part => part.trim() === tail)) label = split[0];
  }
  return label
    .replaceAll(' ? ', ' · ')
    .replaceAll('No. of touch point', 'No. of touchpoints')
    .replaceAll('No. of person reached', 'No. of people reached');
}

// The unit line under a label. The workbook calls attendance entries
// "Number (headcount)", which reads as people; name the counted thing
// instead. Other units pass through unchanged.
export function displayUnit(unit: string, metricId?: string): string {
  if (metricId?.startsWith('beneficiary_attendance')) return 'Number of visits';
  if (metricId?.startsWith('outreach') || metricId?.startsWith('beneficiary_people')) return 'Number of people';
  return unit;
}
