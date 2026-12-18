/**
 * Reading and writing Excel files (SheetJS).
 *
 * Input file:
 *   - "รายชื่อ" sheet (or "database", or else the first sheet): row 1 = headers, one person per row.
 *   - "คู่ต้องห้าม" sheet (optional): each row = names that must not share a circle.
 *     Two or more cells per row, or one cell with names separated by commas.
 *   - "การตั้งค่า" sheet (optional): settings saved by this app.
 *   - "สรุปรายคน" sheet (optional): a saved result, so it can be edited again.
 *     Circles made elsewhere: columns "คืนที่ 1", "คืนที่ 2", ... with circle numbers in the people sheet.
 *   - "ตารางเวียนโครง" sheet (optional): a saved rotation table (days x groups).
 *   - "สรุปกลุ่ม" sheet (optional): one column per group, names below. Groups are saved in the house
 *     column of "รายชื่อ"; names moved in this sheet in Excel are read too (see mergeHouseEdits).
 *
 * Output file = all of the above + one sheet per night ("คืนที่ 1", ...).
 *   - Pages to look at and print: "สรุปกลุ่ม", "คืนที่ 1", ... They may look any way we like.
 *   - Raw data this app reads back: "รายชื่อ" (groups, in the house column), "สรุปรายคน" (circles),
 *     "ตารางเวียนโครง", "คู่ต้องห้าม", "การตั้งค่า".
 * buildWorkbook decides the cells; excelStyle.ts adds the colours and layout when downloading.
 */
import * as XLSX from 'xlsx';
import { CIRCLE_TITLE } from './config';
import { guessHouseColumn, guessNameColumn } from './defaults';
import { isStaffPerson } from './problem';
import type {
  GroupPlan,
  GroupSettings,
  Person,
  Plan,
  RotationPlan,
  RotationSettings,
  Settings,
} from './types';

export const SHEET_PEOPLE = 'รายชื่อ';
export const SHEET_FORBIDDEN = 'คู่ต้องห้าม';
export const SHEET_SETTINGS = 'การตั้งค่า';
export const SHEET_SUMMARY = 'สรุปรายคน';
export const SHEET_GROUPS = 'สรุปกลุ่ม';
export const SHEET_ROTATION = 'ตารางเวียนโครง';
const LEGACY_PEOPLE = 'database'; // sheet name used by the original group-randomizer
const NIGHT_SHEET = (d: number) => `คืนที่ ${d + 1}`;
export const NIGHT_HEADER = /^คืนที่\s*(\d+)$/;
const DAY_LABEL = /^วันที่\s*(\d+)$/;
const LEADER_MARK = '★';
const RESERVED = new Set([SHEET_FORBIDDEN, SHEET_SETTINGS, SHEET_SUMMARY, SHEET_GROUPS, SHEET_ROTATION]);

export interface LoadedFile {
  headers: string[];
  rows: string[][];
  settings?: Partial<Settings>;
  group?: GroupSettings;
  rotation?: RotationSettings;
  /** Saved rotation table by name: rotationTable[day][group name] = project name. */
  rotationTable?: Record<string, string>[];
  forbiddenPairs: [string, string][];
  /** The "สรุปกลุ่ม" sheet: group names, and the group of each name in it. */
  groupsTable?: GroupsTable;
  /** Group of each person when this app wrote the file, to see which sheet was edited in Excel. */
  exportedHouses?: Record<string, string>;
  /** Saved result from the "สรุปรายคน" sheet, by name. */
  saved?: SavedCircles;
  /** Circles read from "คืนที่ …" columns of the people sheet (left out of headers and rows). */
  nightColumns?: NightColumn[];
}

export interface SavedCircles {
  nights: number;
  byName: Map<string, { circle: number | null; leader: boolean }[]>;
}

/** One column of circle numbers: cells[i] belongs to person i of the sheet it came from. */
interface NightColumn {
  night: number;
  cells: string[];
}

/** Groups read from a file: group names in order, and name → group name. */
export interface GroupsTable {
  groupNames: string[];
  houses: Map<string, string>;
}

/** Saved in the settings sheet next to the circle settings. */
interface SavedExtras {
  group?: GroupSettings;
  rotation?: RotationSettings;
  houses?: Record<string, string>;
}

const STAFF_MARK = /\s*\(สตาฟ\)\s*$/;
const COUNT_ROW = 'จำนวนคน'; // in files from older versions

/**
 * A "สรุปกลุ่ม"-style table: a row of group names, and people's names below each one.
 * That row is the first one holding names from `known` (the saved groups), so titles may be added
 * above it; without a match it is the first row that is not empty.
 * The first column is skipped when its first cell is empty (older versions wrote row numbers there).
 */
function readGroupsSheet(rows: string[][], known: string[] = []): GroupsTable {
  const matches = (row: string[]) => known.filter((name) => row.includes(name)).length;
  const match = known.length > 0 ? rows.findIndex((row) => matches(row) >= Math.min(2, known.length)) : -1;
  const start = match >= 0 ? match : rows.findIndex((row) => row.some((c) => c !== ''));
  const [head = [], ...body] = start >= 0 ? rows.slice(start) : [];
  const first = head[0] === '' ? 1 : 0;
  const columns = head.map((name, i) => ({ name, i })).filter(({ name, i }) => i >= first && name !== '');
  const houses = new Map<string, string>();
  for (const row of body) {
    if (row[0] === COUNT_ROW) continue;
    for (const { name, i } of columns) {
      const person = (row[i] ?? '').replace(STAFF_MARK, '').trim();
      if (person && !/^\d+$/.test(person)) houses.set(person, name);
    }
  }
  return { groupNames: columns.map((c) => c.name), houses };
}

/** Header of a circle column in a people sheet made by hand, e.g. "คืนที่ 1", "คืน 1", "วงคืนที่ 1". */
const NIGHT_COLUMN = /^(?:วง\s*)?(?:คืน(?:ที่)?|night)\s*(\d+)$/i;
/** "3", "3 ★", "วง 3", "วงที่ 3" or one letter: "A", "วง ก". */
const CIRCLE_NUMBER = /^(?:วง(?:ที่)?\s*)?(\d+)/;
const CIRCLE_LETTER = /^(?:วง(?:ที่)?\s*)?([a-zก-ฮ])$/i;

/** Number of the circle in a cell, or null when the cell is empty or holds something else. */
function circleNumber(text: string): number | null {
  const label = text.replace(LEADER_MARK, '').trim();
  const digits = label.match(CIRCLE_NUMBER);
  if (digits) return Number(digits[1]) || null;
  return label.match(CIRCLE_LETTER)?.[1].toUpperCase().charCodeAt(0) ?? null; // only the order matters
}

/** The circles of `names` from one column per night, or undefined when there are none. */
export function circlesFromColumns(names: string[], columns: NightColumn[]): SavedCircles | undefined {
  if (columns.length === 0) return undefined;
  const nights = Math.max(...columns.map((c) => c.night)) + 1;
  const byName: SavedCircles['byName'] = new Map();
  names.forEach((name, i) => {
    if (!name) return;
    const cells = Array.from({ length: nights }, () => ({ circle: null as number | null, leader: false }));
    for (const { night, cells: column } of columns) {
      const text = column[i] ?? '';
      cells[night] = { circle: circleNumber(text), leader: text.includes(LEADER_MARK) };
    }
    byName.set(name, cells);
  });
  return { nights, byName };
}

/** Circle columns of a people sheet. A "คืนที่ 1" column with other words in it (e.g. มา/ไม่มา) is not one. */
function findNightColumns(headers: string[], rows: string[][]): (NightColumn & { index: number })[] {
  return headers.flatMap((header, index) => {
    const night = Number(header.match(NIGHT_COLUMN)?.[1] ?? 0) - 1;
    const cells = rows.map((r) => r[index]);
    const filled = cells.filter((c) => c !== '' && c !== '-');
    if (night < 0 || filled.length === 0 || filled.some((c) => circleNumber(c) === null)) return [];
    return [{ night, cells, index }];
  });
}

function sheetRows(ws: XLSX.WorkSheet): string[][] {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '' });
  return rows.map((r) => r.map((c) => String(c ?? '').trim()));
}

export function readWorkbook(data: ArrayBuffer): LoadedFile {
  const wb = XLSX.read(data, { type: 'array' });
  const peopleSheet =
    wb.SheetNames.find((s) => s === SHEET_PEOPLE) ??
    wb.SheetNames.find((s) => s === LEGACY_PEOPLE) ??
    wb.SheetNames.find((s) => !RESERVED.has(s) && !NIGHT_HEADER.test(s));
  if (!peopleSheet) throw new Error(`ไม่พบชีตรายชื่อ (ตั้งชื่อชีตว่า "${SHEET_PEOPLE}")`);

  const all = sheetRows(wb.Sheets[peopleSheet]).filter((r) => r.some((c) => c !== ''));
  if (all.length < 2) throw new Error(`ชีต "${peopleSheet}" ต้องมีหัวคอลัมน์ในแถวแรก และมีรายชื่ออย่างน้อย 1 แถว`);

  // Headers: fill blanks, make duplicates unique.
  const width = Math.max(...all.map((r) => r.length));
  const seen = new Map<string, number>();
  let headers = Array.from({ length: width }, (_, i) => {
    let h = all[0][i] || `คอลัมน์ ${XLSX.utils.encode_col(i)}`;
    const k = seen.get(h) ?? 0;
    seen.set(h, k + 1);
    if (k > 0) h = `${h} (${k + 1})`;
    return h;
  });
  let rows = all.slice(1).map((r) => headers.map((_, i) => r[i] ?? ''));

  let settings: Partial<Settings> | undefined;
  let group: GroupSettings | undefined;
  let rotation: RotationSettings | undefined;
  let exportedHouses: Record<string, string> | undefined;
  if (wb.Sheets[SHEET_SETTINGS]) {
    const cell = sheetRows(wb.Sheets[SHEET_SETTINGS])[1]?.[0];
    try {
      if (cell) ({ group, rotation, houses: exportedHouses, ...settings } = JSON.parse(cell) as Partial<Settings> & SavedExtras);
    } catch {
      throw new Error(`ชีต "${SHEET_SETTINGS}" ถูกแก้ไขจนอ่านไม่ได้ ลบชีตนี้ทิ้งแล้วอัปโหลดใหม่ได้`);
    }
  }

  const forbiddenPairs: [string, string][] = [];
  if (wb.Sheets[SHEET_FORBIDDEN]) {
    for (const row of sheetRows(wb.Sheets[SHEET_FORBIDDEN])) {
      const names = row.flatMap((c) => c.split(',')).map((s) => s.trim()).filter(Boolean);
      if (names[0] === 'คนที่ 1') continue; // header row written by this app
      for (let i = 0; i < names.length; i++) {
        for (let j = i + 1; j < names.length; j++) forbiddenPairs.push([names[i], names[j]]);
      }
    }
  }

  let saved: LoadedFile['saved'];
  if (wb.Sheets[SHEET_SUMMARY]) {
    const summary = sheetRows(wb.Sheets[SHEET_SUMMARY]);
    const head = summary[0] ?? [];
    const body = summary.slice(1);
    const columns = head.flatMap((h, i) => {
      const m = h.match(NIGHT_HEADER);
      return m ? [{ night: Number(m[1]) - 1, cells: body.map((row) => row[i] ?? '') }] : [];
    });
    saved = circlesFromColumns(body.map((row) => row[0]), columns);
  }

  let nightColumns: LoadedFile['nightColumns'];
  if (!saved) {
    const found = findNightColumns(headers, rows);
    if (found.length > 0) {
      nightColumns = found;
      const keep = headers.map((_, i) => !found.some((c) => c.index === i));
      headers = headers.filter((_, i) => keep[i]);
      rows = rows.map((r) => r.filter((_, i) => keep[i]));
    }
  }

  let rotationTable: LoadedFile['rotationTable'];
  if (wb.Sheets[SHEET_ROTATION]) {
    const [head = [], ...body] = sheetRows(wb.Sheets[SHEET_ROTATION]);
    rotationTable = [];
    for (const row of body) {
      const day = row[0]?.match(DAY_LABEL);
      if (!day) continue; // blank row or the second, print-only table
      rotationTable[Number(day[1]) - 1] = Object.fromEntries(head.slice(1).map((name, i) => [name, row[i + 1] ?? '']));
    }
  }

  const groupsTable = wb.Sheets[SHEET_GROUPS]
    ? readGroupsSheet(sheetRows(wb.Sheets[SHEET_GROUPS]), group?.groupNames)
    : undefined;

  return {
    headers, rows, settings, group, rotation, rotationTable, forbiddenPairs, saved, nightColumns, groupsTable, exportedHouses,
  };
}

function savedGroupNames(wb: XLSX.WorkBook): string[] {
  try {
    return (JSON.parse(sheetRows(wb.Sheets[SHEET_SETTINGS])[1][0]) as SavedExtras).group?.groupNames ?? [];
  } catch {
    return []; // no settings sheet, or not ours
  }
}

/**
 * Only the groups of a file, for "นำเข้ากลุ่ม": its "สรุปกลุ่ม" sheet, or else the name and
 * house (บ้าน/กลุ่ม) columns of its people sheet. Throws a Thai message when there are none.
 */
export function readGroupFile(data: ArrayBuffer): GroupsTable {
  const wb = XLSX.read(data, { type: 'array' });
  if (wb.Sheets[SHEET_GROUPS]) {
    const table = readGroupsSheet(sheetRows(wb.Sheets[SHEET_GROUPS]), savedGroupNames(wb));
    if (table.houses.size > 0) return table;
  }
  const { headers, rows } = readWorkbook(data);
  const name = headers.indexOf(guessNameColumn(headers));
  const house = headers.indexOf(guessHouseColumn(headers));
  if (name < 0 || house < 0) {
    throw new Error(`ไฟล์นี้ไม่มีกลุ่ม ต้องมีชีต "${SHEET_GROUPS}" หรือคอลัมน์ชื่อกับคอลัมน์บ้าน/กลุ่ม`);
  }
  const houses = new Map(rows.filter((r) => r[name] && r[house]).map((r) => [r[name], r[house]]));
  if (houses.size === 0) throw new Error('ในไฟล์นี้ยังไม่มีใครมีกลุ่ม (คอลัมน์บ้าน/กลุ่มว่าง)');
  return { groupNames: [], houses };
}

/**
 * Groups can be changed in Excel in two places: the house column of "รายชื่อ", or by moving names
 * in "สรุปกลุ่ม". Per person, the place that differs from what this app wrote wins. Without that
 * record (an old or hand-made file), "สรุปกลุ่ม" wins.
 */
export function mergeHouseEdits(
  headers: string[],
  rows: string[][],
  nameColumn: string,
  houseColumn: string,
  table: GroupsTable,
  exported?: Record<string, string>,
): string[][] {
  const n = headers.indexOf(nameColumn);
  const h = headers.indexOf(houseColumn);
  if (n < 0 || h < 0) return rows;
  return rows.map((row) => {
    const name = row[n].trim();
    const fromTable = table.houses.get(name);
    const inColumn = row[h].trim();
    if (fromTable === undefined || fromTable === inColumn) return row;
    const before = exported?.[name];
    if (before !== undefined && inColumn !== before) return row; // changed in the house column
    const copy = [...row];
    copy[h] = fromTable;
    return copy;
  });
}

/** Builds Person objects. Throws a Thai error message when names are missing or repeated. */
export function buildPeople(headers: string[], rows: string[][], nameColumn: string): Person[] {
  const nameIdx = Math.max(0, headers.indexOf(nameColumn));
  const people: Person[] = [];
  const dup = new Set<string>();
  const seen = new Set<string>();
  for (const row of rows) {
    const name = row[nameIdx];
    if (!name) continue;
    if (seen.has(name)) dup.add(name);
    seen.add(name);
    const attrs: Record<string, string> = {};
    headers.forEach((h, i) => (attrs[h] = row[i] ?? ''));
    people.push({ id: people.length, name, attrs });
  }
  if (dup.size > 0) {
    throw new Error(`มีชื่อซ้ำกัน: ${[...dup].join(', ')} — แก้ให้ไม่ซ้ำก่อน (เช่น เติมนามสกุลหรือเลข)`);
  }
  if (people.length === 0) throw new Error(`ไม่พบรายชื่อในคอลัมน์ "${nameColumn}"`);
  return people;
}

/**
 * Rebuilds a Plan from saved circles, or null when a night has no circles at all.
 * People without a circle are left out: see placeMissing.
 */
export function planFromSaved(people: Person[], saved: SavedCircles): Plan | null {
  const circles: number[][][] = [];
  const leaders: (number | null)[][] = [];
  for (let d = 0; d < saved.nights; d++) {
    const byCircle = new Map<number, number[]>();
    const leaderOf = new Map<number, number>();
    for (const p of people) {
      const cell = saved.byName.get(p.name)?.[d];
      if (!cell || cell.circle === null) continue;
      if (!byCircle.has(cell.circle)) byCircle.set(cell.circle, []);
      byCircle.get(cell.circle)!.push(p.id);
      if (cell.leader && !leaderOf.has(cell.circle)) leaderOf.set(cell.circle, p.id);
    }
    const numbers = [...byCircle.keys()].sort((a, b) => a - b);
    if (numbers.length === 0) return null;
    circles.push(numbers.map((k) => byCircle.get(k)!));
    leaders.push(numbers.map((k) => leaderOf.get(k) ?? null));
  }
  return { circles, leaders };
}

/**
 * A plan needs everyone in a circle every night. People who are not (added to the list later, or
 * an empty cell) go to the smallest circle of that night; `placed` says who and where.
 */
export function placeMissing(people: Person[], plan: Plan): { plan: Plan; placed: { name: string; night: number; circle: number }[] } {
  const placed: { name: string; night: number; circle: number }[] = [];
  const circles = plan.circles.map((day, night) => {
    const next = day.map((c) => [...c]);
    const seated = new Set(day.flat());
    for (const p of people) {
      if (seated.has(p.id)) continue;
      const circle = next.reduce((best, c, g) => (c.length < next[best].length ? g : best), 0);
      next[circle].push(p.id);
      placed.push({ name: p.name, night, circle });
    }
    return next;
  });
  return { plan: { ...plan, circles }, placed };
}

/** Rebuilds the rotation table from the saved sheet. Unknown names become empty cells. */
export function rotationFromSaved(
  table: NonNullable<LoadedFile['rotationTable']>,
  rotation: RotationSettings,
  groupNames: string[],
): RotationPlan {
  const idOf = new Map(rotation.projects.map((p) => [p.name, p.id]));
  return Array.from({ length: rotation.days }, (_, d) =>
    groupNames.map((name) => idOf.get(table[d]?.[name] ?? '') ?? null),
  );
}

const CARDS_PER_ROW = 4;

/** One circle on a "คืนที่ …" sheet: its number on top, then the leader, then everyone else. */
export interface CircleCard {
  /** Top cell, 0-based. */
  row: number;
  col: number;
  /** Rows of the card. The same for all cards of a night. */
  height: number;
  leader: number | null;
  others: number[];
}

/** Places the circles of one night as cards, below a title in B2, with empty cells between them. */
export function nightCards(plan: Plan, night: number): CircleCard[] {
  const circles = plan.circles[night].map((circle, g) => {
    const leader = plan.leaders[night]?.[g] ?? null;
    return { leader, others: circle.filter((id) => id !== leader) };
  });
  const height = 2 + Math.max(...circles.map((c) => c.others.length));
  return circles.map((c, g) => ({
    ...c,
    height,
    row: 3 + Math.floor(g / CARDS_PER_ROW) * (height + 2),
    col: 1 + (g % CARDS_PER_ROW) * 2,
  }));
}

export interface GroupExport {
  group: GroupSettings;
  groupPlan: GroupPlan | null;
  rotation: RotationSettings;
  rotationPlan: RotationPlan | null;
}

/** `people` must already have the house column filled in (see applyGroups). */
export function buildWorkbook(
  headers: string[],
  people: Person[],
  settings: Settings,
  plan: Plan | null,
  extra?: GroupExport,
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const sheet = (rows: (string | number)[][], widths: number[]) => {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = widths.map((wch) => ({ wch }));
    return ws;
  };

  if (extra?.groupPlan) {
    const { group, groupPlan } = extra;
    const staffFirst = groupPlan.map((ids) =>
      [...ids].sort((a, b) => Number(isStaffPerson(people[b], settings)) - Number(isStaffPerson(people[a], settings)) || a - b),
    );
    const longest = Math.max(...groupPlan.map((ids) => ids.length));
    const rows = [
      ['', ...group.groupNames],
      ...Array.from({ length: longest }, (_, i) => ['', ...staffFirst.map((ids) => people[ids[i]]?.name ?? '')]),
    ];
    XLSX.utils.book_append_sheet(wb, sheet(rows, [4, ...group.groupNames.map(() => 18)]), SHEET_GROUPS);
  }

  if (extra?.rotationPlan) {
    const { rotation, rotationPlan, group } = extra;
    const nameOf = new Map(rotation.projects.map((p) => [p.id, p.name]));
    const rows: string[][] = [
      ['วัน', ...group.groupNames],
      ...rotationPlan.map((day, d) => [`วันที่ ${d + 1}`, ...day.map((id) => (id ? (nameOf.get(id) ?? '') : ''))]),
      [],
      ['โครง (ไว้ดู แก้ที่ตารางบน)', ...rotationPlan.map((_, d) => `วันที่ ${d + 1}`)],
      ...rotation.projects.map((p) => [
        p.name,
        ...rotationPlan.map((day) => group.groupNames.filter((_, g) => day[g] === p.id).join(', ')),
      ]),
    ];
    const columns = Math.max(group.groupNames.length, rotationPlan.length);
    XLSX.utils.book_append_sheet(wb, sheet(rows, [24, ...Array(columns).fill(18)]), SHEET_ROTATION);
  }

  if (plan) {
    plan.circles.forEach((_, d) => {
      const cards = nightCards(plan, d);
      const last = cards[cards.length - 1];
      const rows: (string | number)[][] = Array.from({ length: last.row + last.height }, () =>
        Array(CARDS_PER_ROW * 2).fill(''),
      );
      rows[1][1] = `${CIRCLE_TITLE} ${d + 1}`;
      cards.forEach(({ row, col, leader, others }, g) => {
        rows[row][col] = g + 1;
        [leader, ...others].forEach((id, i) => {
          rows[row + 1 + i][col] = id === null ? '' : people[id].name;
        });
      });
      XLSX.utils.book_append_sheet(wb, sheet(rows, [4, ...Array(CARDS_PER_ROW * 2 - 1).fill(17)]), NIGHT_SHEET(d));
    });

    const where = people.map(() => plan.circles.map(() => ''));
    const led = people.map(() => 0);
    plan.circles.forEach((day, d) =>
      day.forEach((circle, g) =>
        circle.forEach((p) => {
          const isLeader = plan.leaders[d]?.[g] === p;
          where[p][d] = isLeader ? `${g + 1} ${LEADER_MARK}` : `${g + 1}`;
          if (isLeader) led[p]++;
        }),
      ),
    );
    const roleHeader = settings.roleColumn ? [settings.roleColumn] : [];
    const rows: (string | number)[][] = [
      ['ชื่อ', ...roleHeader, ...plan.circles.map((_, d) => NIGHT_SHEET(d)), 'นำวง (ครั้ง)'],
      ...people.map((p) => [
        p.name,
        ...(settings.roleColumn ? [p.attrs[settings.roleColumn] ?? ''] : []),
        ...where[p.id],
        led[p.id],
      ]),
    ];
    XLSX.utils.book_append_sheet(
      wb,
      sheet(rows, [18, ...roleHeader.map(() => 12), ...plan.circles.map(() => 10), 12]),
      SHEET_SUMMARY,
    );
  }

  XLSX.utils.book_append_sheet(
    wb,
    sheet([headers, ...people.map((p) => headers.map((h) => p.attrs[h] ?? ''))], headers.map(() => 16)),
    SHEET_PEOPLE,
  );
  XLSX.utils.book_append_sheet(
    wb,
    sheet([['คนที่ 1', 'คนที่ 2'], ...settings.forbiddenPairs], [18, 18]),
    SHEET_FORBIDDEN,
  );
  const { forbiddenPairs: _omit, ...rest } = settings;
  void _omit;
  const houses = extra?.groupPlan
    ? Object.fromEntries(extra.groupPlan.flatMap((ids, g) => ids.map((id) => [people[id].name, extra.group.groupNames[g]])))
    : undefined;
  XLSX.utils.book_append_sheet(
    wb,
    sheet([['การตั้งค่าของโปรแกรมจัดวง — ห้ามแก้ไขชีตนี้ด้วยมือ'], [JSON.stringify({ ...rest, group: extra?.group, rotation: extra?.rotation, houses })]], [80]),
    SHEET_SETTINGS,
  );
  return wb;
}

/** Sample input file: people + forbidden pairs sheet, no settings. */
export function buildSampleWorkbook(headers: string[], rows: string[][]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const people = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  people['!cols'] = headers.map(() => ({ wch: 16 }));
  XLSX.utils.book_append_sheet(wb, people, SHEET_PEOPLE);
  const pairs = XLSX.utils.aoa_to_sheet([['คนที่ 1', 'คนที่ 2'], [rows[0][0], rows[1][0]]]);
  pairs['!cols'] = [{ wch: 18 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(wb, pairs, SHEET_FORBIDDEN);
  return wb;
}

/** What the styling needs to know about the sheets. Without it only the general layout is applied. */
export interface StyleHints {
  settings?: Settings;
  group?: GroupSettings;
  rotation?: RotationSettings;
  plan?: Plan | null;
}

/**
 * Downloads the workbook with colours and layout. If the styling fails (e.g. the page was left open
 * and its code can no longer be loaded), downloads the plain file instead, so no work is lost.
 * Returns whether the file is styled.
 */
export async function downloadWorkbook(wb: XLSX.WorkBook, filename: string, hints: StyleHints = {}): Promise<boolean> {
  let bytes: ArrayBuffer;
  try {
    const { styledWorkbookBytes } = await import('./excelStyle');
    bytes = await styledWorkbookBytes(wb, hints);
  } catch (e) {
    console.error('Styling the Excel file failed, downloading it without styles.', e);
    XLSX.writeFile(wb, filename, { compression: true });
    return false;
  }
  const url = URL.createObjectURL(
    new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
