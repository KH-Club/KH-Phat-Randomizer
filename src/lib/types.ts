/**
 * Shared types for the whole app.
 *
 * Words used in this codebase:
 *   person  = one row in the people sheet (camper or staff)
 *   night   = one round of circles (คืน)
 *   circle  = one deep-talk group on one night (วง)
 *   plan    = the full result: which circle every person sits in, every night
 */

/** One person, read from one row of the uploaded sheet. */
export interface Person {
  /** Index in the people array (0..n-1). Stable for the whole session. */
  id: number;
  /** Display name, taken from the column chosen as the name column. Must be unique. */
  name: string;
  /** Every column of the row, keyed by header text. Empty cells are "". */
  attrs: Record<string, string>;
}

/** How strongly a column should be mixed inside each circle. */
export type Importance = 0 | 1 | 2 | 3;

export const IMPORTANCE_LABELS: Record<Importance, string> = {
  0: 'ไม่ใช้',
  1: 'นิดหน่อย',
  2: 'สำคัญ',
  3: 'สำคัญมาก',
};

/** Penalty per pair of people in one circle who share a value, by importance. */
export const IMPORTANCE_WEIGHT: Record<Importance, number> = {
  0: 0,
  1: 1,
  2: 4,
  3: 12,
};

/** "Mix this column" rule. Blank cells never count as being the same. */
export interface SpreadRule {
  column: string;
  importance: Importance;
  /**
   * Optional hard cap: at most this many people with the same value in one circle.
   * null = no cap.
   */
  maxSame: number | null;
}

/** Per-night switches (กฎรายคืน). */
export interface NightRule {
  /** Every circle must contain at least one staff member, and staff are spread evenly. */
  staffEveryCircle: boolean;
  /** When recommending a circle leader, prefer staff. */
  leaderPrefersStaff: boolean;
}

/** "This person sits in this circle on this night" (0-based night and circle). */
export interface CircleLock {
  name: string;
  night: number;
  circle: number;
}

/** Everything the user can configure. Saved into the Excel file and localStorage. */
export interface Settings {
  /** Header of the column holding names. */
  nameColumn: string;
  /** Header of the role column (บทบาท). "" = no roles, nobody is staff. */
  roleColumn: string;
  /** Values in the role column that count as staff, e.g. ["สตาฟ"]. */
  staffRoles: string[];
  nights: number;
  /** Minimum people per circle. Number of circles = floor(people / circleSize). */
  circleSize: number;
  /** Two people should never share a circle on more than one night. */
  avoidRepeat: boolean;
  spreadRules: SpreadRule[];
  /** How much to avoid people who are at the same project during the day (see projectDays.ts). */
  metAtProject: Importance;
  /** One entry per night. Kept the same length as `nights`. */
  nightRules: NightRule[];
  /** Pairs of names that must not share a circle. */
  forbiddenPairs: [string, string][];
  /** People fixed in a circle on one night. Missing in settings saved by older versions. */
  circleLocks: CircleLock[];
  /** How long the solver may think, in seconds. */
  timeLimitSec: number;
}

/**
 * The result.
 * circles[night][circle] = list of person ids.
 * leaders[night][circle] = person id of the recommended leader, or null.
 */
export interface Plan {
  circles: number[][][];
  leaders: (number | null)[][];
}

/** A problem found when checking a plan, shown in the UI. */
export interface Issue {
  level: 'hard' | 'soft';
  message: string;
  /** The column the problem is about, when there is one. */
  column?: string;
  /**
   * Which rule and value this is, to compare two checks (see newIssues in check.ts). The message
   * cannot be used for that when it holds averages. Missing = the message itself.
   */
  key?: string;
  /** How bad it is among issues with the same key, e.g. the number of people. */
  amount?: number;
}

/** `key` of a circle without a leader: not a conflict between people, so "ตรวจผล" leaves it out. */
export const NO_LEADER = 'no-leader';

export interface PlanReport {
  /** issues[night][circle] */
  issues: Issue[][][];
  hardCount: number;
  softCount: number;
  /** Number of pairs that meet on more than one night. */
  repeatPairs: number;
}

// ---------------------------------------------------------------------------
// Groups (กลุ่ม = บ้าน): one permanent split for the whole camp
// ---------------------------------------------------------------------------

/** Skill level of one person: 0 (cannot) up to the skill's maxLevel. The sheet holds words; the user maps each word to a level. */
export type SkillLevel = number;

/** Levels used when a skill does not say (settings saved before the number of levels could be chosen). */
export const DEFAULT_SKILL_MAX = 3;

/** Highest level of a skill, e.g. 3 = four levels 0, 1, 2, 3. */
export const skillMax = (skill: Pick<SkillRule, 'maxLevel'>) => skill.maxLevel ?? DEFAULT_SKILL_MAX;

export interface SkillRule {
  column: string;
  /** How hard to push the group totals towards each other. 0 = ignore this skill. */
  importance: Importance;
  /** Level for every word used in this column, e.g. { "ทำเก่ง": 3 }. Blank cells are level 0. */
  levels: Record<string, SkillLevel>;
  /** Highest level; the skill has maxLevel + 1 levels (0 … maxLevel). Missing in older saves = 3. */
  maxLevel?: number;
  /** Hard rule: every group has someone at this level or above. null = no such rule. */
  requireLevel: SkillLevel | null;
}

export interface GroupSettings {
  /** One name per group; the length is the number of groups. */
  groupNames: string[];
  /** Column the groups are read from (people already placed) and written to. */
  houseColumn: string;
  /** Roles that join groups, e.g. ["ชาวค่าย", "สตาฟฝ่าย"]. Ignored when there is no role column. */
  memberRoles: string[];
  spreadRules: SpreadRule[];
  skills: SkillRule[];
  /** People who must stay in one group: name -> group index. */
  locks: Record<string, number>;
}

/** groupPlan[group] = person ids. */
export type GroupPlan = number[][];

// ---------------------------------------------------------------------------
// Rotation (เวียนโครง): which project each group goes to, one project per day
// ---------------------------------------------------------------------------

export interface Project {
  /** Stable id, so renaming a project keeps the table intact. */
  id: string;
  name: string;
  /** Groups this project needs / can take per day. max null = no limit. */
  min: number;
  max: number | null;
  /** Day indexes (0-based) when the project is closed. */
  closedDays: number[];
}

/** A group must not go to `to` the day after `from` (e.g. two tiring projects in a row). They may be the same project. */
export interface NoConsecutive {
  from: string;
  to: string;
  /** Also forbid the opposite order. */
  bothWays: boolean;
}

export interface RotationSettings {
  days: number;
  projects: Project[];
  noConsecutive: NoConsecutive[];
  /** Try to let every two groups meet (same project, same day) at least once. Missing in older saves = on. */
  meetAll?: boolean;
  /** Cells fixed by the user: "day:group" (0-based) -> project id. */
  locks: Record<string, string>;
}

/** rotationPlan[day][group] = project id, or null when empty. */
export type RotationPlan = (string | null)[][];
