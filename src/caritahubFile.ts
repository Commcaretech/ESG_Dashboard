import {parseCsvRows} from './importCsv.ts';
import {cellText, type RawCell} from './caritahubHeaders.ts';

/**
 * Reading a CaritaHub export file in the browser.
 *
 * The file never leaves the tab: it is parsed here, aggregated to
 * totals, and only those totals are saved. The xlsx reader is loaded
 * lazily so it only downloads when staff open the CaritaHub import.
 */

export const maxCaritaFileBytes = 25_000_000;
export const maxCaritaRows = 300_000;

export type CaritaFileData = {headers: string[]; rows: RawCell[][]};

function isBlankRow(row: RawCell[]): boolean {
  return row.every(cell => cell === null || cell === undefined || cellText(cell) === '');
}

/** Split a parsed sheet into its header row and data rows. */
export function sheetToHeadersAndRows(sheet: RawCell[][]): CaritaFileData {
  const rows = sheet.filter(row => !isBlankRow(row));
  if (!rows.length) throw new Error('The file is empty. Export from CaritaHub again and upload the new file.');
  const [headerRow, ...dataRows] = rows;
  if (dataRows.length > maxCaritaRows) {
    throw new Error(`The file has ${dataRows.length.toLocaleString('en-SG')} rows. ` +
      `Upload an export of up to ${maxCaritaRows.toLocaleString('en-SG')} rows — export one centre or a shorter date range at a time.`);
  }
  return {headers: headerRow.map(cell => cellText(cell)), rows: dataRows};
}

export function parseCaritaCsv(text: string): CaritaFileData {
  return sheetToHeadersAndRows(parseCsvRows(text));
}

export type CaritaReadStage = 'Reading file' | 'Checking columns';

/**
 * Read an uploaded .xlsx or .csv export. Throws plain-language errors
 * staff can act on.
 */
export async function readCaritaHubFile(
  file: File,
  onStage?: (stage: CaritaReadStage) => void,
): Promise<CaritaFileData> {
  if (file.size > maxCaritaFileBytes) {
    throw new Error('The file is larger than 25 MB. Export one centre or a shorter date range at a time.');
  }
  onStage?.('Reading file');
  if (/\.csv$/i.test(file.name)) {
    let text: string;
    try {
      text = new TextDecoder('utf-8', {fatal: true}).decode(await file.arrayBuffer());
    } catch {
      throw new Error('The CSV could not be read as UTF-8. Export from CaritaHub again, or save the spreadsheet as CSV UTF-8.');
    }
    onStage?.('Checking columns');
    return parseCaritaCsv(text);
  }
  if (/\.xlsx$/i.test(file.name)) {
    const {readSheet} = await import('read-excel-file/browser');
    let sheet: RawCell[][];
    try {
      sheet = await readSheet(file) as RawCell[][];
    } catch {
      throw new Error('The spreadsheet could not be read. Export from CaritaHub again and upload the .xlsx file it downloads.');
    }
    onStage?.('Checking columns');
    return sheetToHeadersAndRows(sheet);
  }
  throw new Error('Choose the .xlsx file CaritaHub downloads when you export (a .csv export also works).');
}
