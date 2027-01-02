import { VenueError } from "@itagan/venue-engine";
import type {
  AllocationPreview,
  AllocationRequest,
  Solver,
} from "./seating.js";

export interface SolverBackend {
  id: string;
  /** Higher priority runs first when multiple backends support a request (default 0). */
  priority?: number;
  supports(input: AllocationRequest): boolean;
  solve: Solver;
}

export interface SolverRegistry {
  register(backend: SolverBackend): void;
  unregister(id: string): boolean;
  list(): string[];
  select(input: AllocationRequest): Readonly<SolverBackend>;
  solve: Solver;
}

// Keep the validation basis private even when a plugin mutates its work buffer.
export async function checkedSolve(
  snapshot: AllocationRequest,
  options: Parameters<Solver>[1],
  solve: Solver,
  validate: (input: AllocationRequest, result: AllocationPreview) => void,
) {
  const result = structuredClone(
    await solve(structuredClone(snapshot), options),
  );
  validate(snapshot, result);
  return result;
}

export function createSolverRegistry(
  fallback: Solver,
  validate: (input: AllocationRequest, result: AllocationPreview) => void,
): SolverRegistry {
  const entries: SolverBackend[] = [];
  function capture(backend: SolverBackend): Readonly<SolverBackend> {
    const { id, priority, supports, solve } = backend;
    const run = solve.bind(backend);
    return Object.freeze({
      id,
      priority,
      supports: (input: AllocationRequest) =>
        supports.call(backend, structuredClone(input)),
      solve: (input: AllocationRequest, options?: Parameters<Solver>[1]) =>
        checkedSolve(structuredClone(input), options, run, validate),
    });
  }
  const defaultBackend = capture({
    id: "builtin:default",
    priority: -Infinity,
    supports: () => true,
    solve: fallback,
  });
  const select = (input: AllocationRequest): SolverBackend => {
    for (const backend of entries.slice())
      if (backend.supports(input)) return backend;
    return defaultBackend;
  };
  return {
    register(backend) {
      if (
        typeof backend?.id !== "string" ||
        !backend.id.trim() ||
        backend.id === defaultBackend.id ||
        !Number.isFinite(backend.priority ?? 0) ||
        typeof backend.solve !== "function" ||
        typeof backend.supports !== "function"
      )
        throw new VenueError("INVALID_ARGUMENT", "求解后端配置无效");
      if (entries.some((b) => b.id === backend.id))
        throw new VenueError("INVALID_ARGUMENT", "求解后端 ID 重复", {
          id: backend.id,
        });
      backend = capture(backend);
      const priority = backend.priority ?? 0;
      const idx = entries.findIndex((b) => (b.priority ?? 0) < priority);
      if (idx === -1) entries.push(backend);
      else entries.splice(idx, 0, backend);
    },
    unregister(id) {
      const idx = entries.findIndex((b) => b.id === id);
      if (idx === -1) return false;
      entries.splice(idx, 1);
      return true;
    },
    list: () => [...entries.map((b) => b.id), defaultBackend.id],
    select,
    async solve(input, options) {
      return select(input).solve(input, options);
    },
  };
}
