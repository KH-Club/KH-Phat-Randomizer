/**
 * Rotation (เวียนโครง): which project each group goes to on each day. One project per day,
 * and one project can take several groups.
 *
 * Hard rules (must hold):   project open that day, min/max groups per day, forbidden order
 *                           on consecutive days, cells locked by the user.
 * Wishes, strongest first:  1. Do not return to a project before seeing the others. When there are
 *                              more days than projects, repeats are unavoidable and spread evenly.
 *                           2. Every two groups meet (same project, same day) at least once
 *                              (settings.meetAll).
 *                           3. Not the same project two days in a row.
 *                           4. Spread the groups over the open projects each day, and do not let
 *                              the same groups meet again and again.
 *
 * 2 comes before 3 because they work against each other: with 8 groups and a project that needs 4 of
 * them every day, never staying two days splits the groups into two halves that never meet. A few
 * stays fix that. To forbid them for one project, add it to noConsecutive as "X after X" (hard).
 *
 * The table is small, so every try simply re-scores the whole table.
 */
import { HARD } from './problem';
import type { Issue, RotationPlan, RotationSettings } from './types';

const REPEAT = 100;
const NOT_MET = 15;
const SAME_AS_YESTERDAY = 12;
/** Times (groups above an even spread)³, so meeting happens in small numbers, not all in one place. */
const CROWDED = 0.5;
const UNEVEN = 0.25;
const MET_AGAIN = 0.25;

export const cellKey = (day: number, group: number) => `${day}:${group}`;

interface RotationProblem {
  days: number;
  groups: number;
  /** Number of projects. */
  P: number;
  min: number[];
  max: number[];
  open: boolean[][]; // open[day][project]
  openList: number[][];
  /** noNext[from * P + to] = 1 when `to` must not follow `from`. */
  noNext: Uint8Array;
  /** Most visits one group should make to one project: 1 unless days > projects. */
  fairVisits: number;
  meetAll: boolean;
}

function compile(settings: RotationSettings, groups: number): RotationProblem {
  const { days, projects } = settings;
  const P = projects.length;
  const index = new Map(projects.map((p, i) => [p.id, i]));
  const open = Array.from({ length: days }, (_, d) => projects.map((p) => !p.closedDays.includes(d)));
  const noNext = new Uint8Array(P * P);
  for (const rule of settings.noConsecutive) {
    const a = index.get(rule.from);
    const b = index.get(rule.to);
    if (a === undefined || b === undefined) continue;
    noNext[a * P + b] = 1;
    if (rule.bothWays) noNext[b * P + a] = 1;
  }
  return {
    days,
    groups,
    P,
    min: projects.map((p) => p.min),
    max: projects.map((p) => p.max ?? Infinity),
    open,
    openList: open.map((row) => row.flatMap((ok, p) => (ok ? [p] : []))),
    noNext,
    fairVisits: Math.max(1, Math.ceil(days / Math.max(1, P))),
    meetAll: settings.meetAll ?? true,
  };
}

/** grid[day * groups + group] = project index, or -1 when empty. */
function tableCost(pr: RotationProblem, grid: Int32Array): number {
  const { days, groups, P } = pr;
  let cost = 0;
  const load = new Int32Array(P);
  // Groups at the same project today, as linked lists: newest[project], then earlier[group], ...
  const newest = new Int32Array(P);
  const earlier = new Int32Array(groups);
  const met = new Int32Array(groups * groups);
  if (pr.meetAll) cost += (NOT_MET * groups * (groups - 1)) / 2;
  for (let d = 0; d < days; d++) {
    load.fill(0);
    newest.fill(-1);
    for (let g = 0; g < groups; g++) {
      const p = grid[d * groups + g];
      if (p < 0) continue;
      load[p]++;
      if (!pr.open[d][p]) cost += HARD;
      if (!pr.meetAll) continue;
      for (let other = newest[p]; other >= 0; other = earlier[other]) {
        const before = met[other * groups + g]++;
        cost += before === 0 ? -NOT_MET : MET_AGAIN * (2 * before - 1); // sums to (times - 1)²
      }
      earlier[g] = newest[p];
      newest[p] = g;
    }
    const even = groups / Math.max(1, pr.openList[d].length);
    for (const p of pr.openList[d]) {
      if (load[p] < pr.min[p]) cost += HARD * (pr.min[p] - load[p]);
      if (load[p] > pr.max[p]) cost += HARD * (load[p] - pr.max[p]);
      cost += UNEVEN * (load[p] - even) * (load[p] - even);
      const extra = load[p] - Math.ceil(even);
      if (extra > 0) cost += CROWDED * extra * extra * extra;
    }
  }
  const visits = new Int32Array(P);
  const bestDistinct = Math.min(days, P);
  for (let g = 0; g < groups; g++) {
    visits.fill(0);
    let distinct = 0;
    for (let d = 0; d < days; d++) {
      const p = grid[d * groups + g];
      if (p < 0) continue;
      if (visits[p]++ === 0) distinct++;
      if (visits[p] > pr.fairVisits) cost += REPEAT;
      if (d > 0) {
        const before = grid[(d - 1) * groups + g];
        if (before >= 0 && pr.noNext[before * P + p]) cost += HARD;
        else if (before === p) cost += SAME_AS_YESTERDAY;
      }
    }
    cost += REPEAT * (bestDistinct - distinct);
  }
  return cost;
}

export function solveRotation(
  settings: RotationSettings,
  groups: number,
  options: { timeLimitMs: number; random?: () => number },
): RotationPlan {
  const random = options.random ?? Math.random;
  const deadline = Date.now() + options.timeLimitMs;
  const pr = compile(settings, groups);
  const { days, P } = pr;
  const ids = settings.projects.map((p) => p.id);
  const pick = (n: number) => Math.floor(random() * n);

  const locked = new Int32Array(days * groups).fill(-1);
  const free: number[] = [];
  for (let d = 0; d < days; d++) {
    for (let g = 0; g < groups; g++) {
      const p = ids.indexOf(settings.locks[cellKey(d, g)] ?? '');
      const cell = d * groups + g;
      locked[cell] = p;
      if (p < 0 && pr.openList[d].length > 0) free.push(cell);
    }
  }
  const start = () => {
    const grid = Int32Array.from(locked);
    for (const cell of free) {
      const options = pr.openList[Math.floor(cell / groups)];
      grid[cell] = options[pick(options.length)];
    }
    return grid;
  };

  let best = start();
  let bestCost = tableCost(pr, best);
  const ITERS = 4000 + 400 * free.length;
  let triesWithoutGain = 0;
  while (P > 0 && free.length > 0 && triesWithoutGain < 20 && Date.now() < deadline) {
    const grid = start();
    let cost = tableCost(pr, grid);
    let improved = false;
    let T = 300;
    const cool = Math.pow(0.1 / T, 1 / ITERS);
    for (let it = 0; it < ITERS; it++, T *= cool) {
      const cell = free[pick(free.length)];
      const day = Math.floor(cell / groups);
      const old = grid[cell];
      // Half the time change one cell, half the time swap two groups on the same day.
      let other = -1;
      if (random() < 0.5) {
        const candidate = day * groups + pick(groups);
        if (locked[candidate] < 0 && grid[candidate] !== old) other = candidate;
      }
      if (other >= 0) {
        grid[cell] = grid[other];
        grid[other] = old;
      } else {
        grid[cell] = pr.openList[day][pick(pr.openList[day].length)];
        if (grid[cell] === old) continue;
      }
      const next = tableCost(pr, grid);
      if (next <= cost || random() < Math.exp((cost - next) / T)) {
        cost = next;
        if (cost < bestCost - 1e-6) {
          bestCost = cost;
          best = Int32Array.from(grid);
          improved = true;
        }
      } else if (other >= 0) {
        grid[other] = grid[cell];
        grid[cell] = old;
      } else {
        grid[cell] = old;
      }
      if ((it & 255) === 0 && Date.now() >= deadline) break;
    }
    triesWithoutGain = improved ? 0 : triesWithoutGain + 1;
  }

  return Array.from({ length: days }, (_, d) =>
    Array.from({ length: groups }, (_, g) => ids[best[d * groups + g]] ?? null),
  );
}

/** Locked cells + whatever the plan has, resized to the current number of days and groups. */
export function currentTable(settings: RotationSettings, groups: number, plan: RotationPlan | null): RotationPlan {
  const known = new Set(settings.projects.map((p) => p.id));
  return Array.from({ length: settings.days }, (_, d) =>
    Array.from({ length: groups }, (_, g) => {
      const id = settings.locks[cellKey(d, g)] ?? plan?.[d]?.[g] ?? null;
      return id !== null && known.has(id) ? id : null;
    }),
  );
}

/** Locked cells edited in Excel stay locked, with the new project. */
export function locksFollowTable(locks: Record<string, string>, table: RotationPlan): Record<string, string> {
  return Object.fromEntries(
    Object.entries(locks).map(([key, id]) => {
      const [d, g] = key.split(':').map(Number);
      return [key, table[d]?.[g] ?? id];
    }),
  );
}

/** meetings[a][b] = days that groups a and b are at the same project. */
export function countMeetings(table: RotationPlan, groups: number): number[][] {
  return Array.from({ length: groups }, (_, a) =>
    Array.from({ length: groups }, (_, b) => (a === b ? 0 : table.filter((day) => day[a] !== null && day[a] === day[b]).length)),
  );
}

export interface RotationReport {
  issues: Issue[];
  /** Cells to highlight: cellKey -> worst level. */
  cells: Map<string, Issue['level']>;
  hardCount: number;
  softCount: number;
  empty: number;
  meetings: number[][];
  /** Pairs of groups (by index) that never meet. */
  unmet: [number, number][];
}

export function evaluateRotation(settings: RotationSettings, groupNames: string[], table: RotationPlan): RotationReport {
  const pr = compile(settings, groupNames.length);
  const { P } = pr;
  const names = settings.projects.map((p) => p.name);
  const at = (d: number, g: number) => settings.projects.findIndex((p) => p.id === table[d][g]);
  const issues: Issue[] = [];
  const cells = new Map<string, Issue['level']>();
  const add = (level: Issue['level'], message: string, where: [number, number][]) => {
    issues.push({ level, message });
    for (const [d, g] of where) {
      const key = cellKey(d, g);
      if (level === 'hard' || !cells.has(key)) cells.set(key, level);
    }
  };
  let empty = 0;

  for (let d = 0; d < pr.days; d++) {
    const at_d = groupNames.map((_, g) => at(d, g));
    const dayEmpty = at_d.filter((p) => p < 0).length;
    empty += dayEmpty;
    for (let p = 0; p < P; p++) {
      const where = at_d.flatMap((q, g): [number, number][] => (q === p ? [[d, g]] : []));
      if (!pr.open[d][p]) {
        if (where.length > 0) add('hard', `วันที่ ${d + 1}: ${names[p]} ปิด แต่มีกลุ่มไป`, where);
        continue;
      }
      if (where.length > pr.max[p]) {
        add('hard', `วันที่ ${d + 1}: ${names[p]} มี ${where.length} กลุ่ม (รับได้ ${pr.max[p]})`, where);
      }
      if (where.length < pr.min[p] && dayEmpty === 0) {
        add('hard', `วันที่ ${d + 1}: ${names[p]} มี ${where.length} กลุ่ม (ต้องการอย่างน้อย ${pr.min[p]})`, []);
      }
    }
  }

  groupNames.forEach((name, g) => {
    const visits = new Map<number, number[]>();
    for (let d = 0; d < pr.days; d++) {
      const p = at(d, g);
      if (p < 0) continue;
      visits.set(p, [...(visits.get(p) ?? []), d]);
      const before = d > 0 ? at(d - 1, g) : -1;
      if (before >= 0 && pr.noNext[before * P + p]) {
        add('hard', `${name}: ${names[before]} → ${names[p]} ติดกัน (วันที่ ${d}–${d + 1})`, [[d - 1, g], [d, g]]);
      } else if (before === p) {
        add('soft', `${name}: ไป ${names[p]} สองวันติด (วันที่ ${d}–${d + 1})`, [[d - 1, g], [d, g]]);
      }
    }
    const missed = names.filter((_, p) => !visits.has(p));
    for (const [p, days] of visits) {
      if (days.length < 2) continue;
      // A repeat is fine once the group has seen every project and visits are spread evenly.
      if (days.length > pr.fairVisits || (missed.length > 0 && empty === 0)) {
        const note = missed.length > 0 ? ` แต่ยังไม่ได้ไป ${missed.join(', ')}` : '';
        add('soft', `${name}: ไป ${names[p]} ${days.length} ครั้ง${note}`, days.map((d) => [d, g]));
      }
    }
  });

  const meetings = countMeetings(table, groupNames.length);
  const unmet = meetings.flatMap((row, a) => row.flatMap((n, b): [number, number][] => (a < b && n === 0 ? [[a, b]] : [])));
  // No point in asking for it when every project takes only one group.
  const canMeet = pr.openList.some((open) => open.some((p) => pr.max[p] >= 2));
  if (pr.meetAll && canMeet && empty === 0 && unmet.length > 0) {
    const list = unmet.slice(0, 8).map(([a, b]) => `${groupNames[a]} กับ ${groupNames[b]}`).join(', ');
    add('soft', `กลุ่มที่ยังไม่ได้เจอกัน ${unmet.length} คู่: ${list}${unmet.length > 8 ? ', …' : ''}`, []);
  }

  return {
    issues,
    cells,
    meetings,
    unmet,
    hardCount: issues.filter((i) => i.level === 'hard').length,
    softCount: issues.filter((i) => i.level === 'soft').length,
    empty,
  };
}

/** Settings that cannot work, shown before making the table. */
export function rotationWarnings(settings: RotationSettings, groups: number): string[] {
  const out: string[] = [];
  if (settings.projects.length === 0) return ['ยังไม่มีโครง เพิ่มโครงก่อน'];
  const pr = compile(settings, groups);
  for (let d = 0; d < pr.days; d++) {
    const open = pr.openList[d];
    if (open.length === 0) {
      out.push(`วันที่ ${d + 1}: ทุกโครงปิด`);
      continue;
    }
    const room = open.reduce((s, p) => s + pr.max[p], 0);
    const need = open.reduce((s, p) => s + pr.min[p], 0);
    if (room < groups) out.push(`วันที่ ${d + 1}: โครงที่เปิดรับได้รวม ${room} กลุ่ม แต่มี ${groups} กลุ่ม`);
    if (need > groups) out.push(`วันที่ ${d + 1}: โครงต้องการรวมอย่างน้อย ${need} กลุ่ม แต่มีแค่ ${groups} กลุ่ม`);
  }
  for (const p of settings.projects) {
    if (p.max !== null && p.max < p.min) out.push(`${p.name}: จำนวนสูงสุดน้อยกว่าขั้นต่ำ`);
  }
  if (new Set(settings.projects.map((p) => p.name.trim())).size < settings.projects.length) {
    out.push('ชื่อโครงซ้ำกัน ตารางใน Excel จะอ่านกลับมาไม่ถูก');
  }
  return out;
}
