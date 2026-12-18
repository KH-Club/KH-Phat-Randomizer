/**
 * Checking a finished result (หน้า "ตรวจผล"): correct one person's data, see which problems that
 * causes, and suggest swaps. Nothing here makes new groups or circles: everyone stays where they
 * are until the user picks a swap.
 */
import { guessSkillLevel } from './defaults';
import { applyGroups, compileGroupProblem, evaluateGroups, isGroupMember, planCost, type GroupProblem } from './groups';
import { recommendLeaders } from './leaders';
import { compileProblem, type Problem } from './problem';
import { evaluatePlan } from './scoring';
import { NO_LEADER, skillMax, type GroupPlan, type GroupSettings, type Issue, type Person, type Plan, type Settings } from './types';

// ---------------------------------------------------------------------------
// Problems, and which of them are new
// ---------------------------------------------------------------------------

export interface Problems {
  /** groups[group] */
  groups: Issue[][];
  /** circles[night][circle] */
  circles: Issue[][][];
}

const conflicts = (list: Issue[]) => list.filter((i) => i.key !== NO_LEADER);

const groupConflicts = (problem: GroupProblem, plan: GroupPlan) => evaluateGroups(problem, plan).issues.map(conflicts);
const circleConflicts = (problem: Problem, plan: Plan) => evaluatePlan(problem, plan).issues.map((day) => day.map(conflicts));

/** A result with its problems. */
export interface Checked extends Problems {
  /** With the houses of the group plan filled in. */
  people: Person[];
  groupPlan: GroupPlan | null;
  plan: Plan | null;
}

/** Every problem in the groups and the circles. `people` = as in the sheet, without the plan's houses. */
export function checkResult(
  people: Person[],
  settings: Settings,
  group: GroupSettings,
  groupPlan: GroupPlan | null,
  plan: Plan | null,
): Checked {
  const housed = applyGroups(people, group, groupPlan);
  return {
    groups: groupPlan ? groupConflicts(compileGroupProblem(people, settings, group), groupPlan) : [],
    circles: plan ? circleConflicts(compileProblem(housed, settings), plan) : [],
    people: housed,
    groupPlan,
    plan,
  };
}

const keyOf = (issue: Issue) => issue.key ?? issue.message;

/** Issues of one group or circle that were not there before, or got worse. */
export function newIssues(before: Issue[] | undefined, after: Issue[]): Issue[] {
  return after.filter(
    (now) =>
      !before?.some(
        (old) =>
          keyOf(old) === keyOf(now) &&
          (old.level === 'hard' || now.level === 'soft') &&
          // The 0.5: an average may shift a little for everyone when one person changes.
          (now.amount ?? 0) <= (old.amount ?? 0) + 0.5,
      ),
  );
}

/**
 * Problems caused by what changed between two checks of the same people.
 * One corrected person also moves the averages a little, which can tip a circle that has nothing to
 * do with them over the line. That is not caused by the change, so a group or circle with the same
 * people and the same data only counts when it breaks a hard rule (e.g. two people now meet twice).
 */
export function problemsCausedBy(before: Checked, now: Checked): Problems {
  const changed = new Set(
    now.people.filter((p, i) => Object.entries(p.attrs).some(([column, v]) => before.people[i]?.attrs[column] !== v)).map((p) => p.id),
  );
  const caused = (issues: Issue[], old: Issue[] | undefined, members: number[], oldMembers: number[] = []) => {
    const touched = members.length !== oldMembers.length || members.some((id) => changed.has(id) || !oldMembers.includes(id));
    return newIssues(old, issues).filter((i) => touched || i.level === 'hard');
  };
  return {
    groups: now.groups.map((list, g) => caused(list, before.groups[g], now.groupPlan![g], before.groupPlan?.[g])),
    circles: now.circles.map((day, d) =>
      day.map((list, g) => caused(list, before.circles[d]?.[g], now.plan!.circles[d][g], before.plan?.circles[d]?.[g])),
    ),
  };
}

// ---------------------------------------------------------------------------
// Correcting a person's data
// ---------------------------------------------------------------------------

export interface Edit {
  name: string;
  column: string;
  from: string;
  to: string;
}

/** Cells that differ between two versions of the same sheet. */
export function listEdits(headers: string[], before: string[][], after: string[][], nameColumn: string): Edit[] {
  const nameAt = Math.max(0, headers.indexOf(nameColumn));
  return after.flatMap((row, r) =>
    headers.flatMap((column, c) => {
      const from = before[r]?.[c] ?? '';
      const to = row[c] ?? '';
      return from === to ? [] : [{ name: row[nameAt], column, from, to }];
    }),
  );
}

export interface Sheet {
  headers: string[];
  rows: string[][];
  settings: Settings;
  group: GroupSettings;
  groupPlan: GroupPlan | null;
}

/**
 * Changes one cell and keeps the groups as they are. A new role can mean that the person joins the
 * groups (goes to their house, or else the smallest group) or leaves them.
 * Not for the name and house columns: those are tied to the plans.
 */
export function editPerson(
  { headers, rows, settings, group, groupPlan }: Sheet,
  person: Person,
  column: string,
  value: string,
): Pick<Sheet, 'rows' | 'group' | 'groupPlan'> {
  const text = value.trim();
  const nameAt = Math.max(0, headers.indexOf(settings.nameColumn));
  const set = (list: string[][], header: string, cell: string) => {
    const at = headers.indexOf(header);
    return list.map((row) => (row[nameAt] === person.name ? headers.map((_, i) => (i === at ? cell : (row[i] ?? ''))) : row));
  };
  let nextRows = set(rows, column, text);
  let nextGroup = group;
  let nextPlan = groupPlan;

  // A word the skill has not seen yet would silently count as "cannot".
  if (text !== '' && group.skills.some((s) => s.column === column && !(text in s.levels))) {
    nextGroup = {
      ...group,
      skills: group.skills.map((s) =>
        s.column === column ? { ...s, levels: { ...s.levels, [text]: Math.min(skillMax(s), guessSkillLevel(text)) } } : s,
      ),
    };
  }

  const was = isGroupMember(person, settings, group);
  const is = isGroupMember({ ...person, attrs: { ...person.attrs, [column]: text } }, settings, group);
  if (was && !is) {
    const locks = { ...nextGroup.locks };
    delete locks[person.name];
    nextGroup = { ...nextGroup, locks };
    nextPlan = groupPlan?.map((ids) => ids.filter((id) => id !== person.id)) ?? null;
    if (groupPlan) nextRows = set(nextRows, group.houseColumn, '');
  } else if (!was && is && groupPlan) {
    const house = group.groupNames.indexOf((person.attrs[group.houseColumn] ?? '').trim());
    const smallest = groupPlan.reduce((best, ids, g) => (ids.length < groupPlan[best].length ? g : best), 0);
    nextPlan = groupPlan.map((ids, g) => (g === (house >= 0 ? house : smallest) ? [...ids, person.id] : ids));
  }
  return { rows: nextRows, group: nextGroup, groupPlan: nextPlan };
}

// ---------------------------------------------------------------------------
// Swaps
// ---------------------------------------------------------------------------

/**
 * People trading places: each one takes the place of the next, and the last takes the place of the
 * first. Two people = a normal swap.
 */
export type Chain = number[];

function trade(places: number[][], chain: Chain): number[][] {
  const takenBy = new Map(chain.map((p, i) => [chain[(i + 1) % chain.length], p]));
  return places.map((ids) => ids.map((p) => takenBy.get(p) ?? p));
}

/** Groups after these people trade places. */
export const swapInGroups = (plan: GroupPlan, chain: Chain): GroupPlan => trade(plan, chain);

/**
 * Circles after these people trade places on one night. Leaders who left their circle are
 * re-picked; circles that had no leader stay without one.
 */
export function swapInCircles(problem: Problem, plan: Plan, night: number, chain: Chain): Plan {
  const circles = plan.circles.map((day, d) => (d === night ? trade(day, chain) : day));
  const leaders = recommendLeaders(problem, { circles, leaders: plan.leaders }, { nights: [night], keepValid: true });
  return {
    circles,
    leaders: leaders.map((day, d) => day.map((p, g) => ((plan.leaders[d]?.[g] ?? null) === null ? null : p))),
  };
}

export interface Count {
  hard: number;
  soft: number;
}

const countIssues = (list: Issue[]): Count => {
  const hard = list.filter((i) => i.level === 'hard').length;
  return { hard, soft: list.length - hard };
};

export const countProblems = (p: Problems): Count => countIssues([...p.groups.flat(), ...p.circles.flat(2)]);

/** Below 0 when `a` is better: hard rules first, then the softer ones. */
const compare = (a: Count, b: Count) => a.hard - b.hard || a.soft - b.soft;

export interface Suggestion {
  /** The first person is in the group or circle with the problem. */
  chain: Chain;
  /** Group or circle of each person in the chain, before the swap. */
  from: number[];
  /** Problems in the whole result after the swap. */
  after: Count;
  /** Problems this swap would cause that are not there now. */
  causes: { night: number | null; place: number; issue: Issue }[];
}

/** New problems anywhere, when `after` is the result of a swap. */
function causedBy(before: Problems, after: Problems): Suggestion['causes'] {
  return [
    ...after.groups.flatMap((list, g) => newIssues(before.groups[g], list).map((issue) => ({ night: null, place: g, issue }))),
    ...after.circles.flatMap((day, d) =>
      day.flatMap((list, g) => newIssues(before.circles[d]?.[g], list).map((issue) => ({ night: d, place: g, issue }))),
    ),
  ];
}

interface Try {
  chain: Chain;
  from: number[];
  result: Problems;
  after: Count;
  /** The solver's cost, which knows how important each column is. Breaks ties, lower is better. */
  cost: number;
}

const bestFirst = (a: Try, b: Try) => compare(a.after, b.after) || a.cost - b.cost;

const toSuggestion = (now: Problems, { chain, from, after, result }: Try): Suggestion => ({
  chain,
  from,
  after,
  causes: causedBy(now, result),
});

/**
 * Best swaps for one circle: someone in it trades places with someone else that night. Locked
 * people stay. When no swap leaves fewer problems in total, it looks for three people trading places.
 */
export function suggestCircleSwaps(
  problem: Problem,
  plan: Plan,
  now: Problems,
  night: number,
  circle: number,
  limit = 3,
): Suggestion[] {
  const { n, pairSoft } = problem;
  const day = plan.circles[night];
  const total = countProblems(now);
  const here = countIssues(now.circles[night][circle]);
  const free = (p: number) => (problem.lockedCircle[night]?.[p] ?? -1) < 0;
  const pairCost = (ids: number[]) => ids.reduce((sum, p, i) => sum + ids.slice(i + 1).reduce((s, q) => s + pairSoft[p * n + q], 0), 0);
  const attempt = (chain: Chain, from: number[]): Try => {
    const circles = plan.circles.map((c, d) => (d === night ? trade(c, chain) : c));
    const result = { groups: now.groups, circles: circleConflicts(problem, { circles, leaders: plan.leaders }) };
    const cost = from.reduce((sum, g) => sum + pairCost(circles[night][g]) - pairCost(day[g]), 0);
    return { chain, from, result, after: countProblems(result), cost };
  };
  /** Everyone who may move and is not in these circles, with their circle. */
  const others = (...not: number[]) => day.flatMap((ids, g) => (not.includes(g) ? [] : ids.filter(free).map((p) => ({ p, g }))));

  // Swaps that help this circle itself.
  const helps = day[circle]
    .filter(free)
    .flatMap((a) => others(circle).map(({ p, g }) => attempt([a, p], [circle, g])))
    .filter((t) => compare(countIssues(t.result.circles[night][circle]), here) < 0);
  const swaps = helps.filter((t) => compare(t.after, total) < 0).sort(bestFirst);
  if (swaps.length > 0) return swaps.slice(0, limit).map((t) => toSuggestion(now, t));

  // b comes here as in those swaps, but a goes to the circle of a third person c, and c to b's circle.
  return helps
    .flatMap(({ chain: [a, b], from: [, g] }) => others(circle, g).map((c) => attempt([a, c.p, b], [circle, c.g, g])))
    .filter((t) => compare(t.after, total) < 0)
    .sort(bestFirst)
    .slice(0, limit)
    .map((t) => toSuggestion(now, t));
}

/**
 * Best swaps for one group. Changing groups also changes the houses in the circles, so problems
 * there count too.
 */
export function suggestGroupSwaps(
  sheet: { people: Person[]; settings: Settings; group: GroupSettings; plan: Plan | null },
  problem: GroupProblem,
  groupPlan: GroupPlan,
  now: Problems,
  target: number,
  limit = 3,
): Suggestion[] {
  const { people, settings, group, plan } = sheet;
  const total = countProblems(now);
  const here = countIssues(now.groups[target]);
  const free = (p: number) => problem.lock[p] < 0;
  const tries = groupPlan[target].filter(free).flatMap((a) =>
    groupPlan.flatMap((other, g) =>
      g === target
        ? []
        : other.filter(free).flatMap((b): Try[] => {
            const next = trade(groupPlan, [a, b]);
            const groups = groupConflicts(problem, next);
            if (compare(countIssues(groups[target]), here) >= 0) return [];
            const circles = plan ? circleConflicts(compileProblem(applyGroups(people, group, next), settings), plan) : [];
            const result = { groups, circles };
            return [{ chain: [a, b], from: [target, g], result, after: countProblems(result), cost: planCost(problem, next) }];
          }),
    ),
  );
  return tries
    .filter((t) => compare(t.after, total) < 0)
    .sort(bestFirst)
    .slice(0, limit)
    .map((t) => toSuggestion(now, t));
}
