import { beforeAll, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  checkResult,
  countProblems,
  editPerson,
  listEdits,
  newIssues,
  problemsCausedBy,
  suggestCircleSwaps,
  suggestGroupSwaps,
  swapInCircles,
  swapInGroups,
  type Checked,
  type Sheet,
} from './check';
import { defaultNightRules, groupSettingsFor, resizeGroupNames, settingsForSheet } from './defaults';
import { buildPeople, buildWorkbook, circlesFromColumns, placeMissing, planFromSaved, readWorkbook } from './excel';
import { applyGroups, compileGroupProblem, groupPlanFits, solveGroups } from './groups';
import { recommendLeaders } from './leaders';
import { compileProblem } from './problem';
import { SAMPLE_HEADERS, sampleRows } from './sample';
import { seededRandom, solve } from './solver';
import type { Issue, Plan } from './types';

const NAME = 'ชื่อ';
const peopleOf = (rows: string[][]) => buildPeople(SAMPLE_HEADERS, rows, NAME);

/** A finished sample camp: groups and 3 nights of circles. */
function finishedCamp() {
  const rows = sampleRows();
  const people = peopleOf(rows);
  const settings = { ...settingsForSheet(SAMPLE_HEADERS, people), nightRules: defaultNightRules(3) };
  const group = groupSettingsFor(SAMPLE_HEADERS, people, settings);
  group.groupNames = resizeGroupNames(group.groupNames, 5);
  const groupPlan = solveGroups(compileGroupProblem(people, settings, group), { timeLimitMs: 3000, random: seededRandom(1) });
  const problem = compileProblem(applyGroups(people, group, groupPlan), settings);
  const circles = solve(problem, { timeLimitMs: 3000, random: seededRandom(1) });
  const plan: Plan = { circles, leaders: recommendLeaders(problem, { circles, leaders: [] }, { random: seededRandom(1) }) };
  return { sheet: { headers: SAMPLE_HEADERS, rows, settings, group, groupPlan } satisfies Sheet, plan };
}

let camp: ReturnType<typeof finishedCamp>;
beforeAll(() => {
  camp = finishedCamp();
}, 20_000);

const check = (sheet: Sheet, plan: Plan | null): Checked =>
  checkResult(peopleOf(sheet.rows), sheet.settings, sheet.group, sheet.groupPlan, plan);

/** The sample camp after the gender of one person is corrected. */
function afterGenderFix(name: string, gender: string) {
  const person = peopleOf(camp.sheet.rows).find((p) => p.name === name)!;
  return { person, sheet: { ...camp.sheet, ...editPerson(camp.sheet, person, 'เพศ', gender) } };
}

describe('newIssues', () => {
  const issue = (message: string, about: Partial<Issue> = {}): Issue => ({ level: 'soft', message, ...about });

  it('finds issues that appeared or got worse, and ignores a changed average', () => {
    const before = [issue('เพศ 3 คน (เฉลี่ย 2.4)', { key: 'เพศ:หญิง', amount: 3 })];
    const same = issue('เพศ 3 คน (เฉลี่ย 2.5)', { key: 'เพศ:หญิง', amount: 3 });
    const less = issue('เพศ 2 คน', { key: 'เพศ:หญิง', amount: 2 });
    const worse = issue('เพศ 4 คน', { key: 'เพศ:หญิง', amount: 4 });
    const other = issue('คณะ 3 คน', { key: 'คณะ:วิศวะ', amount: 3 });
    expect(newIssues(before, [same, less])).toEqual([]);
    expect(newIssues(before, [worse, other])).toEqual([worse, other]);
    expect(newIssues(undefined, [same])).toEqual([same]);
  });

  it('a suggestion that became a broken rule is new', () => {
    const hard: Issue = { level: 'hard', message: 'เพศ 3 คน (กำหนดไม่เกิน 2)', key: 'เพศ:หญิง', amount: 3 };
    expect(newIssues([{ ...hard, level: 'soft' }], [hard])).toEqual([hard]);
  });
});

describe('correcting the gender of one person', () => {
  it('moves nobody and changes only that cell', () => {
    const { sheet } = afterGenderFix('น้องต้น', 'หญิง');
    expect(sheet.groupPlan).toBe(camp.sheet.groupPlan);
    expect(listEdits(SAMPLE_HEADERS, camp.sheet.rows, sheet.rows, NAME)).toEqual([
      { name: 'น้องต้น', column: 'เพศ', from: 'ชาย', to: 'หญิง' },
    ]);
  });

  it('only causes gender problems, and only where that person sits', () => {
    const before = check(camp.sheet, camp.plan);
    let count = 0;
    for (const p of before.people) {
      const { person, sheet } = afterGenderFix(p.name, p.attrs['เพศ'] === 'ชาย' ? 'หญิง' : 'ชาย');
      const caused = problemsCausedBy(before, check(sheet, camp.plan));
      const places = [
        ...caused.groups.map((list, g) => ({ list, members: camp.sheet.groupPlan[g] })),
        ...caused.circles.flatMap((day, d) => day.map((list, g) => ({ list, members: camp.plan.circles[d][g] }))),
      ].filter((x) => x.list.length > 0);
      for (const { list, members } of places) {
        expect(list.every((i) => i.column === 'เพศ')).toBe(true);
        expect(members).toContain(person.id);
        count++;
      }
    }
    expect(count).toBeGreaterThan(0);
  });

  it('a swap that makes two people meet twice counts as caused, also on the other night', () => {
    const before = check(camp.sheet, camp.plan);
    const problem = compileProblem(before.people, camp.sheet.settings);
    const [a, b] = camp.plan.circles[2][0]; // meet on night 3; now let them meet on night 1 too
    const home = camp.plan.circles[0].findIndex((c) => c.includes(a));
    const other = camp.plan.circles[0][home].find((p) => p !== a)!;
    const caused = problemsCausedBy(before, check(camp.sheet, swapInCircles(problem, camp.plan, 0, [b, other])));
    expect(caused.circles[2][0].some((i) => i.level === 'hard')).toBe(true);
  });

  it('breaks a "no more than X" rule when there is one', () => {
    const { person, sheet } = afterGenderFix('น้องต้น', 'หญิง');
    const night = 0;
    const g = camp.plan.circles[night].findIndex((c) => c.includes(person.id));
    const women = peopleOf(camp.sheet.rows).filter((p) => camp.plan.circles[night][g].includes(p.id) && p.attrs['เพศ'] === 'หญิง').length;
    const strict = (s: Sheet): Sheet => ({
      ...s,
      settings: {
        ...s.settings,
        spreadRules: s.settings.spreadRules.map((r) => (r.column === 'เพศ' ? { ...r, maxSame: women } : r)),
      },
    });
    const found = newIssues(check(strict(camp.sheet), camp.plan).circles[night][g], check(strict(sheet), camp.plan).circles[night][g]);
    expect(found.map((i) => i.level)).toEqual(['hard']);
  });
});

describe('correcting a role or skill', () => {
  const personNamed = (name: string) => peopleOf(camp.sheet.rows).find((p) => p.name === name)!;
  const fits = (s: Sheet) => groupPlanFits(compileGroupProblem(peopleOf(s.rows), s.settings, s.group), s.groupPlan!);

  it('someone who turns out to be project staff leaves the groups; everyone else stays', () => {
    const person = personNamed('น้องต้น');
    const locked = { ...camp.sheet, group: { ...camp.sheet.group, locks: { น้องต้น: 0, น้องฟ้า: 1 } } };
    const next = { ...locked, ...editPerson(locked, person, 'บทบาท', 'สตาฟโครง') };
    expect(fits(next)).toBe(true);
    expect(next.groupPlan).toEqual(camp.sheet.groupPlan.map((ids) => ids.filter((id) => id !== person.id)));
    expect(next.group.locks).toEqual({ น้องฟ้า: 1 });
  });

  it('someone who turns out to be a camper joins the smallest group', () => {
    const person = personNamed('พี่ธันวา'); // สตาฟโครง
    const smallest = Math.min(...camp.sheet.groupPlan.map((ids) => ids.length));
    const next = { ...camp.sheet, ...editPerson(camp.sheet, person, 'บทบาท', 'ชาวค่าย') };
    expect(fits(next)).toBe(true);
    expect(next.groupPlan!.find((ids) => ids.includes(person.id))!.length).toBe(smallest + 1);
  });

  it('a skill word that is new gets a level instead of counting as "cannot"', () => {
    const next = editPerson(camp.sheet, personNamed('น้องต้น'), 'ทักษะงานช่าง', 'ชำนาญมาก');
    expect(next.group.skills.find((s) => s.column === 'ทักษะงานช่าง')!.levels['ชำนาญมาก']).toBe(3);
  });
});

describe('suggested swaps', () => {
  it('each one does what it says: fewer problems in total', () => {
    const { sheet } = afterGenderFix('น้องต้น', 'หญิง');
    const people = peopleOf(sheet.rows);
    const now = check(sheet, camp.plan);
    const total = countProblems(now);
    const better = (a: { hard: number; soft: number }, b: { hard: number; soft: number }) =>
      a.hard < b.hard || (a.hard === b.hard && a.soft < b.soft);
    let tried = 0;

    const problem = compileProblem(applyGroups(people, sheet.group, sheet.groupPlan), sheet.settings);
    now.circles.forEach((day, d) =>
      day.forEach((list, g) => {
        if (list.length === 0) return;
        for (const s of suggestCircleSwaps(problem, camp.plan, now, d, g)) {
          const result = check(sheet, swapInCircles(problem, camp.plan, d, s.chain));
          expect(countProblems(result)).toEqual(s.after);
          expect(better(s.after, total)).toBe(true);
          tried++;
        }
      }),
    );
    const groupProblem = compileGroupProblem(people, sheet.settings, sheet.group);
    const groupPlan = camp.sheet.groupPlan;
    now.groups.forEach((list, g) => {
      if (list.length === 0) return;
      for (const s of suggestGroupSwaps({ people, settings: sheet.settings, group: sheet.group, plan: camp.plan }, groupProblem, groupPlan, now, g)) {
        expect(countProblems(check({ ...sheet, groupPlan: swapInGroups(groupPlan, s.chain) }, camp.plan))).toEqual(s.after);
        expect(better(s.after, total)).toBe(true);
        tried++;
      }
    });
    expect(tried).toBeGreaterThan(0);
  });

  it('solves a forbidden pair, and never moves locked people', () => {
    const [a, b] = camp.plan.circles[0][0];
    const people = peopleOf(camp.sheet.rows);
    const settings = {
      ...camp.sheet.settings,
      forbiddenPairs: [[people[a].name, people[b].name]] as [string, string][],
      circleLocks: [{ name: people[a].name, night: 0, circle: 0 }],
    };
    const sheet = { ...camp.sheet, settings };
    const now = check(sheet, camp.plan);
    const problem = compileProblem(applyGroups(people, sheet.group, sheet.groupPlan), settings);
    const list = suggestCircleSwaps(problem, camp.plan, now, 0, 0);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((s) => s.chain[0] === b && !s.chain.includes(a) && s.after.hard === 0)).toBe(true);
  });

  it('three people trading places each go where the suggestion says', () => {
    expect(swapInGroups([[1, 2], [3, 4], [5, 6]], [1, 3, 5])).toEqual([[5, 2], [1, 4], [3, 6]]);
  });

  it('a swap does not give a leader to circles that had none', () => {
    const problem = compileProblem(peopleOf(camp.sheet.rows), camp.sheet.settings);
    const leaderless = { ...camp.plan, leaders: camp.plan.leaders.map((day) => day.map(() => null)) };
    const [x, y] = [camp.plan.circles[0][0][0], camp.plan.circles[0][1][0]];
    expect(swapInCircles(problem, leaderless, 0, [x, y]).leaders).toEqual(leaderless.leaders);
  });
});

describe('results made elsewhere', () => {
  const file = (rows: string[][], name = 'Sheet1') => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
    return readWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
  };

  it('reads circle numbers from "คืนที่ …" columns of the people sheet', () => {
    const loaded = file([
      ['ชื่อ', 'เพศ', 'บ้าน', 'คืนที่ 1', 'วงคืนที่ 2'],
      ['ก', 'ชาย', 'บ้าน 1', '1', 'A'],
      ['ข', 'หญิง', 'บ้าน 1', 'วง 1 ★', 'B'],
      ['ค', 'ชาย', 'บ้าน 2', 'วงที่ 2', 'A'],
      ['ง', 'หญิง', 'บ้าน 2', '2', 'B'],
    ]);
    expect(loaded.headers).toEqual(['ชื่อ', 'เพศ', 'บ้าน']);
    expect(loaded.rows[0]).toEqual(['ก', 'ชาย', 'บ้าน 1']);
    const people = buildPeople(loaded.headers, loaded.rows, 'ชื่อ');
    const saved = circlesFromColumns(people.map((p) => p.name), loaded.nightColumns!)!;
    expect(planFromSaved(people, saved)).toEqual({
      circles: [[[0, 1], [2, 3]], [[0, 2], [1, 3]]],
      leaders: [[1, null], [null, null]],
    });
  });

  it('leaves a night column alone when it holds something else, or nothing', () => {
    const loaded = file([['ชื่อ', 'คืนที่ 1', 'คืนที่ 2'], ['ก', 'มา', ''], ['ข', 'ไม่มา', '']]);
    expect(loaded.nightColumns).toBeUndefined();
    expect(loaded.headers).toEqual(['ชื่อ', 'คืนที่ 1', 'คืนที่ 2']);
  });

  it('someone added to the list of a finished file gets the smallest circle every night', () => {
    const { sheet, plan } = camp;
    const people = applyGroups(peopleOf(sheet.rows), sheet.group, sheet.groupPlan);
    const wb = buildWorkbook(sheet.headers, people, sheet.settings, plan);
    XLSX.utils.sheet_add_aoa(wb.Sheets['รายชื่อ'], [['คนใหม่', 'ชาวค่าย', 'ชาย']], { origin: -1 });
    const loaded = readWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
    const all = buildPeople(loaded.headers, loaded.rows, NAME);
    const { plan: full, placed } = placeMissing(all, planFromSaved(all, loaded.saved!)!);
    expect(placed.map((p) => [p.name, p.night])).toEqual([['คนใหม่', 0], ['คนใหม่', 1], ['คนใหม่', 2]]);
    full.circles.forEach((day, d) => {
      expect(day.flat().length).toBe(51);
      expect(day[placed[d].circle].length).toBe(Math.min(...plan.circles[d].map((c) => c.length)) + 1);
    });
  });
});
