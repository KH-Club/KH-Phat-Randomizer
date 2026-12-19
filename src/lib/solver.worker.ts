/**
 * Runs the solvers in a Web Worker so the page stays responsive while they think.
 * The page sends one request; the worker answers with progress messages and then a result.
 */
import { compileGroupProblem, solveGroups } from './groups';
import { compileProblem, type Whereabouts } from './problem';
import { solveRotation } from './rotation';
import { solve, type SolveProgress } from './solver';
import type { GroupPlan, GroupSettings, Person, RotationPlan, RotationSettings, Settings } from './types';

export type WorkerRequest =
  | {
      kind: 'circles';
      people: Person[];
      settings: Settings;
      /** fixed[night] = keep these circles, null = solve this night. */
      fixed?: (number[][] | null)[];
      /** The project everyone is at each day, when there is a rotation table. */
      where?: Whereabouts | null;
    }
  | { kind: 'groups'; people: Person[]; settings: Settings; group: GroupSettings }
  | { kind: 'rotation'; rotation: RotationSettings; groupCount: number };

export type WorkerResponse =
  | { type: 'progress'; progress: SolveProgress }
  | { type: 'circles'; circles: number[][][] }
  | { type: 'groups'; groups: GroupPlan }
  | { type: 'rotation'; table: RotationPlan }
  | { type: 'error'; message: string };

const ctx = self as unknown as {
  postMessage(message: WorkerResponse): void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};

function run(request: WorkerRequest): WorkerResponse {
  switch (request.kind) {
    case 'circles': {
      const { people, settings, fixed, where } = request;
      const circles = solve(compileProblem(people, settings, where), {
        timeLimitMs: settings.timeLimitSec * 1000,
        fixed,
        onProgress: (progress) => ctx.postMessage({ type: 'progress', progress }),
      });
      return { type: 'circles', circles };
    }
    case 'groups': {
      const { people, settings, group } = request;
      const problem = compileGroupProblem(people, settings, group);
      return { type: 'groups', groups: solveGroups(problem, { timeLimitMs: settings.timeLimitSec * 1000 }) };
    }
    case 'rotation':
      return { type: 'rotation', table: solveRotation(request.rotation, request.groupCount, { timeLimitMs: 5000 }) };
  }
}

ctx.onmessage = (event) => {
  try {
    ctx.postMessage(run(event.data));
  } catch (err) {
    ctx.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
