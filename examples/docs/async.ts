import { createWorkerSolver } from "@itagan/venue-engine/seating";
import { request } from "./allocation";
export function background(signal: AbortSignal) {
  const solve = createWorkerSolver(
    () =>
      new Worker(new URL("./solver.worker.ts", import.meta.url), {
        type: "module",
      }),
  );
  return solve(request(), { signal, timeoutMs: 5000 });
}
