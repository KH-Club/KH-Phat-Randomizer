/**
 * Turns (people + settings) into a "compiled" problem: plain number arrays
 * that the solver and the checker can read quickly.
 *
 * Nothing here is specific to one camp: every rule comes from Settings.
 */
import { IMPORTANCE_WEIGHT, type CircleLock, type NightRule, type Person, type Plan, type Settings } from './types';

/** Cost of breaking a hard rule. Much bigger than any soft cost, so hard rules win. */
export const HARD = 1000;

/** Soft cost per pair of staff in the same circle, on nights with staffEveryCircle. */
export const STAFF_PAIR_WEIGHT = 6;

/** Most a pair can cost for meeting at the projects, in times the average, so it never outweighs a hard rule. */
const MAX_TIMES_AVERAGE = 4;

/** where[person][day] = id of the project they are at, or null when unknown (see projectDays.ts). */
export type Whereabouts = (string | null)[][];

export interface CompiledRule {
  column: string;
  weight: number;
  maxSame: number | null;
  /** codes[personId] = index into `values`, or -1 when the cell is blank. */
  codes: Int32Array;
  values: string[];
  /** How many people have each value. */
  valueCounts: number[];
}

export interface Problem {
  n: number;
  nights: number;
  /** Size of each circle (the same every night). */
  circleSizes: number[];
  names: string[];
  isStaff: Uint8Array;
  staffCount: number;
  rules: CompiledRule[];
  /** forbidden[a * n + b] = 1 when a and b must not share a circle. */
  forbidden: Uint8Array;
  /** Soft cost for a and b sharing a circle, from the spread rules and projectDays: pairSoft[a * n + b]. */
  pairSoft: Float64Array;
  /** Days a and b are at the same project: projectDays[a * n + b]. null = no rotation table. */
  projectDays: Uint8Array | null;
  avoidRepeat: boolean;
  nightRules: NightRule[];
  /** lockedCircle[night][personId] = circle the person must sit in that night, or -1. */
  lockedCircle: Int32Array[];
}

/** Number of circles and their sizes, e.g. 50 people, size 4 -> 12 circles: 2 of 5 and 10 of 4. */
export function circleSizesFor(peopleCount: number, minSize: number): number[] {
  const size = Math.max(1, Math.floor(minSize));
  const count = Math.max(1, Math.floor(peopleCount / size));
  const base = Math.floor(peopleCount / count);
  const extra = peopleCount % count;
  return Array.from({ length: count }, (_, i) => (i < extra ? base + 1 : base));
}

export function isStaffPerson(person: Person, settings: Settings): boolean {
  if (!settings.roleColumn) return false;
  return settings.staffRoles.includes(person.attrs[settings.roleColumn] ?? '');
}

/** Label used for every staff role once they are merged (see spreadValue). */
export const STAFF_LABEL = 'สตาฟ';

/**
 * The value a spread rule compares for one person.
 * In the role column all staff roles count as one value, so สตาฟโครง and สตาฟฝ่าย are
 * both just "สตาฟ". Every other column uses the cell as it is. "" = blank.
 */
export function spreadValue(person: Person, column: string, settings: Settings): string {
  if (column === settings.roleColumn && isStaffPerson(person, settings)) return STAFF_LABEL;
  return (person.attrs[column] ?? '').trim();
}

/** NightRule for night d, with a safe default when the list is shorter than `nights`. */
export function nightRule(settings: Pick<Settings, 'nightRules'>, d: number): NightRule {
  return settings.nightRules[d] ?? { staffEveryCircle: false, leaderPrefersStaff: false };
}

/** days[a * n + b] = number of days a and b are at the same project. */
export function countProjectDays(where: Whereabouts): Uint8Array {
  const n = where.length;
  const days = new Uint8Array(n * n);
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      let count = 0;
      for (let d = 0; d < where[a].length; d++) if (where[a][d] !== null && where[a][d] === where[b][d]) count++;
      days[a * n + b] = count;
      days[b * n + a] = count;
    }
  }
  return days;
}

/** Days the average pair of people is at the same project. */
export const averageProjectDays = (days: Uint8Array, n: number) =>
  days.reduce((sum, v) => sum + v, 0) / Math.max(1, n * (n - 1));

/** `where` = the project everyone is at each day, when there is a rotation table. */
export function compileProblem(people: Person[], settings: Settings, where?: Whereabouts | null): Problem {
  const n = people.length;
  const names = people.map((p) => p.name);

  const isStaff = new Uint8Array(n);
  people.forEach((p, i) => (isStaff[i] = isStaffPerson(p, settings) ? 1 : 0));

  const rules: CompiledRule[] = [];
  for (const rule of settings.spreadRules) {
    const weight = IMPORTANCE_WEIGHT[rule.importance];
    if (weight === 0 && rule.maxSame === null) continue;
    const values: string[] = [];
    const valueCounts: number[] = [];
    const index = new Map<string, number>();
    const codes = new Int32Array(n).fill(-1);
    people.forEach((p, i) => {
      const v = spreadValue(p, rule.column, settings);
      if (v === '') return; // blank never counts as "same"
      let code = index.get(v);
      if (code === undefined) {
        code = values.length;
        index.set(v, code);
        values.push(v);
        valueCounts.push(0);
      }
      codes[i] = code;
      valueCounts[code]++;
    });
    rules.push({ column: rule.column, weight, maxSame: rule.maxSame, codes, values, valueCounts });
  }

  const pairSoft = new Float64Array(n * n);
  for (const rule of rules) {
    if (rule.weight === 0) continue;
    for (let a = 0; a < n; a++) {
      const ca = rule.codes[a];
      if (ca < 0) continue;
      for (let b = a + 1; b < n; b++) {
        if (rule.codes[b] === ca) {
          pairSoft[a * n + b] += rule.weight;
          pairSoft[b * n + a] += rule.weight;
        }
      }
    }
  }

  const projectDays = where ? countProjectDays(where) : null;
  const metWeight = IMPORTANCE_WEIGHT[settings.metAtProject];
  if (projectDays && metWeight > 0) {
    // A pair who met as often as the average pair costs as much as sharing a value of a column with
    // the same importance. So a level means the same in a camp with many or few days. Squared, to
    // separate the pairs who met most often first.
    const average = Math.max(1, averageProjectDays(projectDays, n));
    for (let i = 0; i < n * n; i++) {
      pairSoft[i] += metWeight * Math.min(MAX_TIMES_AVERAGE, projectDays[i] / average) ** 2;
    }
  }

  const byName = new Map(names.map((name, i) => [name, i]));
  const forbidden = new Uint8Array(n * n);
  for (const [x, y] of settings.forbiddenPairs) {
    const a = byName.get(x);
    const b = byName.get(y);
    if (a === undefined || b === undefined || a === b) continue;
    forbidden[a * n + b] = 1;
    forbidden[b * n + a] = 1;
  }

  const circleSizes = circleSizesFor(n, settings.circleSize);
  const lockedCircle = Array.from({ length: settings.nights }, () => new Int32Array(n).fill(-1));
  const lockedCount = lockedCircle.map(() => new Int32Array(circleSizes.length));
  for (const lock of settings.circleLocks ?? []) {
    const id = byName.get(lock.name);
    const { night: d, circle: g } = lock;
    // Skip locks that no longer fit (see settingsWarnings): unknown name, night or circle, or a full circle.
    if (id === undefined || d >= settings.nights || g >= circleSizes.length || lockedCircle[d][id] >= 0) continue;
    if (lockedCount[d][g] >= circleSizes[g]) continue;
    lockedCircle[d][id] = g;
    lockedCount[d][g]++;
  }

  return {
    n,
    nights: settings.nights,
    circleSizes,
    names,
    isStaff,
    staffCount: isStaff.reduce((s, v) => s + v, 0),
    rules,
    forbidden,
    pairSoft,
    projectDays,
    avoidRepeat: settings.avoidRepeat,
    nightRules: Array.from({ length: settings.nights }, (_, d) => nightRule(settings, d)),
    lockedCircle,
  };
}

/**
 * Locks follow people who were moved by hand: if a locked person changed circle between
 * `before` and `after`, the lock moves with them. Without `before` (a plan loaded from Excel)
 * every lock is set to where the person sits in `after`.
 */
export function circleLocksFollowPlan(
  locks: CircleLock[],
  people: Person[],
  after: Plan,
  before?: Plan | null,
): CircleLock[] {
  const idOf = new Map(people.map((p) => [p.name, p.id]));
  const circleOf = (plan: Plan, night: number, id: number) => plan.circles[night]?.findIndex((c) => c.includes(id)) ?? -1;
  return locks.map((lock) => {
    const id = idOf.get(lock.name);
    if (id === undefined) return lock;
    const now = circleOf(after, lock.night, id);
    if (now < 0 || now === lock.circle) return lock;
    if (before && circleOf(before, lock.night, id) === now) return lock; // not moved: a new lock waiting for a re-run
    return { ...lock, circle: now };
  });
}

/**
 * Problems with the settings that make a good result impossible.
 * Shown to the user before generating. Not fatal: the solver still tries its best.
 */
export function settingsWarnings(people: Person[], settings: Settings): string[] {
  const warnings: string[] = [];
  const n = people.length;
  if (n < 2) return ['ต้องมีรายชื่ออย่างน้อย 2 คน'];

  const sizes = circleSizesFor(n, settings.circleSize);
  const minSize = Math.min(...sizes);
  const maxSize = Math.max(...sizes);

  if (settings.avoidRepeat) {
    // Every night a person meets (circle size - 1) new people; there are only n - 1 others.
    const maxNights = Math.floor((n - 1) / Math.max(1, maxSize - 1));
    if (settings.nights > maxNights) {
      warnings.push(
        `ห้ามเจอซ้ำอาจทำไม่ได้: ${n} คน วงละ ${minSize}–${maxSize} คน จัดได้ไม่ซ้ำราว ${maxNights} คืน แต่ตั้งไว้ ${settings.nights} คืน`,
      );
    }
  }

  const staff = people.filter((p) => isStaffPerson(p, settings)).length;
  const needStaffNights = settings.nightRules
    .slice(0, settings.nights)
    .map((r, d) => (r.staffEveryCircle ? d + 1 : 0))
    .filter(Boolean);
  if (needStaffNights.length > 0 && staff < sizes.length) {
    warnings.push(
      `มีสตาฟ ${staff} คน แต่มี ${sizes.length} วง จึงให้มีสตาฟทุกวงไม่ได้ (คืนที่ ${needStaffNights.join(', ')})`,
    );
  }
  if (needStaffNights.length > 0 && !settings.roleColumn) {
    warnings.push('ยังไม่ได้เลือกคอลัมน์บทบาท โปรแกรมจึงไม่รู้ว่าใครเป็นสตาฟ');
  }

  const names = new Set(people.map((p) => p.name));
  const perCircle = new Map<string, number>();
  for (const lock of settings.circleLocks ?? []) {
    const where = `คืนที่ ${lock.night + 1} วง ${lock.circle + 1}`;
    if (!names.has(lock.name)) warnings.push(`ล็อก "${lock.name}" ไว้${where} แต่ไม่มีชื่อนี้ในรายชื่อ จะถูกข้าม`);
    else if (lock.night >= settings.nights || lock.circle >= sizes.length) {
      warnings.push(`ล็อก ${lock.name} ไว้${where} แต่ตอนนี้มี ${settings.nights} คืน ${sizes.length} วง จะถูกข้าม`);
    } else {
      const count = (perCircle.get(where) ?? 0) + 1;
      perCircle.set(where, count);
      if (count === sizes[lock.circle] + 1) warnings.push(`${where} ล็อกคนไว้เกินขนาดวง (${sizes[lock.circle]} คน) คนที่เกินจะถูกข้าม`);
    }
  }
  for (const [a, b] of settings.forbiddenPairs) {
    if (!names.has(a) || !names.has(b)) {
      warnings.push(`คู่ต้องห้าม "${a}" – "${b}" มีชื่อที่ไม่อยู่ในรายชื่อ จะถูกข้าม`);
    }
  }
  return warnings;
}
