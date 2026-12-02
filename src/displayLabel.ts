// Display-only label clean-up.
//
// The catalogue (src/catalog.json) is the workbook source of truth and
// must not be edited, so labels are tidied only when rendered. The
// workbook uses " ? " between a field and its breakdown (e.g.
// "Children 0-14 ? Male"), which reads as an error on screen, and a few
// labels have singular/plural slips. Exported CSVs keep the raw
// catalogue labels.
export function displayLabel(label: string) {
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
