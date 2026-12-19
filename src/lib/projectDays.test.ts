import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { groupSettingsFor, newProject, settingsForSheet } from './defaults';
import { buildPeople, buildWorkbook, readWorkbook } from './excel';
import { compileProblem, countProjectDays } from './problem';
import { projectDaysOf } from './projectDays';
import { projectMeetings } from './scoring';
import { seededRandom, solve } from './solver';
import type { Importance, RotationSettings } from './types';

const HEADERS = ['ชื่อ', 'บทบาท', 'โครง/ฝ่าย', 'บ้าน'];

/** 4 groups of 5, plus 2 staff who stay at project A and one staff without a project. */
function camp() {
  const rows = Array.from({ length: 20 }, (_, i) => [`คน${i}`, 'ชาวค่าย', '', `บ้าน ${Math.floor(i / 5) + 1}`]);
  rows.push(['ครู1', 'สตาฟโครง', 'โครง A', ''], ['ครู2', 'สตาฟโครง', 'โครง A', ''], ['ครู3', 'สตาฟโครง', 'อื่น ๆ', '']);
  const people = buildPeople(HEADERS, rows, 'ชื่อ');
  const settings = settingsForSheet(HEADERS, people);
  const group = groupSettingsFor(HEADERS, people, settings);
  const a = { ...newProject('โครง A'), closedDays: [2] };
  const b = newProject('โครง B');
  const rotation: RotationSettings = { days: 3, projects: [a, b], noConsecutive: [], locks: {} };
  // Groups 1+2 and 3+4 are together every day.
  const table = [[a.id, a.id, b.id, b.id], [b.id, b.id, a.id, a.id], [b.id, b.id, null, null]];
  return { rows, people, settings, group, rotation, table };
}

describe('projectDaysOf', () => {
  it('follows the group table, and keeps project staff at their own project while it is open', () => {
    const { people, settings, group, rotation, table } = camp();
    const { where, byGroup, byProject } = projectDaysOf(people, settings, group, rotation, table);
    expect([byGroup, byProject]).toEqual([20, 2]);
    const n = people.length;
    const days = countProjectDays(where);
    const between = (x: number, y: number) => days[x * n + y];
    expect(between(0, 1)).toBe(3); // same group
    expect(between(0, 5)).toBe(3); // groups 1 and 2
    expect(between(0, 10)).toBe(0); // groups 1 and 3
    expect(between(10, 15)).toBe(2); // groups 3 and 4: the empty day does not count
    expect(between(0, 20)).toBe(1); // group 1 visits project A once
    expect(between(20, 21)).toBe(2); // A is closed on day 3
    expect(between(20, 22)).toBe(0); // no known project
  });
});

describe('metAtProject', () => {
  const average = (level: Importance) => {
    const { people, settings, group, rotation, table } = camp();
    const spreadRules = settings.spreadRules.map((r) => ({ ...r, importance: 0 as Importance }));
    const plain = { ...settings, spreadRules, nights: 2, circleSize: 4, metAtProject: level };
    const { where } = projectDaysOf(people, settings, group, rotation, table);
    const problem = compileProblem(people, plain, where);
    const circles = solve(problem, { timeLimitMs: 1500, random: seededRandom(3) });
    return projectMeetings(problem, circles.flat())!.average;
  };

  it('brings together people who have not met at a project, when it is on', () => {
    // Two halves that never meet, in circles of 4-5: two people of the same half always share a
    // circle, so about 0.8 days is the least possible. Without the rule it is about 1.
    expect(average(3)).toBeLessThan(average(0) * 0.85);
  });

  it('never costs as much as a hard rule, and does nothing without a table', () => {
    const { people, settings } = camp();
    const plain = { ...settings, spreadRules: [], metAtProject: 3 as Importance };
    // Only two people are ever together, for 30 days: far above the average.
    const where = people.map((_, i) => Array.from({ length: 30 }, () => (i < 2 ? 'x' : null)));
    expect(Math.max(...compileProblem(people, plain, where).pairSoft)).toBeLessThan(300);
    const without = compileProblem(people, plain);
    expect(Math.max(...without.pairSoft)).toBe(0);
    expect(projectMeetings(without, [[0, 1, 2]])).toBeNull();
  });

  it('is saved in the Excel file; files from before it existed use the default', () => {
    const { rows, people, settings } = camp();
    const wb = buildWorkbook(HEADERS, people, { ...settings, metAtProject: 1 }, null);
    const loaded = readWorkbook(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
    expect(settingsForSheet(HEADERS, people, loaded.settings).metAtProject).toBe(1);
    const old = { ...settings } as Partial<typeof settings>;
    delete old.metAtProject;
    expect(settingsForSheet(HEADERS, buildPeople(HEADERS, rows, 'ชื่อ'), old).metAtProject).toBe(2);
  });
});
