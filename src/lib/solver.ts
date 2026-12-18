/**
 * The solver: finds circles for every night using simulated annealing.
 *
 * Idea in plain words
 * -------------------
 * 1. Start with random circles for every night.
 * 2. Repeat many times: pick one night, pick two people in different circles,
 *    and try swapping them.
 *      - If the plan gets better (lower "energy"), keep the swap.
 *      - If it gets worse, keep it only sometimes. The chance is exp(-worse / T).
 *        T ("temperature") starts high and slowly drops, so early on the search
 *        explores freely and later it only accepts improvements.
 *    People locked in a circle (lockedCircle) start there and are never swapped.
 * 3. Remember the best plan seen. When a round of cooling ends, start the next
 *    round from that best plan. Stop when the time is up or nothing improves.
 *
 * Energy = soft costs (spread rules, staff spread)
 *        + HARD x (broken hard rules: repeat meetings, forbidden pairs,
 *                  maxSame caps, a circle without staff on staff nights)
 *
 * Speed: a swap only changes two circles, so we only re-score those two circles
 * and the pairs that met or stopped meeting. That makes each try very cheap.
 */
import { HARD, STAFF_PAIR_WEIGHT, type Problem } from './problem';

export interface SolveProgress {
  round: number;
  elapsedMs: number;
  bestEnergy: number;
  /** Hard-rule cost part of the best energy, divided by HARD (roughly "hard problems"). */
  bestHard: number;
}

export interface SolveOptions {
  timeLimitMs: number;
  /**
   * fixed[night] = circles to keep exactly as they are, or null/undefined to solve that night.
   * Used for "re-roll only this night".
   */
  fixed?: (number[][] | null | undefined)[];
  /** Random number generator in [0, 1). Pass a seeded one for tests. */
  random?: () => number;
  onProgress?: (p: SolveProgress) => void;
}

/** Small seeded random generator (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function solve(problem: Problem, options: SolveOptions): number[][][] {
  const { n, nights: D } = problem;
  const random = options.random ?? Math.random;
  const start = Date.now();
  const deadline = start + Math.max(200, options.timeLimitMs);
  const fixed = options.fixed ?? [];

  // ---- per-night pair cost tables (soft spread + forbidden, + staff pairs on staff nights)
  const pairBase = new Float64Array(n * n);
  for (let i = 0; i < n * n; i++) pairBase[i] = problem.pairSoft[i] + problem.forbidden[i] * HARD;
  let pairStaff: Float64Array | null = null;
  if (problem.nightRules.some((r) => r.staffEveryCircle)) {
    pairStaff = new Float64Array(pairBase);
    for (let a = 0; a < n; a++) {
      if (!problem.isStaff[a]) continue;
      for (let b = 0; b < n; b++) {
        if (a !== b && problem.isStaff[b]) pairStaff[a * n + b] += STAFF_PAIR_WEIGHT;
      }
    }
  }
  const pairForNight = problem.nightRules.map((r) => (r.staffEveryCircle && pairStaff ? pairStaff : pairBase));
  const staffNight = problem.nightRules.map((r) => r.staffEveryCircle && problem.staffCount > 0);
  const capRules = problem.rules.filter((r) => r.maxSame !== null);
  const capScratch = capRules.map((r) => new Int32Array(r.values.length));

  // ---- the state: members[night][circle] = person ids
  const members: Int32Array[][] = [];
  const unlocked: number[] = [];
  for (let d = 0; d < D; d++) {
    const keep = fixed[d];
    if (keep) {
      members.push(keep.map((c) => Int32Array.from(c)));
    } else {
      members.push(randomCircles(n, problem.circleSizes, random, problem.lockedCircle[d]));
      unlocked.push(d);
    }
  }

  // meet[a * n + b] = number of nights a and b share a circle
  const meet = new Uint16Array(n * n);
  const groupCost: Float64Array[] = members.map((day) => new Float64Array(day.length));
  let energy = 0;

  function circleCost(d: number, circle: Int32Array): number {
    const pc = pairForNight[d];
    let cost = 0;
    let staffIn = 0;
    for (let i = 0; i < circle.length; i++) {
      const a = circle[i];
      staffIn += problem.isStaff[a];
      const row = a * n;
      for (let j = i + 1; j < circle.length; j++) cost += pc[row + circle[j]];
    }
    for (let r = 0; r < capRules.length; r++) {
      const rule = capRules[r];
      const counts = capScratch[r];
      const max = rule.maxSame as number;
      for (let i = 0; i < circle.length; i++) {
        const c = rule.codes[circle[i]];
        if (c >= 0 && ++counts[c] > max) cost += HARD;
      }
      for (let i = 0; i < circle.length; i++) {
        const c = rule.codes[circle[i]];
        if (c >= 0) counts[c] = 0;
      }
    }
    if (staffNight[d] && staffIn === 0) cost += HARD;
    return cost;
  }

  function rebuild() {
    meet.fill(0);
    energy = 0;
    for (let d = 0; d < D; d++) {
      for (let g = 0; g < members[d].length; g++) {
        const c = members[d][g];
        groupCost[d][g] = circleCost(d, c);
        energy += groupCost[d][g];
        for (let i = 0; i < c.length; i++) {
          for (let j = i + 1; j < c.length; j++) {
            meet[c[i] * n + c[j]]++;
            meet[c[j] * n + c[i]]++;
          }
        }
      }
    }
    if (problem.avoidRepeat) {
      for (let a = 0; a < n; a++) {
        for (let b = a + 1; b < n; b++) if (meet[a * n + b] > 1) energy += HARD * (meet[a * n + b] - 1);
      }
    }
  }

  /** Change in repeat-meeting cost if a (in c1) and b (in c2) swap. Does not change anything. */
  function repeatDelta(c1: Int32Array, c2: Int32Array, a: number, b: number): number {
    if (!problem.avoidRepeat) return 0;
    let delta = 0;
    for (let k = 0; k < c1.length; k++) {
      const x = c1[k];
      if (x === a) continue;
      if (meet[a * n + x] >= 2) delta -= HARD; // a leaves x
      if (meet[b * n + x] >= 1) delta += HARD; // b joins x
    }
    for (let k = 0; k < c2.length; k++) {
      const y = c2[k];
      if (y === b) continue;
      if (meet[b * n + y] >= 2) delta -= HARD;
      if (meet[a * n + y] >= 1) delta += HARD;
    }
    return delta;
  }

  function applyMeet(c1: Int32Array, c2: Int32Array, a: number, b: number) {
    // called after the swap: c1 now holds b, c2 now holds a
    for (let k = 0; k < c1.length; k++) {
      const x = c1[k];
      if (x === b) continue;
      meet[a * n + x]--; meet[x * n + a]--;
      meet[b * n + x]++; meet[x * n + b]++;
    }
    for (let k = 0; k < c2.length; k++) {
      const y = c2[k];
      if (y === a) continue;
      meet[b * n + y]--; meet[y * n + b]--;
      meet[a * n + y]++; meet[y * n + a]++;
    }
  }

  /** Try one random swap. Returns the energy change if applied, or null if rejected. */
  function trySwap(T: number, dryRun: boolean): number | null {
    const d = unlocked[(random() * unlocked.length) | 0];
    const day = members[d];
    if (day.length < 2) return null;
    const g1 = (random() * day.length) | 0;
    let g2 = (random() * (day.length - 1)) | 0;
    if (g2 >= g1) g2++;
    const c1 = day[g1];
    const c2 = day[g2];
    const i = (random() * c1.length) | 0;
    const j = (random() * c2.length) | 0;
    const a = c1[i];
    const b = c2[j];
    const lock = problem.lockedCircle[d];
    if (lock && (lock[a] >= 0 || lock[b] >= 0)) return null;

    const dRepeat = repeatDelta(c1, c2, a, b);
    c1[i] = b;
    c2[j] = a;
    const new1 = circleCost(d, c1);
    const new2 = circleCost(d, c2);
    const delta = dRepeat + new1 - groupCost[d][g1] + new2 - groupCost[d][g2];

    const accept = !dryRun && (delta <= 0 || random() < Math.exp(-delta / T));
    if (!accept) {
      c1[i] = a;
      c2[j] = b;
      return dryRun ? delta : null;
    }
    if (problem.avoidRepeat) applyMeet(c1, c2, a, b);
    groupCost[d][g1] = new1;
    groupCost[d][g2] = new2;
    energy += delta;
    return delta;
  }

  /** Number of broken hard rules in a plan (slow, only used once per round). */
  function hardOf(plan: number[][][]): number {
    let count = 0;
    const seen = new Uint16Array(n * n);
    for (let d = 0; d < D; d++) {
      for (let g = 0; g < plan[d].length; g++) {
        const c = plan[d][g];
        let staffIn = 0;
        for (let i = 0; i < c.length; i++) {
          staffIn += problem.isStaff[c[i]];
          const lock = problem.lockedCircle[d]?.[c[i]] ?? -1;
          if (lock >= 0 && lock !== g) count++;
          for (let j = i + 1; j < c.length; j++) {
            const k = c[i] * n + c[j];
            if (problem.forbidden[k]) count++;
            if (problem.avoidRepeat && seen[k]++ > 0) count++;
            seen[c[j] * n + c[i]] = seen[k];
          }
        }
        if (staffNight[d] && staffIn === 0) count++;
        for (const rule of capRules) {
          const counts = new Map<number, number>();
          for (const p of c) {
            const code = rule.codes[p];
            if (code < 0) continue;
            const v = (counts.get(code) ?? 0) + 1;
            counts.set(code, v);
            if (v > (rule.maxSame as number)) count++;
          }
        }
      }
    }
    return count;
  }

  rebuild();
  if (unlocked.length === 0) return toArrays(members);

  // ---- choose the starting temperature from the size of typical uphill moves
  const ups: number[] = [];
  for (let k = 0; k < 400; k++) {
    const delta = trySwap(1, true);
    if (delta !== null && delta > 0) ups.push(delta);
  }
  ups.sort((x, y) => x - y);
  const T0 = Math.max(1, ups.length ? ups[Math.floor(ups.length / 2)] : 1);
  const Tend = 0.05;

  let best = toArrays(members);
  let bestEnergy = energy;
  const ITERS_PER_ROUND = 150_000 + 20 * n * unlocked.length;
  let round = 0;
  let roundsWithoutGain = 0;
  let fresh = true; // true = this round starts from random circles, so start hot

  while (Date.now() < deadline && bestEnergy > 0) {
    const startEnergy = bestEnergy;
    let T = fresh ? T0 : T0 * 0.3;
    const cool = Math.pow(Tend / T, 1 / ITERS_PER_ROUND);
    let lastSave = -Infinity;
    for (let it = 0; it < ITERS_PER_ROUND; it++) {
      trySwap(T, false);
      T *= cool;
      // Copying the plan is the slow part, so while it is still hot (energy jumps around)
      // save at most every 2000 tries. Near the end of cooling, save every improvement.
      if (energy < bestEnergy - 1e-9 && (T < 1 || it - lastSave > 2000)) {
        bestEnergy = energy;
        best = toArrays(members);
        lastSave = it;
      }
      if ((it & 4095) === 0 && Date.now() >= deadline) break;
    }
    if (energy < bestEnergy - 1e-9) {
      bestEnergy = energy;
      best = toArrays(members);
    }
    round++;
    options.onProgress?.({
      round,
      elapsedMs: Date.now() - start,
      bestEnergy,
      bestHard: hardOf(best),
    });
    roundsWithoutGain = bestEnergy < startEnergy - 1e-9 ? 0 : roundsWithoutGain + 1;

    if (roundsWithoutGain >= 3) {
      // Stuck. If every hard rule is met, the result is good: stop.
      if (hardOf(best) === 0) break;
      // Otherwise throw the unlocked nights away and search again from random circles.
      for (const d of unlocked) members[d] = randomCircles(n, problem.circleSizes, random, problem.lockedCircle[d]);
      roundsWithoutGain = 0;
      fresh = true;
    } else {
      // Next round starts from the best plan so far.
      for (let d = 0; d < D; d++) members[d] = best[d].map((c) => Int32Array.from(c));
      fresh = false;
    }
    rebuild();
  }
  return best;
}

/** Random circles of the given sizes. Locked people (lock[id] = circle) go to their circle first. */
function randomCircles(n: number, sizes: number[], random: () => number, lock?: Int32Array): Int32Array[] {
  const circles: number[][] = sizes.map(() => []);
  const free: number[] = [];
  for (let id = 0; id < n; id++) {
    if (lock && lock[id] >= 0) circles[lock[id]].push(id);
    else free.push(id);
  }
  for (let i = free.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [free[i], free[j]] = [free[j], free[i]];
  }
  let k = 0;
  sizes.forEach((size, g) => {
    while (circles[g].length < size) circles[g].push(free[k++]);
  });
  return circles.map((c) => Int32Array.from(c));
}

function toArrays(members: Int32Array[][]): number[][][] {
  return members.map((day) => day.map((c) => Array.from(c)));
}
