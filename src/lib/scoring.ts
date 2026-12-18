/**
 * Checks a finished plan and lists the problems in each circle, in Thai, for the UI.
 * Uses the same rules as the solver (see problem.ts / solver.ts).
 */
import type { Problem } from './problem';
import { NO_LEADER, type Issue, type Plan, type PlanReport } from './types';

export function evaluatePlan(problem: Problem, plan: Plan): PlanReport {
  const { n, names } = problem;
  const nights = plan.circles.length;
  // firstMet[a * n + b] = night index (+1) when a and b first shared a circle, 0 = never
  const firstMet = new Uint16Array(n * n);
  const issues: Issue[][][] = [];
  let hardCount = 0;
  let softCount = 0;
  let repeatPairs = 0;

  for (let d = 0; d < nights; d++) {
    const rule = problem.nightRules[d] ?? { staffEveryCircle: false, leaderPrefersStaff: false };
    const dayIssues: Issue[][] = [];
    plan.circles[d].forEach((circle, g) => {
      const list: Issue[] = [];
      const hard = (message: string, about?: Partial<Issue>) => list.push({ level: 'hard', message, ...about });
      const soft = (message: string, about?: Partial<Issue>) => list.push({ level: 'soft', message, ...about });

      for (let i = 0; i < circle.length; i++) {
        for (let j = i + 1; j < circle.length; j++) {
          const a = circle[i];
          const b = circle[j];
          if (problem.forbidden[a * n + b]) hard(`คู่ต้องห้าม: ${names[a]} – ${names[b]}`);
          const met = firstMet[a * n + b];
          if (met > 0) {
            if (problem.avoidRepeat) hard(`${names[a]} กับ ${names[b]} เคยอยู่วงเดียวกันแล้วคืนที่ ${met}`);
            repeatPairs++;
          } else {
            firstMet[a * n + b] = d + 1;
            firstMet[b * n + a] = d + 1;
          }
        }
      }

      for (const p of circle) {
        const locked = problem.lockedCircle[d]?.[p] ?? -1;
        if (locked >= 0 && locked !== g) hard(`${names[p]} ถูกล็อกไว้วง ${locked + 1}`);
      }

      if (rule.staffEveryCircle && problem.staffCount > 0) {
        const staffIn = circle.filter((p) => problem.isStaff[p]).length;
        if (staffIn === 0) hard('คืนนี้ต้องมีสตาฟทุกวง แต่วงนี้ไม่มีสตาฟ');
      }

      for (const r of problem.rules) {
        const counts = new Map<number, number>();
        for (const p of circle) {
          const c = r.codes[p];
          if (c >= 0) counts.set(c, (counts.get(c) ?? 0) + 1);
        }
        for (const [code, count] of counts) {
          const value = r.values[code];
          const about = { column: r.column, key: `${r.column}:${value}`, amount: count };
          if (r.maxSame !== null && count > r.maxSame) {
            hard(`${r.column}: "${value}" มี ${count} คน (กำหนดไม่เกิน ${r.maxSame})`, about);
          } else if (r.weight > 0 && count >= 2) {
            // "Fair share": how many of this value a circle of this size would have on average.
            const fair = Math.ceil((circle.length * r.valueCounts[code]) / n);
            if (count > fair) soft(`${r.column}: "${value}" ${count} คน (เฉลี่ยควร ≤ ${fair})`, about);
          }
        }
      }

      const leader = plan.leaders[d]?.[g];
      if (leader === null || leader === undefined || !circle.includes(leader)) soft('ยังไม่มีคนนำวง', { key: NO_LEADER });

      for (const issue of list) {
        if (issue.level === 'hard') hardCount++;
        else softCount++;
      }
      dayIssues.push(list);
    });
    issues.push(dayIssues);
  }
  return { issues, hardCount, softCount, repeatPairs };
}
