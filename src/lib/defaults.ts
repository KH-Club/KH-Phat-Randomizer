/**
 * Default settings, guessed from the column headers of the uploaded sheet.
 * A new camp only needs its own column names: no code changes.
 */
import type {
  GroupSettings,
  NightRule,
  Person,
  Project,
  RotationSettings,
  Settings,
  SkillLevel,
  SkillRule,
  SpreadRule,
} from './types';

const NAME_HINT = /^(ชื่อ|ชื่อเล่น|name|nickname)/i;
const ROLE_HINT = /(บทบาท|ตำแหน่ง|role|type)/i;
const STAFF_HINT = /(สตาฟ|staff|พี่)/i;
const HOUSE_HINT = /^(บ้าน|กลุ่ม|house|group)/i;
const NOT_HOUSE_HINT = /(เลขที่|เลือด|blood)/i; // บ้านเลขที่, กลุ่มเลือด
const SKILL_HINT = /(ทักษะ|skill|ทำอาหาร|งานช่าง)/i;
const SKILL_OFF_HINT = /(ดนตรี|music)/i; // listed, but off unless the user turns it on
const GENDER_HINT = /(เพศ|gender|sex)/i;
const SCHOOL_HINT = /(คณะ|โรงเรียน|faculty|school)/i;
const TEAM_HINT = /(โครง|project|team)/i;
const PROJECT_ROLE_HINT = /(โครง|project)/i; // staff who stay at their project and join no group

/** Column added when the sheet has none, so there is somewhere to write the groups. */
export const DEFAULT_HOUSE_COLUMN = 'บ้าน';

export function emptySettings(): Settings {
  return {
    nameColumn: '',
    roleColumn: '',
    staffRoles: [],
    nights: 3,
    circleSize: 4,
    avoidRepeat: true,
    spreadRules: [],
    metAtProject: 2,
    nightRules: [],
    forbiddenPairs: [],
    circleLocks: [],
    timeLimitSec: 10,
  };
}

export function emptyGroupSettings(): GroupSettings {
  return { groupNames: [], houseColumn: '', memberRoles: [], spreadRules: [], skills: [], locks: {} };
}

export function emptyRotationSettings(): RotationSettings {
  return { days: 5, projects: [], noConsecutive: [], meetAll: true, locks: {} };
}

/** Distinct non-blank values of a column, most common first. */
export function distinctValues(
  people: Person[],
  column: string,
  valueOf: (p: Person) => string = (p) => p.attrs[column] ?? '',
): string[] {
  const counts = new Map<string, number>();
  for (const p of people) {
    const v = valueOf(p).trim();
    if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v);
}

/** First nights favour staff, later nights are "everyone equal". */
export function defaultNightRules(nights: number): NightRule[] {
  const early = Math.ceil(nights / 2);
  return Array.from({ length: nights }, (_, d) => ({
    staffEveryCircle: d < early,
    leaderPrefersStaff: d < early,
  }));
}

/** Keep nightRules the same length as `nights`, keeping what the user already ticked. */
export function resizeNightRules(rules: NightRule[], nights: number): NightRule[] {
  const defaults = defaultNightRules(nights);
  return Array.from({ length: nights }, (_, d) => rules[d] ?? defaults[d]);
}

export function guessNameColumn(headers: string[]): string {
  return headers.find((h) => NAME_HINT.test(h)) ?? headers[0] ?? '';
}

export function guessGenderColumn(headers: string[]): string {
  return headers.find((h) => GENDER_HINT.test(h)) ?? '';
}

export function guessHouseColumn(headers: string[]): string {
  return headers.find((h) => HOUSE_HINT.test(h) && !NOT_HOUSE_HINT.test(h)) ?? '';
}

/** Makes sure there is a house column (adds an empty one if the sheet has none). */
export function ensureHouseColumn(headers: string[], rows: string[][]): { headers: string[]; rows: string[][] } {
  if (headers.length === 0 || guessHouseColumn(headers)) return { headers, rows };
  return { headers: [...headers, DEFAULT_HOUSE_COLUMN], rows: rows.map((r) => [...r, '']) };
}

/**
 * Settings for a freshly uploaded sheet. `previous` (from the file or the last session)
 * wins wherever it still matches the columns of this sheet.
 */
export function settingsForSheet(headers: string[], people: Person[], previous?: Partial<Settings>): Settings {
  const base = { ...emptySettings(), ...previous };
  const has = (c: string | undefined) => !!c && headers.includes(c);

  const nameColumn = has(base.nameColumn) ? base.nameColumn : guessNameColumn(headers);
  const roleColumn = has(base.roleColumn)
    ? base.roleColumn
    : (headers.find((h) => h !== nameColumn && ROLE_HINT.test(h)) ?? '');

  const roleValues = roleColumn ? distinctValues(people, roleColumn) : [];
  const keptStaff = base.staffRoles.filter((r) => roleValues.includes(r));
  const staffRoles = keptStaff.length > 0 ? keptStaff : roleValues.filter((v) => STAFF_HINT.test(v));

  const oldRules = new Map((base.spreadRules ?? []).map((r) => [r.column, r]));
  const spreadRules: SpreadRule[] = headers
    .filter((h) => h !== nameColumn)
    .map((column) => {
      const old = oldRules.get(column);
      if (old) return old;
      const distinct = distinctValues(people, column).length;
      // Columns where almost everyone is different (phone, ID...) or everyone is the same are useless.
      const useful = distinct >= 2 && distinct <= Math.max(2, people.length * 0.6);
      let importance = useful ? 2 : 0;
      // Roles are handled by the night rules, skills only matter for groups.
      if (column === roleColumn || SKILL_HINT.test(column)) importance = 0;
      // Always mix houses, even while the column is still empty: the group step fills it in.
      if (column === guessHouseColumn(headers)) importance = 3;
      return { column, importance, maxSame: null } as SpreadRule;
    });

  return {
    ...base,
    nameColumn,
    roleColumn,
    staffRoles,
    spreadRules,
    nightRules: resizeNightRules(base.nightRules ?? [], base.nights),
  };
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

/** First guess of the level behind a word. The user can correct it in the group settings. */
export function guessSkillLevel(text: string): SkillLevel {
  const t = text.trim().toLowerCase();
  const num = t.match(/^\d{1,2}(?!\d)/);
  if (num) return Number(num[0]);
  if (/ไม่(ค่อย|เก่ง|คล่อง|ถนัด)/.test(t)) return 1;
  if (/ไม่|^(none|no\b|-$)/.test(t)) return 0;
  if (/(นิด|เล็กน้อย|น้อย|พื้นฐาน|เริ่ม|basic|beginner)/.test(t)) return 1;
  if (/(พอ|กลาง|medium|ok)/.test(t)) return 2;
  if (/(เก่ง|มาก|ดี|เชี่ยว|คล่อง|ถนัด|ชำนาญ|good|expert)/.test(t)) return 3;
  return /ได้|เป็น|yes/.test(t) ? 2 : 1;
}

/** Names for `count` groups: keeps the existing ones and continues the numbering. */
export function resizeGroupNames(names: string[], count: number): string[] {
  const out = names.slice(0, count);
  const prefix = (names[0] ?? 'บ้าน 1').replace(/\d+$/, '');
  for (let k = 1; out.length < count; k++) {
    const name = `${prefix}${k}`;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

/** Group names found in the sheet. "บ้าน 1" and "บ้าน 3" also give "บ้าน 2" in between. */
function groupNamesFromSheet(people: Person[], houseColumn: string): string[] {
  const found = distinctValues(people, houseColumn).sort((a, b) => a.localeCompare(b, 'th', { numeric: true }));
  if (found.length === 0) return resizeGroupNames([], 5);
  const parts = found.map((name) => name.match(/^(.*?)(\d{1,2})$/));
  const prefix = parts[0]?.[1];
  if (parts.every((m) => m && m[1] === prefix)) {
    const max = Math.max(...parts.map((m) => Number(m![2])));
    return Array.from({ length: Math.max(2, max) }, (_, i) => `${prefix}${i + 1}`);
  }
  return found;
}

/** People whose house is already filled in the sheet stay there. */
export function locksFromSheet(people: Person[], houseColumn: string, groupNames: string[]): Record<string, number> {
  const locks: Record<string, number> = {};
  for (const p of people) {
    const g = groupNames.indexOf((p.attrs[houseColumn] ?? '').trim());
    if (g >= 0) locks[p.name] = g;
  }
  return locks;
}

/** Most levels a skill can have (0–9). A column with more different answers is probably free text. */
const MAX_SKILL_LEVEL = 9;

/** The answers of a skill column, from "cannot" to "very good" (by guessSkillLevel; most common first among equals). */
export function skillWordsInOrder(people: Person[], column: string): string[] {
  return distinctValues(people, column)
    .map((word, i) => ({ word, guess: guessSkillLevel(word), i }))
    .sort((a, b) => a.guess - b.guess || a.i - b.i)
    .map((x) => x.word);
}

/**
 * A new skill column, set up automatically from its answers: one level per different answer
 * (e.g. ไม่ได้เลย / นิดหน่อย / พอได้ / เก่ง = 4 levels, 0–3), ordered from "cannot" to "very good".
 * "Every group needs someone at the top level" is switched on.
 */
export function newSkill(people: Person[], column: string): SkillRule {
  const words = skillWordsInOrder(people, column);
  const maxLevel = Math.max(1, Math.min(MAX_SKILL_LEVEL, words.length - 1));
  const levels: Record<string, SkillLevel> =
    words.length === 1
      ? { [words[0]]: guessSkillLevel(words[0]) > 0 ? 1 : 0 } // everyone gave the same answer
      : Object.fromEntries(words.map((word, rank) => [word, Math.min(maxLevel, rank)]));
  const on = !SKILL_OFF_HINT.test(column);
  return { column, importance: on ? 2 : 0, levels, maxLevel, requireLevel: on ? maxLevel : null };
}

/** Same idea as settingsForSheet: `previous` wins wherever it still fits the sheet. */
export function groupSettingsFor(
  headers: string[],
  people: Person[],
  settings: Settings,
  previous?: Partial<GroupSettings>,
): GroupSettings {
  const { nameColumn, roleColumn } = settings;
  const houseColumn =
    previous?.houseColumn && headers.includes(previous.houseColumn) ? previous.houseColumn : guessHouseColumn(headers);
  const roleValues = roleColumn ? distinctValues(people, roleColumn) : [];
  const keptRoles = (previous?.memberRoles ?? []).filter((r) => roleValues.includes(r));
  const memberRoles = keptRoles.length > 0 ? keptRoles : roleValues.filter((r) => !PROJECT_ROLE_HINT.test(r));

  // Keep the known group names unless the sheet uses a name we have never seen.
  const members = people.filter((p) => !roleColumn || memberRoles.includes((p.attrs[roleColumn] ?? '').trim()));
  const known = previous?.groupNames ?? [];
  const groupNames =
    known.length > 0 && distinctValues(members, houseColumn).every((name) => known.includes(name))
      ? known
      : groupNamesFromSheet(members, houseColumn);

  const oldRules = new Map((previous?.spreadRules ?? []).map((r) => [r.column, r]));
  const oldSkills = new Map((previous?.skills ?? []).map((s) => [s.column, s]));
  const skills: SkillRule[] = headers
    // A column the user moved out of the skills is in the old spread rules: leave it there.
    .filter((h) => h !== nameColumn && (oldSkills.has(h) || (SKILL_HINT.test(h) && !oldRules.has(h))))
    .map((column) => {
      const fresh = newSkill(members, column);
      const old = oldSkills.get(column);
      // Same answers as before: keep the user's corrections. New answers: set the levels up again.
      const sameAnswers = old && Object.keys(fresh.levels).every((word) => word in old.levels);
      if (!old) return fresh;
      return sameAnswers ? old : { ...fresh, importance: old.importance, requireLevel: old.requireLevel && fresh.requireLevel };
    });
  const skillColumns = new Set(skills.map((s) => s.column));

  const spreadRules: SpreadRule[] = headers
    .filter((h) => h !== nameColumn && h !== houseColumn && !skillColumns.has(h))
    .map((column) => {
      const old = oldRules.get(column);
      if (old) return old;
      const importance = column === roleColumn || GENDER_HINT.test(column) ? 3 : SCHOOL_HINT.test(column) ? 2 : 0;
      return { column, importance, maxSame: null };
    });

  return {
    groupNames,
    houseColumn,
    memberRoles,
    spreadRules,
    skills,
    locks: previous?.locks ?? locksFromSheet(members, houseColumn, groupNames),
  };
}

// ---------------------------------------------------------------------------
// Rotation
// ---------------------------------------------------------------------------

/** The id is random so it is never reused: an old table may still point at a removed project. */
export function newProject(name: string): Project {
  return { id: `p-${Math.random().toString(36).slice(2, 10)}`, name, min: 0, max: null, closedDays: [] };
}

/** Projects are guessed from the teams of staff who do not join a group (สตาฟโครง). */
export function rotationSettingsFor(
  headers: string[],
  people: Person[],
  settings: Settings,
  group: GroupSettings,
  previous?: Partial<RotationSettings>,
): RotationSettings {
  if (previous?.projects?.length) {
    return { ...emptyRotationSettings(), ...previous };
  }
  const teamColumn = headers.find((h) => h !== settings.roleColumn && h !== settings.nameColumn && TEAM_HINT.test(h));
  const projectStaff = people.filter(
    (p) => settings.roleColumn && !group.memberRoles.includes(p.attrs[settings.roleColumn] ?? ''),
  );
  const projects = teamColumn ? distinctValues(projectStaff, teamColumn).map((name) => newProject(name)) : [];
  return { ...emptyRotationSettings(), projects };
}
