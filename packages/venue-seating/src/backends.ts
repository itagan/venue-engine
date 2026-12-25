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
  select(input: AllocationRequest): SolverBackend;
  solve: Solver;
}

export function createSolverRegistry(
  fallback: Solver,
  validate: (input: AllocationRequest, result: AllocationPreview) => void,
): SolverRegistry {
  const entries: SolverBackend[] = [];
  const defaultBackend: SolverBackend = {
    id: "builtin:default",
    priority: -Infinity,
    supports: () => true,
    solve: fallback,
  };
  const select = (input: AllocationRequest): SolverBackend => {
    for (const backend of entries) if (backend.supports(input)) return backend;
    return defaultBackend;
  };
  return {
    register(backend) {
      if (!backend.id?.trim())
        throw new VenueError("INVALID_ARGUMENT", "求解后端 ID 无效");
      if (entries.some((b) => b.id === backend.id))
        throw new VenueError("INVALID_ARGUMENT", "求解后端 ID 重复", {
          id: backend.id,
        });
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
      const snapshot = structuredClone(input);
      const backend = select(snapshot);
      const result = await backend.solve(snapshot, options);
      validate(snapshot, result);
      return result;
    },
  };
}
