import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { defaultNightRules, groupSettingsFor, resizeGroupNames, rotationSettingsFor, settingsForSheet } from './defaults';
import { buildPeople, buildSampleWorkbook, buildWorkbook, planFromSaved, readGroupFile, readWorkbook } from './excel';
import { styledWorkbookBytes } from './excelStyle';
import { applyGroups } from './groups';
import { SAMPLE_FORBIDDEN, SAMPLE_HEADERS, sampleRows } from './sample';
import type { Plan } from './types';

const plainBytes = (wb: XLSX.WorkBook) => XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

/** A full file: groups, rotation, two nights. Nobody is placed well; only the file matters here. */
function fullCamp(headers = SAMPLE_HEADERS, rows = sampleRows(), groupNames = resizeGroupNames([], 5)) {
  const people = buildPeople(headers, rows, 'ชื่อ');
  const settings = settingsForSheet(headers, people, { forbiddenPairs: SAMPLE_FORBIDDEN, nights: 2 });
  settings.nightRules = defaultNightRules(2);
  const group = { ...groupSettingsFor(headers, people, settings), groupNames };
  const members = people.filter((p) => p.attrs['บทบาท'] !== 'สตาฟโครง').map((p) => p.id);
  const groupPlan = groupNames.map((_, g) => members.filter((_, i) => i % groupNames.length === g));
  const rotation = rotationSettingsFor(headers, people, settings, group);
  const rotationPlan = Array.from({ length: rotation.days }, (_, d) =>
    groupNames.map((_, g) => (d === 0 && g === 0 ? null : rotation.projects[(d + g) % rotation.projects.length].id)),
  );
  const night = (shift: number) =>
    Array.from({ length: 12 }, (_, c) => people.map((p) => p.id).filter((id) => (id + shift * Math.floor(id / 12)) % 12 === c));
  const circles = [night(0), night(1)];
  const plan: Plan = { circles, leaders: circles.map((day) => day.map((circle, c) => (c === 3 ? null : circle[0]))) };
  const housed = applyGroups(people, group, groupPlan);
  const wb = buildWorkbook(headers, housed, settings, plan, { group, groupPlan, rotation, rotationPlan });
  return { people, plan, wb, hints: { settings, group, rotation, plan } };
}

async function open(bytes: ArrayBuffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes);
  return wb;
}

describe('styled download', () => {
  it('uploads back exactly like the plain file', async () => {
    const { people, plan, wb, hints } = fullCamp();
    const styled = await styledWorkbookBytes(wb, hints);
    const loaded = readWorkbook(styled);
    expect(loaded).toEqual(readWorkbook(plainBytes(wb)));
    expect(readGroupFile(styled)).toEqual(readGroupFile(plainBytes(wb)));
    // ...and the parts are really there, not missing from both.
    expect(loaded.rows.length).toBe(50);
    expect(loaded.groupsTable!.houses.size).toBe(40);
    expect(loaded.rotationTable!.length).toBe(hints.rotation.days);
    expect(loaded.forbiddenPairs).toEqual(SAMPLE_FORBIDDEN);
    expect(planFromSaved(people, loaded.saved!)!.leaders).toEqual(plan.leaders);
  });

  it('keeps unusual texts, and empty columns without a header', async () => {
    const headers = [...SAMPLE_HEADERS, 'คอลัมน์ K', 'คอลัมน์ L'];
    const rows = sampleRows().map((r) => [...r, '', '']);
    rows[0][3] = '=1+1';
    rows[1][3] = 'โครง "พิเศษ" & <ใหม่>';
    rows[2][6] = '007';
    rows[45][3] = 'โครง "พิเศษ" & <ใหม่>';
    const { wb, hints } = fullCamp(headers, rows, ['1', '2', '3']);
    const styled = await styledWorkbookBytes(wb, hints);
    const loaded = readWorkbook(styled);
    expect(loaded).toEqual(readWorkbook(plainBytes(wb)));
    expect(loaded.headers).toEqual(headers);
    expect([loaded.rows[0][3], loaded.rows[1][3], loaded.rows[2][6]]).toEqual(['=1+1', 'โครง "พิเศษ" & <ใหม่>', '007']);
    const people = (await open(styled)).getWorksheet('รายชื่อ')!;
    expect([10, 11, 12].map((c) => !!people.getColumn(c).hidden)).toEqual([false, true, true]);
  });

  it('works for the sample file, and for a list without groups or circles', async () => {
    const sample = buildSampleWorkbook(SAMPLE_HEADERS, sampleRows());
    expect(readWorkbook(await styledWorkbookBytes(sample, {}))).toEqual(readWorkbook(plainBytes(sample)));
    const { people, hints } = fullCamp();
    const bare = buildWorkbook(SAMPLE_HEADERS, people, { ...hints.settings, forbiddenPairs: [] }, null);
    expect(readWorkbook(await styledWorkbookBytes(bare, hints))).toEqual(readWorkbook(plainBytes(bare)));
  });

  it('shows each night as cards: number, leader, everyone else', async () => {
    const { people, plan, wb, hints } = fullCamp();
    const ws = (await open(await styledWorkbookBytes(wb, hints))).getWorksheet('คืนที่ 2')!;
    const text = (cell: string) => ws.getCell(cell).value;
    expect(text('B2')).toBe('วงพัฒน์ 2');
    const shown: string[] = [];
    ws.eachRow((row) => row.eachCell((cell) => typeof cell.value === 'string' && shown.push(cell.value)));
    expect(shown.sort()).toEqual(['วงพัฒน์ 2', ...people.map((p) => p.name)].sort());
    expect([text('B4'), text('D4'), text('H4')]).toEqual([1, 2, 4]);
    expect(text('B5')).toBe(people[plan.leaders[1][0]!].name);
    expect(text('H5')).toBeNull(); // circle 4 has no leader
    expect(ws.getCell('B4').fill).toMatchObject({ fgColor: { argb: 'FFFFD966' } });
  });

  it('colours the groups by gender and makes staff bold', async () => {
    const { people, wb, hints } = fullCamp();
    const ws = (await open(await styledWorkbookBytes(wb, hints))).getWorksheet('สรุปกลุ่ม')!;
    const byName = new Map(people.map((p) => [p.name, p.attrs]));
    let checked = 0;
    ws.eachRow((row, r) =>
      row.eachCell((cell) => {
        const attrs = byName.get(String(cell.value));
        if (r === 1 || !attrs) return;
        checked++;
        expect(cell.fill).toMatchObject({ fgColor: { argb: attrs['เพศ'] === 'ชาย' ? 'FFC9DAF8' : 'FFEAD1DC' } });
        expect(!!cell.font.bold).toBe(attrs['บทบาท'] === 'สตาฟฝ่าย');
      }),
    );
    expect(checked).toBe(40);
  });

  it('does not touch what the upload relies on: no merged cells, no number formats', async () => {
    const { wb, hints } = fullCamp();
    const styled = await open(await styledWorkbookBytes(wb, hints));
    expect(styled.worksheets.map((ws) => ws.name)).toEqual(wb.SheetNames);
    styled.eachSheet((ws) =>
      ws.eachRow((row) => row.eachCell((cell) => expect([cell.isMerged, cell.numFmt]).toEqual([false, undefined]))),
    );
  });
});
