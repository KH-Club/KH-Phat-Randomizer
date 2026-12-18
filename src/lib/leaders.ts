/**
 * Recommends one leader (คนนำวง) per circle per night.
 *
 * Rules, in order:
 *   1. On nights with "leaderPrefersStaff", pick staff if the circle has any.
 *   2. Pick whoever has led the fewest times so far (so leading is shared around).
 *   3. Ties are broken at random.
 * The user can always change the leader in the result page.
 */
import type { Problem } from './problem';
import type { Plan } from './types';

export function recommendLeaders(
  problem: Problem,
  plan: Plan,
  options: {
    /** Only these nights get new leaders; the rest keep plan.leaders. Default: all nights. */
    nights?: number[];
    /** Keep a leader that is still inside its circle. */
    keepValid?: boolean;
    random?: () => number;
  } = {},
): (number | null)[][] {
  const random = options.random ?? Math.random;
  const redo = new Set(options.nights ?? plan.circles.map((_, d) => d));
  const ledCount = new Map<number, number>();
  const leaders: (number | null)[][] = [];
  const countLeader = (p: number | null) => {
    if (p !== null) ledCount.set(p, (ledCount.get(p) ?? 0) + 1);
  };
  // Leaders on nights we keep count first, so re-rolling one night still shares leading fairly.
  plan.circles.forEach((day, d) => {
    if (redo.has(d)) return;
    day.forEach((circle, g) => {
      const p = plan.leaders[d]?.[g] ?? null;
      if (p !== null && circle.includes(p)) countLeader(p);
    });
  });

  plan.circles.forEach((day, d) => {
    const old = plan.leaders[d] ?? [];
    const prefersStaff = problem.nightRules[d]?.leaderPrefersStaff ?? false;
    const dayLeaders: (number | null)[] = day.map((circle, g) => {
      const current = old[g] ?? null;
      const currentValid = current !== null && circle.includes(current);
      if (!redo.has(d) || (options.keepValid && currentValid)) return currentValid ? current : null;
      return null; // filled below
    });

    // Fill circles in random order so nobody is always "first pick".
    const order = day.map((_, g) => g);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (const g of order) {
      if (dayLeaders[g] !== null || !redo.has(d)) continue;
      const circle = day[g];
      if (circle.length === 0) continue;
      let pool = circle;
      if (prefersStaff) {
        const staff = circle.filter((p) => problem.isStaff[p]);
        if (staff.length > 0) pool = staff;
      }
      let bestCount = Infinity;
      let picks: number[] = [];
      for (const p of pool) {
        const c = ledCount.get(p) ?? 0;
        if (c < bestCount) {
          bestCount = c;
          picks = [p];
        } else if (c === bestCount) picks.push(p);
      }
      dayLeaders[g] = picks[Math.floor(random() * picks.length)];
    }

    if (redo.has(d)) dayLeaders.forEach(countLeader);
    leaders.push(dayLeaders);
  });
  return leaders;
}
