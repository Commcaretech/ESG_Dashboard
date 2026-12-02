// Display-only label clean-up.
//
// The catalogue (src/catalog.json) is the workbook source of truth and
// must not be edited, so labels are tidied only when rendered. The
// workbook uses " ? " between a field and its breakdown (e.g.
// "Children 0-14 ? Male"), which reads as an error on screen, and a few
// labels have singular/plural slips. Exported CSVs keep the raw
// catalogue labels.
export function displayLabel(label: string) {
  return label
    .replaceAll(' ? ', ' · ')
    .replaceAll('No. of touch point', 'No. of touchpoints')
    .replaceAll('No. of person reached', 'No. of people reached');
}
