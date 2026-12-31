import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readSheet} from 'read-excel-file/node';
import {maxCaritaRows, parseCaritaCsv, sheetToHeadersAndRows} from '../src/caritahubFile.ts';
import {normaliseCaritaHubExport, type RawCell} from '../src/caritahubHeaders.ts';
import {aggregateMemberAttendance} from '../src/caritahubImport.ts';
import {makeXlsx} from './fixtures/makeXlsx.ts';
import {bukitBatok, date, nanyang} from './fixtures/caritahubFixtures.ts';

const memberHeaders = ['Activity Name', 'Gender', 'AAC Centres', 'Name/Member ID',
  'Name/Date of Birth', 'Session Detail/Date', 'Session Detail/AAC Centres', 'Status'];

test('xlsx export reads with real headers, ISO dates and Excel date cells', async () => {
  const workbook = makeXlsx([
    memberHeaders,
    // CaritaHub writes dates as ISO text.
    ['Board Games', 'FEMALE', bukitBatok, 'fake-a', '1961-04-01', '2026-04-01', bukitBatok, 'Attended'],
    // A file re-saved in Excel may hold real date cells instead.
    ['Tea Time', 'MALE', nanyang, 'fake-b', new Date(Date.UTC(1976, 2, 31)),
      new Date(Date.UTC(2026, 11, 30)), nanyang, 'Attended'],
    ['Tea Time', 'MALE', nanyang, 'fake-b', '31/03/1976', '30/12/2026', nanyang, 'Absent'],
  ]);
  const sheet = await readSheet(workbook) as RawCell[][];
  const {headers, rows} = sheetToHeadersAndRows(sheet);
  assert.deepEqual(headers, memberHeaders);
  assert.equal(rows.length, 3);

  const normalised = normaliseCaritaHubExport(headers, rows);
  assert.equal(normalised.inspection.type, 'memberAttendance');
  assert.deepEqual(normalised.memberRows[1].sessionDate, date(2026, 12, 30));
  assert.deepEqual(normalised.memberRows[1].dateOfBirth, date(1976, 3, 31));
  assert.deepEqual(normalised.memberRows[2].sessionDate, date(2026, 12, 30));

  const result = aggregateMemberAttendance(normalised.memberRows, {
    year: 2026, today: date(2026, 12, 30), includeAnnualPeople: true,
    availableFields: normalised.memberAvailable,
  });
  assert.equal(result.entriesByCentre.bukit_batok
    .find(entry => entry.metric_id === 'beneficiary_attendance' && entry.period === 1)?.value, 1);
  assert.equal(result.entriesByCentre.nanyang
    .find(entry => entry.metric_id === 'beneficiary_attendance' && entry.period === 9)?.value, 1);
  assert.equal(result.warnings.nonAttended, 1);
});

test('csv export parses through the same header path', () => {
  const text = [
    'AAC Centres,Hours,Date,Status',
    `"${bukitBatok}",1.25,2026-04-01,Attended`,
    `"${nanyang}",3,2026-12-30,Attended`,
  ].join('\r\n');
  const {headers, rows} = parseCaritaCsv(text);
  assert.deepEqual(headers, ['AAC Centres', 'Hours', 'Date', 'Status']);
  const normalised = normaliseCaritaHubExport(headers, rows);
  assert.equal(normalised.inspection.type, 'volunteerAttendance');
  assert.equal(normalised.volunteerRows[0].hours, '1.25');
  assert.deepEqual(normalised.volunteerRows[1].sessionDate, date(2026, 12, 30));
});

test('sheet conversion drops blank rows and enforces the row cap', () => {
  const {headers, rows} = sheetToHeadersAndRows([
    ['Hours', 'Date'],
    [1, '2026-04-01'],
    [null, null],
    ['', ''],
  ]);
  assert.deepEqual(headers, ['Hours', 'Date']);
  assert.equal(rows.length, 1);
  assert.throws(() => sheetToHeadersAndRows([]), /empty/);
  assert.throws(
    () => sheetToHeadersAndRows([['Hours'], ...Array.from({length: maxCaritaRows + 1}, () => [1])]),
    /rows/);
});
