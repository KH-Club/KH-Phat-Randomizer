import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { defaultNightRules, emptySettings, settingsForSheet } from './defaults';
import { buildPeople, buildWorkbook, planFromSaved, readWorkbook } from './excel';
import { recommendLeaders } from './leaders';
import { circleLocksFollowPlan, circleSizesFor, compileProblem } from './problem';
import { SAMPLE_HEADERS, sampleRows } from './sample';
import { evaluatePlan } from './scoring';
import { seededRandom, solve } from './solver';
import type { Plan, Settings } from './types';

function sampleSetup(overrides: Partial<Settings> = {}) {
  const rows = sampleRows();
  const people = buildPeople(SAMPLE_HEADERS, rows, 'ชื่อ');
  const settings = { ...settingsForSheet(SAMPLE_HEADERS, people), ...overrides };
  settings.nightRules = defaultNightRules(settings.nights);
  return { people, settings };
}

function run(settings: Settings, people = sampleSetup().people, seed = 1) {
  const problem = compileProblem(people, settings);
  const random = seededRandom(seed);
  const circles = solve(problem, { timeLimitMs: 4000, random });
  const plan: Plan = { circles, leaders: [] };
  plan.leaders = recommendLeaders(problem, plan, { random });
  return { problem, plan, report: evaluatePlan(problem, plan) };
}

describe('circleSizesFor', () => {
  it('splits 50 people into circles of 4-5', () => {
    const sizes = circleSizesFor(50, 4);
    expect(sizes.length).toBe(12);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(50);
    expect(Math.min(...sizes)).toBe(4);
    expect(Math.max(...sizes)).toBe(5);
  });
});

describe('defaults', () => {
  it('guesses name, role and staff values from Thai headers', () => {
    const { settings } = sampleSetup();
    expect(settings.nameColumn).toBe('ชื่อ');
    expect(settings.roleColumn).toBe('บทบาท');
    expect([...settings.staffRoles].sort()).toEqual(['สตาฟฝ่าย', 'สตาฟโครง'].sort());
    expect(settings.spreadRules.find((r) => r.column === 'บ้าน')?.importance).toBe(3);
  });

  it('still finds the role column when starting from empty settings (fresh upload)', () => {
    const people = buildPeople(SAMPLE_HEADERS, sampleRows(), 'ชื่อ');
    const settings = settingsForSheet(SAMPLE_HEADERS, people, emptySettings());
    expect(settings.roleColumn).toBe('บทบาท');
    expect([...settings.staffRoles].sort()).toEqual(['สตาฟฝ่าย', 'สตาฟโครง'].sort());
  });

  it('counts every kind of staff as staff when a file uses more detailed role names', () => {
    const rows = [['ก', 'ชาวค่าย'], ['ข', 'สตาฟโครง'], ['ค', 'สตาฟฝ่าย'], ['ง', 'ชาวค่าย']];
    const people = buildPeople(['ชื่อ', 'บทบาท'], rows, 'ชื่อ');
    const settings = settingsForSheet(['ชื่อ', 'บทบาท'], people, emptySettings());
    settings.spreadRules = [{ column: 'บทบาท', importance: 2, maxSame: null }];
    const problem = compileProblem(people, settings);
    expect(problem.staffCount).toBe(2);
    // the spread rule sees only two values: the two kinds of staff are merged
    expect(problem.rules[0].values).toEqual(['ชาวค่าย', 'สตาฟ']);
    expect(problem.rules[0].codes[1]).toBe(problem.rules[0].codes[2]);
  });
});

describe('solve', () => {
  it('sample camp, 5 nights: everyone placed once per night, no hard problems', () => {
    const { settings } = sampleSetup({ nights: 5 });
    settings.forbiddenPairs = [['น้องมิ้นท์', 'น้องต้น']];
    const { plan, report, problem } = run(settings);

    expect(plan.circles.length).toBe(5);
    for (const day of plan.circles) {
      const all = day.flat().sort((a, b) => a - b);
      expect(all).toEqual(Array.from({ length: 50 }, (_, i) => i));
    }
    expect(report.hardCount).toBe(0);
    expect(report.repeatPairs).toBe(0);

    // staff in every circle on the first nights (defaults: first ceil(5/2) = 3 nights)
    for (let d = 0; d < 3; d++) {
      for (const circle of plan.circles[d]) expect(circle.some((p) => problem.isStaff[p])).toBe(true);
    }
    // every circle has a leader who sits in it; staff lead on staff nights
    plan.circles.forEach((day, d) =>
      day.forEach((circle, g) => {
        const leader = plan.leaders[d][g];
        expect(leader).not.toBeNull();
        expect(circle).toContain(leader);
        if (d < 3) expect(problem.isStaff[leader as number]).toBe(1);
      }),
    );
  });

  it('keeps fixed nights untouched when re-rolling one night', () => {
    const { settings } = sampleSetup({ nights: 3 });
    const first = run(settings);
    const problem = compileProblem(sampleSetup().people, settings);
    const fixed = [first.plan.circles[0], null, first.plan.circles[2]];
    const circles = solve(problem, { timeLimitMs: 3000, fixed, random: seededRandom(7) });
    expect(circles[0]).toEqual(first.plan.circles[0]);
    expect(circles[2]).toEqual(first.plan.circles[2]);
    const report = evaluatePlan(problem, { circles, leaders: recommendLeaders(problem, { circles, leaders: [] }) });
    expect(report.hardCount).toBe(0);
  });

  it('respects a maxSame cap', () => {
    const { settings } = sampleSetup({ nights: 3 });
    settings.spreadRules = settings.spreadRules.map((r) => (r.column === 'เพศ' ? { ...r, maxSame: 3 } : r));
    const { plan, problem } = run(settings);
    const gender = problem.rules.find((r) => r.column === 'เพศ')!;
    for (const day of plan.circles) {
      for (const circle of day) {
        const counts = new Map<number, number>();
        circle.forEach((p) => counts.set(gender.codes[p], (counts.get(gender.codes[p]) ?? 0) + 1));
        expect(Math.max(...counts.values())).toBeLessThanOrEqual(3);
      }
    }
  });
});

describe('circle locks', () => {
  const locks = [
    { name: 'น้องมิ้นท์', night: 0, circle: 0 },
    { name: 'พี่ธันวา', night: 0, circle: 0 },
    { name: 'น้องต้น', night: 1, circle: 5 },
  ];

  it('keeps locked people in their circle, also when re-rolling one night', () => {
    const { people, settings } = sampleSetup({ nights: 3, circleLocks: locks });
    const { plan, report, problem } = run(settings);
    const id = (name: string) => people.find((p) => p.name === name)!.id;
    expect(report.hardCount).toBe(0);
    expect(plan.circles[0][0]).toEqual(expect.arrayContaining([id('น้องมิ้นท์'), id('พี่ธันวา')]));
    expect(plan.circles[1][5]).toContain(id('น้องต้น'));

    const fixed = [plan.circles[0], null, plan.circles[2]];
    const again = solve(problem, { timeLimitMs: 2000, fixed, random: seededRandom(9) });
    expect(again[1][5]).toContain(id('น้องต้น'));
  });

  it('reports a locked person who sits elsewhere, and locks follow a hand move', () => {
    const { people, settings } = sampleSetup({ nights: 2, circleLocks: [locks[0]] });
    const { plan, problem } = run(settings);
    const id = people.find((p) => p.name === 'น้องมิ้นท์')!.id;
    const other = plan.circles[0][3][0];
    const moved: Plan = {
      circles: plan.circles.map((day, d) =>
        d !== 0 ? day : day.map((c) => c.map((p) => (p === id ? other : p === other ? id : p))),
      ),
      leaders: plan.leaders,
    };
    const messages = evaluatePlan(problem, moved).issues[0].flat().map((i) => i.message);
    expect(messages).toContain('น้องมิ้นท์ ถูกล็อกไว้วง 1');
    expect(circleLocksFollowPlan([locks[0]], people, moved, plan)).toEqual([{ ...locks[0], circle: 3 }]);
    // a lock that was just added (person not moved) waits for the next run
    const waiting = { ...locks[0], circle: 7 };
    expect(circleLocksFollowPlan([waiting], people, plan, plan)).toEqual([waiting]);
  });
});

describe('excel round trip', () => {
  it('saves and reloads people, settings, forbidden pairs and the plan', () => {
    const { people, settings } = sampleSetup({ nights: 2, timeLimitSec: 7 });
    settings.forbiddenPairs = [['น้องมิ้นท์', 'น้องต้น']];
    settings.circleLocks = [{ name: 'น้องฟ้า', night: 1, circle: 2 }];
    const { plan } = run(settings, people);
    const wb = buildWorkbook(SAMPLE_HEADERS, people, settings, plan);
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const loaded = readWorkbook(bytes);
    expect(loaded.headers).toEqual(SAMPLE_HEADERS);
    expect(loaded.settings?.timeLimitSec).toBe(7);
    expect(loaded.settings?.circleLocks).toEqual([{ name: 'น้องฟ้า', night: 1, circle: 2 }]);
    expect(loaded.forbiddenPairs).toEqual([['น้องมิ้นท์', 'น้องต้น']]);
    const again = buildPeople(loaded.headers, loaded.rows, 'ชื่อ');
    const reloaded = planFromSaved(again, loaded.saved!)!;
    const sorted = (c: number[][][]) => c.map((day) => day.map((circle) => [...circle].sort((a, b) => a - b)));
    expect(sorted(reloaded.circles)).toEqual(sorted(plan.circles));
    expect(reloaded.leaders).toEqual(plan.leaders);
  });
});
