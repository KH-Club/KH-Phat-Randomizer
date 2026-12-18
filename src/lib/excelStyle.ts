/**
 * Makes the downloaded Excel file look good: colours, borders, widths, frozen headers, printing.
 *
 * `buildWorkbook` (excel.ts) decides what is in every cell; this file only copies those cells into an
 * ExcelJS workbook and styles them, because SheetJS cannot write styles.
 *
 * The raw data sheets are uploaded again later, and `readWorkbook` reads the text each cell *shows*.
 * So never do these to them, or the upload breaks: change a value, add a number format, insert a
 * title row or merge cells. "สรุปกลุ่ม" and "คืนที่ …" are for people to look at and may look any way.
 *
 * Colours that depend on a value (staff, project, skill) are conditional formats, so they follow
 * along when someone edits or sorts the sheet in Excel.
 *
 * ExcelJS is large, so this file is only loaded on download (see downloadWorkbook).
 */
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { guessGenderColumn } from './defaults';
import {
  nightCards,
  NIGHT_HEADER,
  SHEET_FORBIDDEN,
  SHEET_GROUPS,
  SHEET_PEOPLE,
  SHEET_ROTATION,
  SHEET_SETTINGS,
  SHEET_SUMMARY,
  type StyleHints,
} from './excel';
import { skillMax, type Plan } from './types';

type Rows = (string | number)[][];
interface Tint {
  bg: string;
  text: string;
}

const FONT = 'Bai Jamjuree'; // from Google Fonts. Excel shows another font on computers without it
const NAVY = 'FF1F3A5F';
const INK = 'FF222B36';
const MUTED = 'FF66717F';
const LINE = 'FFD5DBE3';
const LABEL = 'FFEEF2F7';
const WHITE = 'FFFFFFFF';
const BLACK = 'FF000000';

// Colours of the pages to look at: "สรุปกลุ่ม" and "คืนที่ …".
const MALE = 'FFC9DAF8';
const FEMALE = 'FFEAD1DC';
const SOFT_LINE = 'FFC3BFC9';
const CIRCLE_NUMBER = 'FFFFD966';
const CIRCLE_LEADER = 'FFEAD1DC';
const CIRCLE_NAME = 'FFA4C2F4';

const BLUE: Tint = { bg: 'FFDCE9F8', text: 'FF1F4E8C' };
const PURPLE: Tint = { bg: 'FFE9E1F6', text: 'FF5B3A8C' };
const PINK: Tint = { bg: 'FFFBE3E8', text: 'FF8E2740' };
const AMBER: Tint = { bg: 'FFFFF0D1', text: 'FF7A4B00' };
const GREEN: Tint = { bg: 'FFDFF2E1', text: 'FF1E5E2E' };
const TEAL: Tint = { bg: 'FFD9F0F0', text: 'FF14595C' };
const RED: Tint = { bg: 'FFFBE5E3', text: 'FF9A2B2B' };
const SLATE: Tint = { bg: 'FFE3E7EC', text: 'FF3D4855' };

/** One colour per project / staff role, in order. Starts again when there are more. */
const PROJECT_TINTS = [PINK, AMBER, GREEN, BLUE, PURPLE, TEAL, SLATE];
const ROLE_TINTS = [BLUE, PURPLE, TEAL, SLATE];

/** Tab colour of the raw data sheets, to tell them from the pages to look at. */
const RAW_TAB = 'FF9AA3AE';

/** Longest text Excel allows in one cell. */
const MAX_CELL_TEXT = 32767;
/** Header given to a column that has none (see readWorkbook). */
const UNNAMED_COLUMN = /^คอลัมน์ [A-Z]+$/;

const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb }, bgColor: { argb } });
const border = (argb: string): Partial<ExcelJS.Borders> => {
  const side = { style: 'thin' as const, color: { argb } };
  return { top: side, bottom: side, left: side, right: side };
};
const colName = (c: number) => XLSX.utils.encode_col(c - 1);
/** Width of a text in letters. Thai vowels and tone marks above or below a letter take no room. */
const textWidth = (value: string | number | undefined) =>
  String(value ?? '').replace(/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g, '').length;
const isBlank = (value: string | number | undefined) => value === undefined || value === '';

interface CellStyle {
  bold?: boolean;
  color?: string;
  bg?: string;
  size?: number;
  align?: 'left' | 'center';
}

function paint(cell: ExcelJS.Cell, { bold = false, color = INK, bg, size = 10, align = 'center' }: CellStyle = {}) {
  cell.font = { name: FONT, size, bold, color: { argb: color } };
  cell.alignment = { vertical: 'middle', horizontal: align, wrapText: true, indent: align === 'left' ? 1 : 0 };
  cell.border = border(LINE);
  if (bg) cell.fill = solid(bg);
}

function paintHeader(ws: ExcelJS.Worksheet, row: number, columns: number, height: number, size = 11) {
  ws.getRow(row).height = height;
  for (let c = 1; c <= columns; c++) {
    const cell = ws.getCell(row, c);
    paint(cell, { bold: true, color: WHITE, bg: NAVY, size });
    cell.border = border(WHITE);
  }
}

/** Colours the cells of `ref` where `formula` (written for its top-left cell) is true. */
function colourWhen(ws: ExcelJS.Worksheet, ref: string, formula: string, tint: Tint, { bold = false, fill = true } = {}) {
  const style: Partial<ExcelJS.Style> = { font: { color: { argb: tint.text }, ...(bold ? { bold } : {}) } };
  if (fill) style.fill = solid(tint.bg);
  // priority 0 = ExcelJS numbers the rules itself, in the order they were added.
  ws.addConditionalFormatting({ ref, rules: [{ type: 'expression', priority: 0, formulae: [formula], style }] });
}
const quoted = (text: string) => `"${text.replace(/"/g, '""')}"`;
const equals = (cell: string, text: string) => `${cell}=${quoted(text)}`;

interface PageOptions {
  tab: string;
  landscape?: boolean;
  /** Rows and columns that stay in place when scrolling. */
  freeze?: { rows: number; columns: number };
  /** true = may take several pages, with the header row on each. false = one page. */
  long?: boolean;
}

function setUpPage(ws: ExcelJS.Worksheet, { tab, landscape = false, freeze, long = false }: PageOptions) {
  ws.properties.tabColor = { argb: tab };
  ws.views = [
    freeze
      ? { state: 'frozen', xSplit: freeze.columns, ySplit: freeze.rows, showGridLines: false }
      : { state: 'normal', showGridLines: false },
  ];
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: landscape ? 'landscape' : 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: long ? 0 : 1,
    horizontalCentered: true,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.75, header: 0.3, footer: 0.3 },
    ...(long ? { printTitlesRow: '1:1' } : {}),
  };
  ws.headerFooter.oddFooter = '&C&8&A  ·  หน้า &P/&N';
}

/** Fits a column to its texts; the header may wrap, so it only counts a little. */
function fitWidth(rows: Rows, c: number, min: number, max = 42) {
  const body = Math.max(0, ...rows.slice(1).map((r) => textWidth(r[c - 1])));
  const header = Math.min(12, textWidth(rows[0][c - 1]));
  return Math.min(max, Math.max(min, Math.ceil(Math.max(body, header) * 1.15) + 3));
}

// ---------------------------------------------------------------------------
// One function per sheet
// ---------------------------------------------------------------------------

/** Fill for a value of the gender column, e.g. "ชาย", "ผู้หญิง", "Female". undefined = no colour. */
function genderFill(gender: string): string | undefined {
  if (/หญิง|^f/i.test(gender)) return FEMALE;
  if (/ชาย|^m/i.test(gender)) return MALE;
  return undefined;
}

/** Every column has a black frame. Men are blue, women pink, staff bold. */
function styleGroups(ws: ExcelJS.Worksheet, rows: Rows, people: Rows, { settings }: StyleHints) {
  const columns = rows[0].length;
  const headers = people[0].map(String);
  const nameAt = headers.indexOf(settings?.nameColumn ?? '');
  const roleAt = headers.indexOf(settings?.roleColumn ?? '');
  const genderAt = headers.indexOf(guessGenderColumn(headers));
  const rowOf = new Map(people.slice(1).map((row) => [String(row[nameAt] ?? ''), row]));
  const line = (argb: string) => ({ style: 'thin' as const, color: { argb } });

  rows.forEach((row, i) => {
    ws.getRow(i + 1).height = i === 0 ? 26 : 24;
    for (let c = 2; c <= columns; c++) {
      const cell = ws.getCell(i + 1, c);
      const person = i === 0 ? undefined : rowOf.get(String(row[c - 1]));
      const staff = !!person && !!settings?.staffRoles.includes(String(person[roleAt] ?? ''));
      paint(cell, { bold: i === 0 || staff, color: BLACK, size: i === 0 ? 13 : 12, bg: genderFill(String(person?.[genderAt] ?? '')) });
      cell.border = {
        left: line(BLACK),
        right: line(BLACK),
        top: line(i <= 1 ? BLACK : SOFT_LINE),
        bottom: line(i === 0 || i === rows.length - 1 ? BLACK : SOFT_LINE),
      };
    }
  });

  // The same fills again as rules that look the name up in "รายชื่อ", so they stay right when names
  // are moved in Excel. INDIRECT, because Google Sheets allows no other way to use another sheet here.
  if (nameAt >= 0 && genderAt >= 0 && rows.length > 1) {
    const column = (at: number) => `INDIRECT("'${SHEET_PEOPLE}'!$${colName(at + 1)}:$${colName(at + 1)}")`;
    for (const gender of new Set(people.slice(1).map((row) => String(row[genderAt] ?? '')))) {
      const bg = genderFill(gender);
      if (!bg) continue;
      const formula = `COUNTIFS(${column(nameAt)},B2,${column(genderAt)},${quoted(gender)})>0`;
      colourWhen(ws, `B2:${colName(columns)}${rows.length}`, formula, { bg, text: BLACK });
    }
  }
  ws.getColumn(1).width = 4;
  for (let c = 2; c <= columns; c++) ws.getColumn(c).width = fitWidth(rows, c, 17);
  setUpPage(ws, { tab: CIRCLE_NAME, landscape: true, freeze: { rows: 1, columns: 0 } });
}

/** Two tables with an empty row between them: days x groups, then projects x days. */
function styleRotation(ws: ExcelJS.Worksheet, rows: Rows, projects: string[]) {
  const gap = rows.findIndex((r) => r.every(isBlank));
  const filled = (row: Rows[number]) => row.findLastIndex((v) => !isBlank(v)) + 1;
  const lastDay = gap; // 1-based row number of the last day
  const second = gap + 2;
  const groups = filled(rows[0]);
  const days = filled(rows[second - 1]);

  paintHeader(ws, 1, groups, 32, 13);
  const lines = Math.max(1, ...projects.map((name) => Math.ceil((textWidth(name) * 1.15) / 16)));
  for (let r = 2; r <= lastDay; r++) {
    ws.getRow(r).height = 10 + 18 * lines;
    for (let c = 1; c <= groups; c++) paint(ws.getCell(r, c), c === 1 ? { bold: true, bg: LABEL } : {});
  }
  ws.getRow(gap + 1).height = 24;
  paintHeader(ws, second, days, 32);
  for (let r = second + 1; r <= rows.length; r++) {
    ws.getRow(r).height = 30;
    for (let c = 1; c <= days; c++) paint(ws.getCell(r, c), c === 1 ? { bold: true, align: 'left' } : { size: 11 });
  }

  projects.forEach((name, i) => {
    if (!name) return;
    const tint = PROJECT_TINTS[i % PROJECT_TINTS.length];
    if (groups > 1) colourWhen(ws, `B2:${colName(groups)}${lastDay}`, equals('B2', name), tint);
    colourWhen(ws, `A${second + 1}:${colName(days)}${rows.length}`, equals(`$A${second + 1}`, name), tint);
  });
  ws.getColumn(1).width = fitWidth([[''], ...projects.map((name) => [name])], 1, 31);
  for (let c = 2; c <= Math.max(groups, days); c++) ws.getColumn(c).width = 18;
  setUpPage(ws, { tab: 'FFC98A1B', landscape: true, freeze: { rows: 1, columns: 1 } });
}

/** Circles as cards with a thick frame: number (yellow), leader (pink), then the others. */
function styleNight(ws: ExcelJS.Worksheet, rows: Rows, plan: Plan, night: number) {
  const title = ws.getCell('B2');
  paint(title, { color: BLACK, bg: CIRCLE_NAME, size: 12 });
  title.border = {};

  const thick = { style: 'thick' as const, color: { argb: BLACK } };
  for (const { row, col, height } of nightCards(plan, night)) {
    for (let i = 0; i < height; i++) {
      const cell = ws.getCell(row + 1 + i, col + 1);
      paint(cell, { color: BLACK, size: 11, bg: [CIRCLE_NUMBER, CIRCLE_LEADER][i] });
      const inner = { style: 'thin' as const, color: { argb: i === 0 ? BLACK : LINE } };
      cell.border = { left: thick, right: thick, top: i === 0 ? thick : undefined, bottom: i === height - 1 ? thick : inner };
    }
  }
  rows.forEach((_, i) => (ws.getRow(i + 1).height = 22));
  ws.getColumn(1).width = 4;
  const widest = Math.max(17, ...rows[0].map((_, i) => fitWidth(rows, i + 1, 0)));
  for (let c = 2; c <= rows[0].length; c++) ws.getColumn(c).width = widest;
  setUpPage(ws, { tab: CIRCLE_NUMBER, landscape: true });
}

/** Colours the role column, one colour per staff role. */
function colourRoles(ws: ExcelJS.Worksheet, c: number, lastRow: number, staffRoles: string[]) {
  const col = colName(c);
  staffRoles.forEach((role, i) =>
    colourWhen(ws, `${col}2:${col}${lastRow}`, equals(`$${col}2`, role), ROLE_TINTS[i % ROLE_TINTS.length]),
  );
}

function styleSummary(ws: ExcelJS.Worksheet, rows: Rows, hints: StyleHints) {
  const columns = rows[0].length;
  paintHeader(ws, 1, columns, 32);
  for (let r = 2; r <= rows.length; r++) {
    ws.getRow(r).height = 21;
    for (let c = 1; c <= columns; c++) paint(ws.getCell(r, c), { bold: c === 1 });
  }
  for (let c = 1; c <= columns; c++) ws.getColumn(c).width = fitWidth(rows, c, 11);
  const roleColumn = hints.settings?.roleColumn;
  if (roleColumn) colourRoles(ws, rows[0].indexOf(roleColumn) + 1, rows.length, hints.settings!.staffRoles);
  rows[0].forEach((header, i) => {
    if (!NIGHT_HEADER.test(String(header))) return;
    const col = colName(i + 1);
    colourWhen(ws, `${col}2:${col}${rows.length}`, `RIGHT(${col}2,1)="★"`, AMBER, { bold: true });
  });
  setUpPage(ws, { tab: RAW_TAB, freeze: { rows: 1, columns: 1 }, long: true });
}

function stylePeople(ws: ExcelJS.Worksheet, rows: Rows, { settings, group, rotation }: StyleHints) {
  const headers = rows[0].map(String);
  const body = rows.slice(1);
  const projects = rotation?.projects.map((p) => p.name) ?? [];
  const nameAt = headers.indexOf(settings?.nameColumn ?? '');
  const houseAt = headers.indexOf(group?.houseColumn ?? '');

  paintHeader(ws, 1, headers.length, 36);
  body.forEach((_, i) => (ws.getRow(i + 2).height = 21));

  headers.forEach((header, i) => {
    const c = i + 1;
    const values = body.map((row) => String(row[i] ?? ''));
    const column = ws.getColumn(c);
    const ref = `${colName(c)}2:${colName(c)}${rows.length}`;
    const first = `${colName(c)}2`;
    // Long texts are easier to read from the left; short ones look better centred.
    const align = i !== nameAt && Math.max(...values.map(textWidth)) > 14 ? 'left' : 'center';
    for (let r = 2; r <= rows.length; r++) paint(ws.getCell(r, c), { bold: i === nameAt || i === houseAt, align });
    column.width = fitWidth(rows, c, 9) + 2; // room for the filter button

    if (UNNAMED_COLUMN.test(header) && values.every(isBlank)) {
      // Left-over empty columns: folded away, opened with the + button above the sheet.
      column.outlineLevel = 1;
      column.hidden = true;
      return;
    }
    if (settings && header === settings.roleColumn) colourRoles(ws, c, rows.length, settings.staffRoles);
    const skill = group?.skills.find((s) => s.column === header);
    for (const [word, level] of Object.entries(skill?.levels ?? {})) {
      if (word && level === 0) colourWhen(ws, ref, equals(first, word), RED);
      else if (word && level === skillMax(skill!)) colourWhen(ws, ref, equals(first, word), GREEN);
    }
    if (header.includes('ใหม่')) colourWhen(ws, ref, equals(first, 'ใหม่'), AMBER);
    projects.forEach((name, p) => {
      if (name && values.includes(name)) {
        colourWhen(ws, ref, equals(first, name), PROJECT_TINTS[p % PROJECT_TINTS.length], { fill: false });
      }
    });
  });

  ws.autoFilter = `A1:${colName(headers.length)}${rows.length}`;
  // Keep the names in view when scrolling sideways, unless that would fill the screen.
  setUpPage(ws, {
    tab: RAW_TAB,
    landscape: true,
    freeze: { rows: 1, columns: nameAt >= 0 && nameAt < 4 ? nameAt + 1 : 0 },
    long: true,
  });
}

function styleForbidden(ws: ExcelJS.Worksheet, rows: Rows) {
  paintHeader(ws, 1, 2, 30);
  for (let r = 2; r <= rows.length; r++) {
    ws.getRow(r).height = 24;
    for (let c = 1; c <= 2; c++) paint(ws.getCell(r, c), { size: 11 });
  }
  for (let c = 1; c <= 2; c++) ws.getColumn(c).width = fitWidth(rows, c, 22);
  setUpPage(ws, { tab: RAW_TAB, freeze: { rows: 1, columns: 0 }, long: true });
}

function styleSettings(ws: ExcelJS.Worksheet) {
  ws.properties.tabColor = { argb: RAW_TAB };
  ws.getColumn(1).width = 80;
  ws.getRow(1).height = 26;
  ws.getCell('A1').font = { name: FONT, size: 11, bold: true, color: { argb: RED.text } };
  ws.getCell('A1').alignment = { vertical: 'middle' };
  ws.getCell('A2').font = { name: 'Consolas', size: 9, color: { argb: MUTED } };
  ws.getCell('A2').alignment = { vertical: 'top', horizontal: 'fill' }; // cut off at the edge of the column
}

// ---------------------------------------------------------------------------

/** The same sheets and cells as `source`, styled, as the bytes of an .xlsx file. */
export async function styledWorkbookBytes(source: XLSX.WorkBook, hints: StyleHints): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const cellsOf = (name: string): Rows => XLSX.utils.sheet_to_json(source.Sheets[name], { header: 1, defval: '' });
  const people = cellsOf(SHEET_PEOPLE);
  for (const name of source.SheetNames) {
    const rows = cellsOf(name);
    const ws = wb.addWorksheet(name);
    rows.forEach((row, r) =>
      row.forEach((value, c) => {
        if (typeof value === 'string' && value.length > MAX_CELL_TEXT) {
          throw new Error(`ข้อความในชีต "${name}" ยาวเกินกว่าที่ Excel รับได้`);
        }
        if (!isBlank(value)) ws.getCell(r + 1, c + 1).value = value;
      }),
    );
    const night = name.match(NIGHT_HEADER);
    if (name === SHEET_GROUPS) styleGroups(ws, rows, people, hints);
    else if (name === SHEET_ROTATION) styleRotation(ws, rows, hints.rotation?.projects.map((p) => p.name) ?? []);
    else if (name === SHEET_SUMMARY) styleSummary(ws, rows, hints);
    else if (name === SHEET_FORBIDDEN) styleForbidden(ws, rows);
    else if (name === SHEET_SETTINGS) styleSettings(ws);
    else if (!night) stylePeople(ws, rows, hints);
    else if (hints.plan) styleNight(ws, rows, hints.plan, Number(night[1]) - 1);
  }
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
