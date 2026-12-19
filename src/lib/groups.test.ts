import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  emptyRotationSettings,
  ensureHouseColumn,
  groupSettingsFor,
  guessHouseColumn,
  guessSkillLevel,
  resizeGroupNames,
  rotationSettingsFor,
  settingsForSheet,
} from './defaults';
import { buildPeople, buildWorkbook, mergeHouseEdits, readGroupFile, readWorkbook, rotationFromSaved } from './excel';
import {
  applyGroups,
  compileGroupProblem,
  evaluateGroups,
  groupPlanFits,
  groupWarnings,
  importGroups,
  isGroupMember,
  loadGroups,
  planFromHouses,
  solveGroups,
} from './groups';
import { cellKey, countMeetings, evaluateRotation, rotationWarnings, solveRotation } from './rotation';
import { SAMPLE_FORBIDDEN, SAMPLE_HEADERS, sampleRows } from './sample';
import { seededRandom } from './solver';
import type { RotationSettings } from './types';

function setup() {
  const people = buildPeople(SAMPLE_HEADERS, sampleRows(), 'ชื่อ');
  const settings = settingsForSheet(SAMPLE_HEADERS, people, { forbiddenPairs: SAMPLE_FORBIDDEN });
  const group = groupSettingsFor(SAMPLE_HEADERS, people, settings);
  group.groupNames = resizeGroupNames(group.groupNames, 5);
  return { people, settings, group };
}

describe('group defaults', () => {
  it('campers and สตาฟฝ่าย join groups, สตาฟโครง do not', () => {
    const { people, settings, group } = setup();
    expect([...group.memberRoles].sort()).toEqual(['ชาวค่าย', 'สตาฟฝ่าย'].sort());
    expect(compileGroupProblem(people, settings, group).members.length).toBe(40);
  });

  it('finds the skill columns and turns words into levels', () => {
    const { group } = setup();
    expect(group.skills.map((s) => s.column)).toEqual(['ทักษะการทำอาหาร', 'ทักษะงานช่าง']);
    expect(group.skills[0].levels).toEqual({ ไม่ได้เลย: 0, นิดหน่อย: 1, พอได้: 2, เก่ง: 3 });
    const words: [string, number][] = [
      ['ไม่เป็น', 0], ['ทำไม่ได้', 0], ['ไม่ค่อยเก่ง', 1], ['ทำได้นิดหน่อย', 1],
      ['ปานกลาง', 2], ['ทำได้', 2], ['ทำได้ดี', 3], ['เก่งมาก', 3], ['2', 2],
    ];
    for (const [word, level] of words) expect([word, guessSkillLevel(word)]).toEqual([word, level]);
  });

  it('makes one level per different answer in the column, in order', () => {
    const skillOf = (answers: string[]) => {
      const headers = ['ชื่อ', 'ทักษะงานช่าง'];
      const people = buildPeople(headers, answers.map((a, i) => [`คน${i}`, a]), 'ชื่อ');
      return groupSettingsFor(headers, people, settingsForSheet(headers, people)).skills[0];
    };
    expect(skillOf(['เก่ง', 'ไม่ได้', 'พอได้', 'เก่ง'])).toMatchObject({
      maxLevel: 2,
      requireLevel: 2,
      levels: { ไม่ได้: 0, พอได้: 1, เก่ง: 2 },
    });
    expect(skillOf(['5', '1', '3'])).toMatchObject({ maxLevel: 2, levels: { 1: 0, 3: 1, 5: 2 } });
    expect(skillOf(['ได้', 'ไม่ได้'])).toMatchObject({ maxLevel: 1, levels: { ไม่ได้: 0, ได้: 1 } });
  });

  it('keeps the user corrections while the answers stay the same, sets up again when a new answer appears', () => {
    const { people, settings, group } = setup();
    const fixed = { ...group, skills: group.skills.map((s, i) => (i === 0 ? { ...s, levels: { ...s.levels, พอได้: 3 } } : s)) };
    expect(groupSettingsFor(SAMPLE_HEADERS, people, settings, fixed).skills[0].levels['พอได้']).toBe(3);
    const more = people.map((p, i) => (i === 0 ? { ...p, attrs: { ...p.attrs, ทักษะการทำอาหาร: 'เก่งมาก' } } : p));
    const again = groupSettingsFor(SAMPLE_HEADERS, more, settings, fixed).skills[0];
    expect(again.maxLevel).toBe(4);
    expect(again.levels['พอได้']).toBe(2);
  });

  it('lists a music skill but leaves it off', () => {
    const headers = ['ชื่อ', 'ทักษะการเล่นดนตรี'];
    const people = buildPeople(headers, [['ก', 'เก่ง'], ['ข', 'ไม่ได้']], 'ชื่อ');
    const group = groupSettingsFor(headers, people, settingsForSheet(headers, people));
    expect(group.skills[0]).toMatchObject({ importance: 0, requireLevel: null });
  });

  it('recognises the house column, or adds one', () => {
    expect(guessHouseColumn(['ชื่อ', 'กลุ่มเลือด', 'บ้านเลขที่', 'บ้าน'])).toBe('บ้าน');
    expect(ensureHouseColumn(['ชื่อ', 'กลุ่มเลือด'], [['ก', 'A']])).toEqual({
      headers: ['ชื่อ', 'กลุ่มเลือด', 'บ้าน'],
      rows: [['ก', 'A', '']],
    });
  });

  it('continues group names without repeating', () => {
    expect(resizeGroupNames(['สีแดง', 'สีฟ้า'], 1)).toEqual(['สีแดง']);
    expect(resizeGroupNames(['บ้าน 1', 'บ้าน 2'], 4)).toEqual(['บ้าน 1', 'บ้าน 2', 'บ้าน 3', 'บ้าน 4']);
  });
});

describe('solveGroups', () => {
  it('splits the sample evenly and meets every hard rule', () => {
    const { people, settings, group } = setup();
    const problem = compileGroupProblem(people, settings, group);
    expect(groupWarnings(problem, people)).toEqual([]);
    for (const seed of [1, 2, 3]) {
      const plan = solveGroups(problem, { timeLimitMs: 4000, random: seededRandom(seed) });
      expect(groupPlanFits(problem, plan)).toBe(true);
      const report = evaluateGroups(problem, plan);
      expect(report.hardCount).toBe(0);
      for (const stat of report.stats) {
        expect(stat.size).toBe(8);
        expect(stat.counts['บทบาท']).toEqual({ ชาวค่าย: 6, สตาฟ: 2 });
        expect(stat.counts['เพศ']).toEqual({ หญิง: 4, ชาย: 4 });
        for (const s of Object.values(stat.skills)) expect(s.skilled).toBeGreaterThanOrEqual(1);
      }
      for (const column of ['ทักษะการทำอาหาร', 'ทักษะงานช่าง']) {
        const totals = report.stats.map((s) => s.skills[column].total);
        expect(Math.max(...totals) - Math.min(...totals)).toBeLessThanOrEqual(2);
      }
    }
  });

  it('keeps locked people in place, including those placed in the sheet', () => {
    const { people, settings, group } = setup();
    const inSheet = people.filter((p) => p.attrs['บ้าน'] !== '');
    expect(inSheet.length).toBe(2);
    group.locks['น้องฟ้า'] = 4;
    const problem = compileGroupProblem(people, settings, group);
    const plan = solveGroups(problem, { timeLimitMs: 3000, random: seededRandom(5) });
    for (const p of inSheet) expect(plan[group.groupNames.indexOf(p.attrs['บ้าน'])]).toContain(p.id);
    expect(plan[4]).toContain(people.find((p) => p.name === 'น้องฟ้า')!.id);
  });

  it('stays even when many people are locked into one group', () => {
    const { people, settings, group } = setup();
    people.slice(0, 7).forEach((p) => (group.locks[p.name] = 0));
    const plan = solveGroups(compileGroupProblem(people, settings, group), { timeLimitMs: 2000, random: seededRandom(1) });
    expect(plan.map((g) => g.length)).toEqual([8, 8, 8, 8, 8]);
  });

  it('warns when a skill has too few good people', () => {
    const { people, settings, group } = setup();
    group.groupNames = resizeGroupNames(group.groupNames, 12);
    expect(groupWarnings(compileGroupProblem(people, settings, group), people).join()).toContain('ไม่พอสำหรับ 12 กลุ่ม');
  });

  it('fills the house column for the circle step', () => {
    const { people, settings, group } = setup();
    const plan = solveGroups(compileGroupProblem(people, settings, group), { timeLimitMs: 1000, random: seededRandom(1) });
    const housed = applyGroups(people, group, plan);
    expect(housed.filter((p) => p.attrs['บ้าน'] !== '').length).toBe(40);
    expect(housed.filter((p) => p.attrs['บทบาท'] === 'สตาฟโครง').every((p) => p.attrs['บ้าน'] === '')).toBe(true);
    const ids = (x: number[][] | null) => x?.map((g) => [...g].sort((a, b) => a - b));
    expect(ids(planFromHouses(housed, settings, group))).toEqual(ids(plan));
  });
});

function rotation(days: number, names: string[]): RotationSettings {
  return {
    days,
    projects: names.map((name, i) => ({ id: `p${i + 1}`, name, min: 0, max: null, closedDays: [] })),
    noConsecutive: [],
    locks: {},
  };
}
const houses = (n: number) => Array.from({ length: n }, (_, i) => `บ้าน ${i + 1}`);
const solveR = (r: RotationSettings, groups: number, seed = 1) =>
  solveRotation(r, groups, { timeLimitMs: 4000, random: seededRandom(seed) });

describe('rotation', () => {
  it('guesses the projects from สตาฟโครง', () => {
    const { people, settings, group } = setup();
    const r = rotationSettingsFor(SAMPLE_HEADERS, people, settings, group);
    expect(r.projects.map((p) => p.name)).toContain('โครงสวัสดิการ');
    expect(r.projects.length).toBe(5);
  });

  it('never repeats a project when there are enough projects', () => {
    const r = rotation(5, ['A', 'B', 'C', 'D', 'E']);
    const table = solveR(r, 5);
    for (let g = 0; g < 5; g++) expect(new Set(table.map((day) => day[g])).size).toBe(5);
    const report = evaluateRotation(r, houses(5), table);
    expect(report.unmet.length).toBeLessThanOrEqual(2); // 10 pairs in 5 days only just fits
    expect(report.issues.filter((i) => !i.message.includes('ยังไม่ได้เจอกัน'))).toEqual([]);
  });

  it('with more days than projects: sees everything, repeats evenly, never two days in a row', () => {
    const r = rotation(7, ['A', 'B', 'C', 'D']);
    const table = solveR(r, 6);
    for (let g = 0; g < 6; g++) {
      const row = table.map((day) => day[g]);
      const visits = ['p1', 'p2', 'p3', 'p4'].map((p) => row.filter((x) => x === p).length);
      expect(Math.min(...visits)).toBeGreaterThanOrEqual(1);
      expect(Math.max(...visits)).toBeLessThanOrEqual(2);
      for (let d = 1; d < row.length; d++) expect(row[d]).not.toBe(row[d - 1]);
    }
  });

  /** A real camp: 8 groups, 7 days, and projects that need 2 + 4 + 2 groups, so every day is full. */
  function fullCamp(): RotationSettings {
    const r = rotation(7, ['สวัส', 'อาสา', 'เกษตร']);
    [2, 4, 2].forEach((min, i) => (r.projects[i].min = min));
    r.noConsecutive = [{ from: 'p1', to: 'p1', bothWays: true }];
    return r;
  }

  it('lets every two groups meet, without breaking a hard rule or skipping a project', () => {
    for (const seed of [1, 2, 3]) {
      const r = fullCamp();
      const table = solveR(r, 8, seed);
      const report = evaluateRotation(r, houses(8), table);
      expect(report.hardCount).toBe(0);
      expect(report.unmet).toEqual([]);
      expect(Math.max(...countMeetings(table, 8).flat())).toBeLessThanOrEqual(4);
      for (let g = 0; g < 8; g++) {
        expect(new Set(table.map((day) => day[g])).size).toBe(3);
        for (let d = 1; d < 7; d++) expect([table[d - 1][g], table[d][g]]).not.toEqual(['p1', 'p1']);
      }
      expect(report.issues.filter((i) => i.message.includes('สองวันติด')).length).toBeLessThanOrEqual(5);
    }
  });

  it('without meetAll, nobody stays two days and groups that never meet are not a problem', () => {
    const r = { ...fullCamp(), meetAll: false };
    const report = evaluateRotation(r, houses(8), solveR(r, 8));
    const text = report.issues.map((i) => i.message).join('\n');
    expect(report.hardCount).toBe(0);
    expect(report.unmet.length).toBeGreaterThan(0);
    expect(text).not.toContain('สองวันติด');
    expect(text).not.toContain('ยังไม่ได้เจอกัน');
  });

  it('does not put everyone in one place just to meet', () => {
    const r = rotation(6, ['A', 'B', 'C', 'D']);
    const table = solveR(r, 6);
    for (const day of table) {
      for (const p of ['p1', 'p2', 'p3', 'p4']) expect(day.filter((x) => x === p).length).toBeLessThanOrEqual(4);
    }
    expect(evaluateRotation(r, houses(6), table).unmet).toEqual([]);
  });

  it('"X after X" is a hard rule', () => {
    const r = rotation(2, ['A', 'B']);
    r.noConsecutive = [{ from: 'p1', to: 'p1', bothWays: false }];
    const report = evaluateRotation(r, houses(2), [['p1', 'p2'], ['p1', 'p2']]);
    expect(report.hardCount).toBe(1);
    expect(report.cells.get(cellKey(0, 0))).toBe('hard');
    expect(report.cells.get(cellKey(0, 1))).toBe('soft');
  });

  it('respects capacity, closed days, forbidden order and locked cells together', () => {
    const r = rotation(6, ['สวัส', 'สร้าง', 'วิชาการ', 'สันทนาการ']);
    r.projects[0].min = 1;
    r.projects[0].max = 2;
    r.projects[1].max = 2;
    r.projects[3].closedDays = [0];
    r.noConsecutive = [{ from: 'p1', to: 'p2', bothWays: true }];
    r.locks = { [cellKey(0, 2)]: 'p1', [cellKey(3, 0)]: 'p4' };
    expect(rotationWarnings(r, 5)).toEqual([]);
    for (const seed of [1, 2, 3]) {
      const table = solveR(r, 5, seed);
      expect(evaluateRotation(r, houses(5), table).hardCount).toBe(0);
      expect(table[0][2]).toBe('p1');
      expect(table[3][0]).toBe('p4');
      expect(table[0]).not.toContain('p4');
      for (const day of table) {
        const n = day.filter((p) => p === 'p1').length;
        expect(n >= 1 && n <= 2).toBe(true);
      }
      for (let g = 0; g < 5; g++) {
        for (let d = 1; d < 6; d++) expect([table[d - 1][g], table[d][g]].sort()).not.toEqual(['p1', 'p2']);
      }
    }
  });

  it('reports broken rules in a hand-made table, and impossible settings', () => {
    const r = rotation(2, ['สวัส', 'สร้าง']);
    r.projects[1].max = 1;
    r.noConsecutive = [{ from: 'p1', to: 'p2', bothWays: false }];
    const report = evaluateRotation(r, houses(2), [['p1', 'p2'], ['p2', 'p2']]);
    const text = report.issues.map((i) => i.message).join('\n');
    expect(text).toContain('บ้าน 1: สวัส → สร้าง ติดกัน');
    expect(text).toContain('วันที่ 2: สร้าง มี 2 กลุ่ม (รับได้ 1)');
    expect(text).toContain('บ้าน 2: ไป สร้าง สองวันติด');
    expect(report.hardCount).toBe(2);
    r.projects[0].max = 0;
    expect(rotationWarnings(r, 2).length).toBeGreaterThan(0);
  });
});

describe('excel round trip with groups and rotation', () => {
  it('restores groups from the house column and the rotation table by name', () => {
    const { people, settings, group } = setup();
    const groupPlan = solveGroups(compileGroupProblem(people, settings, group), { timeLimitMs: 1000, random: seededRandom(2) });
    const r = rotationSettingsFor(SAMPLE_HEADERS, people, settings, group);
    const rotationPlan = solveR(r, 5);
    const wb = buildWorkbook(SAMPLE_HEADERS, applyGroups(people, group, groupPlan), settings, null, {
      group, groupPlan, rotation: r, rotationPlan,
    });
    const loaded = readWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
    expect(loaded.headers).toEqual(SAMPLE_HEADERS);
    expect(loaded.group).toEqual(group);
    expect(loaded.rotation).toEqual(r);
    expect(loaded.settings).not.toHaveProperty('group');
    const again = buildPeople(loaded.headers, loaded.rows, 'ชื่อ');
    const sorted = groupPlan.map((g) => [...g].sort((a, b) => a - b));
    expect(planFromHouses(again, settings, loaded.group!)).toEqual(sorted);
    expect(rotationFromSaved(loaded.rotationTable!, loaded.rotation!, group.groupNames)).toEqual(rotationPlan);
  });
});

describe('loading a sheet', () => {
  function exported() {
    const { people, settings, group } = setup();
    group.locks = { น้องฟ้า: 4 };
    const plan = solveGroups(compileGroupProblem(people, settings, group), { timeLimitMs: 1000, random: seededRandom(3) });
    return { settings, group, plan, housed: applyGroups(people, group, plan) };
  }

  it('our own file: keeps the plan and only the saved locks', () => {
    const { settings, group, plan, housed } = exported();
    const loaded = loadGroups(SAMPLE_HEADERS, housed, settings, group, true);
    expect(loaded.groupPlan).toEqual(plan.map((g) => [...g].sort((a, b) => a - b)));
    expect(loaded.group.locks).toEqual({ น้องฟ้า: 4 });
  });

  it('a locked person moved to another house in Excel stays locked there', () => {
    const { settings, group, housed } = exported();
    const edited = housed.map((p) => (p.name === 'น้องฟ้า' ? { ...p, attrs: { ...p.attrs, บ้าน: 'บ้าน 1' } } : p));
    expect(loadGroups(SAMPLE_HEADERS, edited, settings, group, true).group.locks).toEqual({ น้องฟ้า: 0 });
  });

  it('new people without a house: everyone else is locked where they are', () => {
    const { settings, group, housed } = exported();
    const edited = housed.map((p) => (p.name === 'น้องฟ้า' ? { ...p, attrs: { ...p.attrs, บ้าน: '' } } : p));
    const loaded = loadGroups(SAMPLE_HEADERS, edited, settings, group, true);
    expect(loaded.groupPlan).toBeNull();
    expect(Object.keys(loaded.group.locks).length).toBe(39);
  });

  it('a house name we have not seen adds a group', () => {
    const { settings, group, housed } = exported();
    const edited = housed.map((p) => (p.name === 'น้องฟ้า' ? { ...p, attrs: { ...p.attrs, บ้าน: 'บ้าน 6' } } : p));
    expect(loadGroups(SAMPLE_HEADERS, edited, settings, group, true).group.groupNames.length).toBe(6);
  });

  it('a skill moved to the plain columns is not guessed as a skill again', () => {
    const { people, settings, group } = setup();
    const column = 'ทักษะงานช่าง';
    const edited = {
      ...group,
      skills: group.skills.filter((s) => s.column !== column),
      spreadRules: [...group.spreadRules, { column, importance: 0 as const, maxSame: null }],
    };
    expect(groupSettingsFor(SAMPLE_HEADERS, people, settings, edited).skills.length).toBe(1);
  });
});

describe('groups made earlier', () => {
  function exported() {
    const { people, settings, group } = setup();
    const plan = solveGroups(compileGroupProblem(people, settings, group), { timeLimitMs: 300, random: seededRandom(3) });
    const housed = applyGroups(people, group, plan);
    const wb = buildWorkbook(SAMPLE_HEADERS, housed, settings, null, { group, groupPlan: plan, rotation: emptyRotationSettings(), rotationPlan: null });
    return { people, settings, group, plan, wb };
  }
  const toBuffer = (wb: XLSX.WorkBook) => XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const grid = (wb: XLSX.WorkBook, sheet: string) => XLSX.utils.sheet_to_json<string[]>(wb.Sheets[sheet], { header: 1, defval: '' });

  it('reads names moved in the สรุปกลุ่ม sheet, and names changed in the house column', () => {
    const { wb, plan, people } = exported();
    // Excel edit 1: in สรุปกลุ่ม, swap the first names of group 1 and group 2.
    const summary = grid(wb, 'สรุปกลุ่ม');
    [summary[1][1], summary[1][2]] = [summary[1][2], summary[1][1]];
    wb.Sheets['สรุปกลุ่ม'] = XLSX.utils.aoa_to_sheet(summary);
    const movedA = summary[1][1];
    // Excel edit 2: in รายชื่อ, move someone else to บ้าน 5.
    const list = grid(wb, 'รายชื่อ');
    const house = list[0].indexOf('บ้าน');
    const other = people[plan[2][0]].name;
    const row = list.findIndex((r) => r[0] === other);
    list[row][house] = 'บ้าน 5';
    wb.Sheets['รายชื่อ'] = XLSX.utils.aoa_to_sheet(list);

    const file = readWorkbook(toBuffer(wb));
    const rows = mergeHouseEdits(file.headers, file.rows, 'ชื่อ', 'บ้าน', file.groupsTable!, file.exportedHouses);
    const houseOf = (name: string) => rows.find((r) => r[0] === name)![file.headers.indexOf('บ้าน')];
    expect(houseOf(movedA)).toBe('บ้าน 1');
    expect(houseOf(other)).toBe('บ้าน 5');
  });

  it('reads a สรุปกลุ่ม sheet with a title above it, and the layout of older versions', () => {
    const { wb, plan } = exported();
    const expected = readWorkbook(toBuffer(wb)).groupsTable!;
    expect(expected.houses.size).toBe(plan.flat().length);
    const summary = grid(wb, 'สรุปกลุ่ม');

    wb.Sheets['สรุปกลุ่ม'] = XLSX.utils.aoa_to_sheet([['', 'บ้านของเรา'], [], ...summary]);
    expect(readWorkbook(toBuffer(wb)).groupsTable).toEqual(expected);
    expect(readGroupFile(toBuffer(wb))).toEqual(expected);

    const [head, ...names] = summary;
    const old = [head, ['จำนวนคน', ...head.slice(1).map(() => 8)], ...names.map((row, i) => [i + 1, ...row.slice(1).map((n) => n && `${n} (สตาฟ)`)])];
    wb.Sheets['สรุปกลุ่ม'] = XLSX.utils.aoa_to_sheet(old);
    expect(readWorkbook(toBuffer(wb)).groupsTable).toEqual(expected);
  });

  it('imports the groups of an exported file into the list, nobody locked', () => {
    const { wb, plan, people, settings, group } = exported();
    const table = readGroupFile(toBuffer(wb));
    const fresh = { ...group, groupNames: resizeGroupNames([], 3), locks: { [people[0].name]: 1 } };
    const result = importGroups(people, settings, fresh, table);
    expect(result.group.groupNames).toEqual(group.groupNames);
    expect(result.group.locks).toEqual({});
    expect(result.placed).toEqual([]);
    expect(result.unknown).toEqual([]);
    expect(result.plan.map((ids) => [...ids].sort((a, b) => a - b))).toEqual(plan.map((ids) => [...ids].sort((a, b) => a - b)));
  });

  it('puts members missing from the file in the smallest groups and lists unknown names', () => {
    const { people, settings, group } = setup();
    const members = people.filter((p) => isGroupMember(p, settings, group));
    const houses = new Map(members.slice(2).map((p, i) => [p.name, `บ้าน ${(i % 2) + 1}`]));
    houses.set('ไม่มีคนนี้', 'บ้าน 1');
    const result = importGroups(people, settings, group, { groupNames: [], houses });
    expect(result.group.groupNames).toEqual(['บ้าน 1', 'บ้าน 2']);
    expect(result.placed).toEqual([members[0].name, members[1].name]);
    expect(result.unknown).toEqual(['ไม่มีคนนี้']);
    expect(result.plan[0].length + result.plan[1].length).toBe(members.length);
    expect(Math.abs(result.plan[0].length - result.plan[1].length)).toBeLessThanOrEqual(1);
  });

  it('a sheet with every house filled is used as it is, nobody locked', () => {
    const { people, settings, group, plan } = setup2();
    const housed = applyGroups(people, group, plan);
    const headers = SAMPLE_HEADERS.includes('บ้าน') ? SAMPLE_HEADERS : [...SAMPLE_HEADERS, 'บ้าน'];
    const rows = housed.map((p) => headers.map((h) => p.attrs[h] ?? ''));
    const again = buildPeople(headers, rows, 'ชื่อ');
    const loaded = loadGroups(headers, again, settings, undefined, false);
    expect(loaded.groupPlan).not.toBeNull();
    expect(loaded.group.locks).toEqual({});
  });
});

function setup2() {
  const { people, settings, group } = setup();
  const plan = solveGroups(compileGroupProblem(people, settings, group), { timeLimitMs: 300, random: seededRandom(5) });
  return { people, settings, group, plan };
}
