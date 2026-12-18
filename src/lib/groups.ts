/**
 * Groups (กลุ่ม = บ้าน): one permanent split of campers + some staff for the whole camp.
 *
 * Same method as the circle solver (simulated annealing, see solver.ts), but simpler:
 * there is only one "night", groups are bigger, and the goal is BALANCE between groups.
 *
 * Cost of one group =
 *     weight x (people with a value - fair share)^2   for every value of every mixed column
 *   + weight x (skill total - fair share)^2           for every skill
 *   + HARD   x (forbidden pairs, values over maxSame, skills with nobody good enough)
 *
 * "Fair share" = what the group would get if everything were split perfectly evenly.
 */
import { groupSettingsFor } from './defaults';
import { HARD, spreadValue } from './problem';
import { IMPORTANCE_WEIGHT, skillMax, type GroupPlan, type GroupSettings, type Issue, type Person, type Settings } from './types';

interface GroupRule {
  column: string;
  weight: number;
  maxSame: number | null;
  /** codes[personId] = index into `values`, -1 = blank. */
  codes: Int32Array;
  values: string[];
  /** Average number of people with each value, per group member. */
  share: number[];
}

interface GroupSkill {
  column: string;
  weight: number;
  requireLevel: number | null;
  maxLevel: number;
  levels: Float64Array;
  /** Average level per member. */
  mean: number;
  /** How many members reach requireLevel. */
  skilledTotal: number;
}

export interface GroupProblem {
  /** Number of people in the whole sheet (person ids go up to n - 1). */
  n: number;
  names: string[];
  groupNames: string[];
  /** Ids of the people who join a group. */
  members: number[];
  /** lock[personId] = group index, or -1 when free. */
  lock: Int32Array;
  rules: GroupRule[];
  skills: GroupSkill[];
  forbidden: Uint8Array;
}

export function isGroupMember(person: Person, settings: Settings, group: GroupSettings): boolean {
  if (!settings.roleColumn) return true;
  return group.memberRoles.includes((person.attrs[settings.roleColumn] ?? '').trim());
}

export function compileGroupProblem(people: Person[], settings: Settings, group: GroupSettings): GroupProblem {
  const n = people.length;
  const members = people.filter((p) => isGroupMember(p, settings, group)).map((p) => p.id);
  const m = Math.max(1, members.length);

  const lock = new Int32Array(n).fill(-1);
  for (const id of members) {
    const g = group.locks[people[id].name];
    if (g !== undefined && g >= 0 && g < group.groupNames.length) lock[id] = g;
  }

  const rules: GroupRule[] = [];
  for (const rule of group.spreadRules) {
    const weight = IMPORTANCE_WEIGHT[rule.importance];
    if (weight === 0 && rule.maxSame === null) continue;
    const codes = new Int32Array(n).fill(-1);
    const values: string[] = [];
    const counts: number[] = [];
    for (const id of members) {
      const v = spreadValue(people[id], rule.column, settings);
      if (v === '') continue;
      let code = values.indexOf(v);
      if (code < 0) {
        code = values.push(v) - 1;
        counts.push(0);
      }
      codes[id] = code;
      counts[code]++;
    }
    rules.push({ column: rule.column, weight, maxSame: rule.maxSame, codes, values, share: counts.map((c) => c / m) });
  }

  const skills: GroupSkill[] = [];
  for (const skill of group.skills) {
    const weight = IMPORTANCE_WEIGHT[skill.importance];
    if (weight === 0 && skill.requireLevel === null) continue;
    const levels = new Float64Array(n);
    let sum = 0;
    let skilledTotal = 0;
    for (const id of members) {
      levels[id] = skill.levels[(people[id].attrs[skill.column] ?? '').trim()] ?? 0;
      sum += levels[id];
      if (skill.requireLevel !== null && levels[id] >= skill.requireLevel) skilledTotal++;
    }
    skills.push({
      column: skill.column,
      weight,
      requireLevel: skill.requireLevel,
      maxLevel: skillMax(skill),
      levels,
      mean: sum / m,
      skilledTotal,
    });
  }

  const byName = new Map(people.map((p) => [p.name, p.id]));
  const forbidden = new Uint8Array(n * n);
  for (const [x, y] of settings.forbiddenPairs) {
    const a = byName.get(x);
    const b = byName.get(y);
    if (a === undefined || b === undefined || a === b) continue;
    forbidden[a * n + b] = 1;
    forbidden[b * n + a] = 1;
  }

  return { n, names: people.map((p) => p.name), groupNames: group.groupNames, members, lock, rules, skills, forbidden };
}

/** Cost of one group (see the top of this file). Lower is better. */
export function groupCost(problem: GroupProblem, group: ArrayLike<number>): number {
  const size = group.length;
  let cost = 0;
  for (const rule of problem.rules) {
    const counts = new Array<number>(rule.values.length).fill(0);
    for (let i = 0; i < size; i++) {
      const c = rule.codes[group[i]];
      if (c >= 0) counts[c]++;
    }
    for (let v = 0; v < counts.length; v++) {
      const diff = counts[v] - rule.share[v] * size;
      cost += rule.weight * diff * diff;
      if (rule.maxSame !== null && counts[v] > rule.maxSame) cost += HARD * (counts[v] - rule.maxSame);
    }
  }
  for (const skill of problem.skills) {
    let sum = 0;
    let skilled = false;
    for (let i = 0; i < size; i++) {
      const level = skill.levels[group[i]];
      sum += level;
      if (skill.requireLevel !== null && level >= skill.requireLevel) skilled = true;
    }
    const diff = sum - skill.mean * size;
    cost += skill.weight * diff * diff;
    if (skill.requireLevel !== null && !skilled) cost += HARD;
  }
  for (let i = 0; i < size; i++) {
    const row = group[i] * problem.n;
    for (let j = i + 1; j < size; j++) if (problem.forbidden[row + group[j]]) cost += HARD;
  }
  return cost;
}

export function planCost(problem: GroupProblem, plan: GroupPlan): number {
  return plan.reduce((sum, g) => sum + groupCost(problem, g), 0);
}

/** Random start: locked people first, then everyone else into the smallest group. */
function randomStart(problem: GroupProblem, random: () => number): number[][] {
  const groups: number[][] = problem.groupNames.map(() => []);
  const free: number[] = [];
  for (const id of problem.members) {
    if (problem.lock[id] >= 0) groups[problem.lock[id]].push(id);
    else free.push(id);
  }
  for (let i = free.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [free[i], free[j]] = [free[j], free[i]];
  }
  for (const id of free) {
    let smallest = 0;
    for (let g = 1; g < groups.length; g++) if (groups[g].length < groups[smallest].length) smallest = g;
    groups[smallest].push(id);
  }
  return groups;
}

export function solveGroups(
  problem: GroupProblem,
  options: { timeLimitMs: number; random?: () => number },
): GroupPlan {
  const random = options.random ?? Math.random;
  const deadline = Date.now() + options.timeLimitMs;
  const ITERS = 40_000 + 400 * problem.members.length;

  let best = randomStart(problem, random);
  let bestCost = planCost(problem, best);
  const free = problem.members.filter((id) => problem.lock[id] < 0);
  if (free.length < 2 || best.length < 2) return best;

  // Several independent tries; keep the best. Stop early when extra tries stop helping.
  let triesWithoutGain = 0;
  while (triesWithoutGain < 6 && Date.now() < deadline) {
    const groups = randomStart(problem, random);
    const groupOf = new Int32Array(problem.n).fill(-1);
    groups.forEach((g, i) => g.forEach((id) => (groupOf[id] = i)));
    const costs = groups.map((g) => groupCost(problem, g));
    let cost = costs.reduce((a, b) => a + b, 0);
    let T = 60;
    const cool = Math.pow(0.05 / T, 1 / ITERS);
    let improved = false;

    for (let it = 0; it < ITERS; it++, T *= cool) {
      const a = free[Math.floor(random() * free.length)];
      const b = free[Math.floor(random() * free.length)];
      const ga = groupOf[a];
      const gb = groupOf[b];
      if (ga === gb) continue;
      const ia = groups[ga].indexOf(a);
      const ib = groups[gb].indexOf(b);
      groups[ga][ia] = b;
      groups[gb][ib] = a;
      const newA = groupCost(problem, groups[ga]);
      const newB = groupCost(problem, groups[gb]);
      const delta = newA + newB - costs[ga] - costs[gb];
      if (delta <= 0 || random() < Math.exp(-delta / T)) {
        costs[ga] = newA;
        costs[gb] = newB;
        groupOf[a] = gb;
        groupOf[b] = ga;
        cost += delta;
        if (cost < bestCost - 1e-6) {
          bestCost = cost;
          best = groups.map((g) => [...g]);
          improved = true;
        }
      } else {
        groups[ga][ia] = a;
        groups[gb][ib] = b;
      }
      if ((it & 1023) === 0 && Date.now() >= deadline) break;
    }
    triesWithoutGain = improved ? 0 : triesWithoutGain + 1;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Checking a plan (for the UI)
// ---------------------------------------------------------------------------

export interface GroupStats {
  size: number;
  /** counts[column][value] = number of people */
  counts: Record<string, Record<string, number>>;
  skills: Record<string, { total: number; skilled: number }>;
}

export interface GroupReport {
  issues: Issue[][];
  stats: GroupStats[];
  hardCount: number;
  softCount: number;
}

export function evaluateGroups(problem: GroupProblem, plan: GroupPlan): GroupReport {
  const { names, n } = problem;
  const even = problem.members.length / plan.length;
  const stats: GroupStats[] = [];

  const issues = plan.map((group) => {
    const list: Issue[] = [];
    const hard = (message: string, about?: Partial<Issue>) => list.push({ level: 'hard', message, ...about });
    const soft = (message: string, about?: Partial<Issue>) => list.push({ level: 'soft', message, ...about });
    const stat: GroupStats = { size: group.length, counts: {}, skills: {} };

    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        if (problem.forbidden[group[i] * n + group[j]]) hard(`คู่ต้องห้าม: ${names[group[i]]} – ${names[group[j]]}`);
      }
    }

    for (const rule of problem.rules) {
      const counts: Record<string, number> = {};
      rule.values.forEach((value, v) => {
        const count = group.filter((id) => rule.codes[id] === v).length;
        counts[value] = count;
        const fair = rule.share[v] * group.length;
        const tooMany = { column: rule.column, key: `${rule.column}:${value}`, amount: count };
        const tooFew = { column: rule.column, key: `${rule.column}:${value}:few`, amount: -count };
        if (rule.maxSame !== null && count > rule.maxSame) {
          hard(`${rule.column}: "${value}" มี ${count} คน (กำหนดไม่เกิน ${rule.maxSame})`, tooMany);
        } else if (rule.weight > 0 && count >= 2 && count > Math.ceil(fair - 1e-9)) {
          soft(`${rule.column}: "${value}" ${count} คน (เฉลี่ย ${round1(fair)})`, tooMany);
        } else if (rule.weight > 0 && count < Math.floor(fair + 1e-9)) {
          soft(`${rule.column}: "${value}" แค่ ${count} คน (เฉลี่ย ${round1(fair)})`, tooFew);
        }
      });
      stat.counts[rule.column] = counts;
    }

    for (const skill of problem.skills) {
      const total = group.reduce((sum, id) => sum + skill.levels[id], 0);
      const skilled = group.filter((id) => skill.levels[id] >= (skill.requireLevel ?? skill.maxLevel)).length;
      stat.skills[skill.column] = { total, skilled };
      if (skill.requireLevel !== null && skilled === 0) {
        hard(`${skill.column}: ไม่มีคนระดับ ${skill.requireLevel} ขึ้นไป`, { column: skill.column });
      }
      const fair = skill.mean * group.length;
      if (skill.weight > 0 && Math.abs(total - fair) > Math.max(1.5, fair * 0.15)) {
        soft(`${skill.column}: รวม ${total} (เฉลี่ย ${round1(fair)})`, {
          column: skill.column,
          key: `${skill.column}:total`,
          amount: Math.abs(total - fair),
        });
      }
    }

    if (Math.abs(group.length - even) >= 1) {
      soft(`มี ${group.length} คน (เฉลี่ย ${round1(even)})`, { key: 'size', amount: Math.abs(group.length - even) });
    }
    stats.push(stat);
    return list;
  });

  const all = issues.flat();
  return {
    issues,
    stats,
    hardCount: all.filter((i) => i.level === 'hard').length,
    softCount: all.filter((i) => i.level === 'soft').length,
  };
}

function round1(x: number): string {
  return String(Math.round(x * 10) / 10);
}

/** Settings that cannot work, shown before grouping. */
export function groupWarnings(problem: GroupProblem, people: Person[]): string[] {
  const out: string[] = [];
  const G = problem.groupNames.length;
  if (problem.members.length < G) out.push(`มีคนเข้ากลุ่ม ${problem.members.length} คน น้อยกว่าจำนวนกลุ่ม (${G})`);
  for (const skill of problem.skills) {
    if (skill.requireLevel !== null && skill.skilledTotal < G) {
      out.push(
        `${skill.column}: มีคนระดับ ${skill.requireLevel} ขึ้นไป ${skill.skilledTotal} คน ไม่พอสำหรับ ${G} กลุ่ม ลองลดระดับที่ต้องการ`,
      );
    }
  }
  if (new Set(problem.groupNames.map((x) => x.trim())).size < G || problem.groupNames.some((x) => !x.trim())) {
    out.push('ชื่อกลุ่มต้องไม่ว่างและไม่ซ้ำกัน');
  }
  for (let i = 0; i < problem.members.length; i++) {
    for (let j = i + 1; j < problem.members.length; j++) {
      const a = problem.members[i];
      const b = problem.members[j];
      if (problem.forbidden[a * problem.n + b] && problem.lock[a] >= 0 && problem.lock[a] === problem.lock[b]) {
        out.push(`${people[a].name} กับ ${people[b].name} เป็นคู่ต้องห้าม แต่ถูกล็อกไว้กลุ่มเดียวกัน`);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Between the plan and the house column
// ---------------------------------------------------------------------------

/** A plan fits when it has the right number of groups and every member exactly once. */
export function groupPlanFits(problem: GroupProblem, plan: GroupPlan): boolean {
  if (plan.length !== problem.groupNames.length) return false;
  const ids = plan.flat().sort((a, b) => a - b);
  return ids.length === problem.members.length && ids.every((id, i) => id === problem.members[i]);
}

/** People with the house column filled from the plan. The circle steps use this list. */
export function applyGroups(people: Person[], group: GroupSettings, plan: GroupPlan | null): Person[] {
  if (!plan) return people;
  const houseOf = new Map<number, string>();
  plan.forEach((ids, g) => ids.forEach((id) => houseOf.set(id, group.groupNames[g])));
  return people.map((p) =>
    houseOf.has(p.id) ? { ...p, attrs: { ...p.attrs, [group.houseColumn]: houseOf.get(p.id)! } } : p,
  );
}

/** Plan read back from the house column, or null unless every member has a known house. */
export function planFromHouses(people: Person[], settings: Settings, group: GroupSettings): GroupPlan | null {
  const plan: GroupPlan = group.groupNames.map(() => []);
  let count = 0;
  for (const p of people) {
    if (!isGroupMember(p, settings, group)) continue;
    const g = group.groupNames.indexOf((p.attrs[group.houseColumn] ?? '').trim());
    if (g < 0) return null;
    plan[g].push(p.id);
    count++;
  }
  return count > 0 ? plan : null;
}

/**
 * Locked people who were moved by hand (here or in Excel) stay locked, in their new group.
 * With `before`, only people who really changed group are followed, so a lock just added in
 * the settings (waiting for a re-run) is not undone by an unrelated swap.
 */
export function locksFollowPlan(
  locks: Record<string, number>,
  people: Person[],
  plan: GroupPlan,
  before?: GroupPlan | null,
): Record<string, number> {
  const next = { ...locks };
  plan.forEach((ids, g) =>
    ids.forEach((id) => {
      const name = people[id].name;
      if (name in next && (!before || !before[g]?.includes(id))) next[name] = g;
    }),
  );
  return next;
}

/**
 * Group settings and plan for a sheet that was just loaded.
 * `fromOurFile` = the sheet was exported by this app, so its saved locks count. When such a sheet
 * still has everyone in a house, only those locks are kept. In every other case (a new list, or new
 * people added by hand) everyone who already has a house is locked there.
 */
export function loadGroups(
  headers: string[],
  people: Person[],
  settings: Settings,
  previous: GroupSettings | undefined,
  fromOurFile: boolean,
): { group: GroupSettings; groupPlan: GroupPlan | null } {
  const group = groupSettingsFor(headers, people, settings, { ...previous, locks: undefined });
  const groupPlan = planFromHouses(people, settings, group);
  if (fromOurFile && previous && groupPlan) {
    const names = new Set(people.map((p) => p.name));
    const kept = Object.fromEntries(Object.entries(previous.locks ?? {}).filter(([name]) => names.has(name)));
    group.locks = locksFollowPlan(kept, people, groupPlan);
  } else if (groupPlan) {
    group.locks = {}; // everyone already has a group: use it as it is, free to move by hand
  }
  return { group, groupPlan };
}

export interface GroupImport {
  group: GroupSettings;
  plan: GroupPlan;
  /** Members found in the file. */
  matched: number;
  /** Members not in the file: put in the smallest groups. */
  placed: string[];
  /** Names in the file that are not in the list. */
  unknown: string[];
}

/**
 * Groups made earlier (e.g. the "สรุปกลุ่ม" sheet this app exported) applied to the current list,
 * by name. Used as they are, nobody locked. Members missing from the file go to the smallest groups.
 */
export function importGroups(
  people: Person[],
  settings: Settings,
  group: GroupSettings,
  table: { groupNames: string[]; houses: Map<string, string> },
): GroupImport {
  const used = [...new Set(table.houses.values())];
  const groupNames =
    table.groupNames.length > 0 && used.every((name) => table.groupNames.includes(name))
      ? table.groupNames
      : used.sort((a, b) => a.localeCompare(b, 'th', { numeric: true }));
  const plan: GroupPlan = groupNames.map(() => []);
  const missing: Person[] = [];
  for (const p of people) {
    if (!isGroupMember(p, settings, group)) continue;
    const g = groupNames.indexOf(table.houses.get(p.name) ?? '');
    if (g >= 0) plan[g].push(p.id);
    else missing.push(p);
  }
  for (const p of missing) {
    const smallest = plan.reduce((best, ids, g) => (ids.length < plan[best].length ? g : best), 0);
    plan[smallest].push(p.id);
  }
  const names = new Set(people.map((p) => p.name));
  return {
    group: { ...group, groupNames, locks: {} },
    plan,
    matched: plan.flat().length - missing.length,
    placed: missing.map((p) => p.name),
    unknown: [...table.houses.keys()].filter((name) => !names.has(name)),
  };
}
