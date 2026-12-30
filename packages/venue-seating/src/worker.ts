import type {
  AllocationRequest,
  AllocationPreview,
  Solver,
} from "./seating.js";
import { VenueError } from "@itagan/venue-engine";

export type WorkerSolverOptions = {
  /** Maximum idle workers kept for reuse (defaults to `0`, terminate immediately). */
  poolSize?: number;
  /** Maximum active concurrent workers (defaults to 2). */
  maxConcurrency?: number;
  /** Maximum queued jobs waiting when at `maxConcurrency` (defaults to 8). */
  maxQueue?: number;
  /** Waiting deadline in ms, independent of execution timeout. Zero rejects waiting. */
  queueTimeoutMs?: number;
  /** Called for dispatched jobs after releasing their slot, including rejected jobs. */
  onTiming?: (sample: { queueMs: number; executionMs: number }) => void;
};

type Job = {
  input: AllocationRequest;
  timeoutMs: number;
  requestId?: number;
};
type Reply =
  | { requestId?: number; result: AllocationPreview }
  | { requestId?: number; error: { message: string; name: string } };

export type WorkerSolver = Solver & {
  /** Number of jobs currently waiting in the concurrency queue. */
  readonly pending: number;
  /** Number of jobs currently running inside workers. */
  readonly inFlight: number;
  /** Reject all queued waiting jobs immediately and return the count cancelled. */
  cancelPending(reason?: string): number;
  /** Terminate idle workers and reject all queued jobs. In-flight jobs finish and terminate. */
  dispose(): void;
};

type Waiter = {
  resolve: () => void;
  reject: (reason: unknown) => void;
  cleanup: () => void;
  signal?: AbortSignal;
};

/**
 * Worker-backed allocation solver with optional idle pooling (`poolSize`),
 * active concurrency limiting (`maxConcurrency`), bounded waiting queue (`maxQueue`),
 * and monotonic `requestId` reply fencing.
 */
export function workerSolver(
  factory: () => Worker,
  validate: (request: AllocationRequest, result: AllocationPreview) => void,
  {
    poolSize = 0,
    maxConcurrency = 2,
    maxQueue = 8,
    queueTimeoutMs = 5000,
    onTiming,
  }: WorkerSolverOptions = {},
): WorkerSolver {
  if (!Number.isSafeInteger(poolSize) || poolSize < 0)
    throw new VenueError("INVALID_ARGUMENT", "Worker 池大小无效");
  if (!Number.isSafeInteger(maxConcurrency) || maxConcurrency < 1)
    throw new VenueError("INVALID_ARGUMENT", "Worker 并发上限无效");
  if (!Number.isSafeInteger(maxQueue) || maxQueue < 0)
    throw new VenueError("INVALID_ARGUMENT", "Worker 队列上限无效");

  if (
    !Number.isFinite(queueTimeoutMs) ||
    queueTimeoutMs < 0 ||
    queueTimeoutMs > 2147483647
  )
    throw new VenueError("INVALID_ARGUMENT", "Worker 排队时限无效");
  const idle: Worker[] = [];
  const queue: Waiter[] = [];
  let active = 0;
  let nextRequestId = 1;
  let disposed = false;

  function acquireSlot(signal?: AbortSignal): Promise<void> {
    if (active < maxConcurrency) {
      active++;
      return Promise.resolve();
    }
    if (queue.length >= maxQueue) {
      return Promise.reject(
        new VenueError("CONFLICT", "Worker queue limit exceeded", {
          maxConcurrency,
          maxQueue,
        }),
      );
    }
    return new Promise<void>((resolve, reject) => {
      const expire = () =>
        cancel(new DOMException("Worker 排队超时", "TimeoutError"));
      if (!queueTimeoutMs) {
        reject(new DOMException("Worker 排队超时", "TimeoutError"));
        return;
      }
      const timer = setTimeout(expire, queueTimeoutMs);
      const abort = () => cancel(signal?.reason);
      function cancel(reason: unknown) {
        const idx = queue.indexOf(waiter);
        if (idx < 0) return;
        queue.splice(idx, 1);
        waiter.cleanup();
        reject(reason);
      }
      const waiter: Waiter = {
        resolve,
        reject,
        signal,
        cleanup() {
          clearTimeout(timer);
          signal?.removeEventListener("abort", abort);
        },
      };
      signal?.addEventListener("abort", abort, { once: true });
      queue.push(waiter);
    });
  }

  function releaseSlot() {
    while (queue.length > 0) {
      const next = queue.shift()!;
      next.cleanup();
      if (next.signal?.aborted) {
        next.reject(next.signal.reason);
        continue;
      }
      if (disposed) {
        next.reject(new VenueError("DISPOSED", "Worker 求解器已释放"));
        continue;
      }
      next.resolve();
      return;
    }
    active = Math.max(0, active - 1);
  }

  const solver: Solver = async (input, { signal, timeoutMs = 5000 } = {}) => {
    if (disposed) throw new VenueError("DISPOSED", "Worker 求解器已释放");
    signal?.throwIfAborted();
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0 || timeoutMs > 2147483647)
      throw new VenueError("INVALID_ARGUMENT", "超时时间无效");

    const queued = performance.now();
    // Reject overload before copying a potentially large request.
    if (active >= maxConcurrency && queue.length >= maxQueue)
      throw new VenueError("CONFLICT", "Worker queue limit exceeded", {
        maxConcurrency,
        maxQueue,
      });
    input = structuredClone(input);
    signal?.throwIfAborted();
    await acquireSlot(signal);
    const dispatched = performance.now();
    // Acquiring a slot yields even when capacity is immediately available.
    // The outer guard also covers a failed factory or worker teardown.
    try {
      if (disposed) throw new VenueError("DISPOSED", "Worker 求解器已释放");
      signal?.throwIfAborted();
      const worker = idle.pop() ?? factory();
      const requestId = nextRequestId++;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let abort = () => {};
      let healthy = false;
      try {
        signal?.throwIfAborted();
        const response = await new Promise<Reply>((resolve, reject) => {
          abort = () => reject(signal?.reason);
          signal?.addEventListener("abort", abort, { once: true });
          timer = setTimeout(
            () => reject(new DOMException("排座超时", "TimeoutError")),
            timeoutMs,
          );
          worker.onmessage = ({ data }: { data: Reply }) => {
            if (
              !data ||
              typeof data !== "object" ||
              (poolSize > 0 && !Number.isSafeInteger(data.requestId))
            ) {
              reject(
                new VenueError(
                  "SOLVER_ERROR",
                  "Worker 响应缺少有效的 requestId",
                ),
              );
              return;
            }
            // Ignore stale replies from earlier aborted/timed-out requests.
            if (data.requestId !== undefined && data.requestId !== requestId) {
              return;
            }
            resolve(data);
          };
          worker.onerror = (e) => reject(new Error(e.message));
          worker.onmessageerror = () =>
            reject(new Error("排座响应无法反序列化"));
          worker.postMessage({ input, timeoutMs, requestId } satisfies Job);
        });
        signal?.throwIfAborted();
        // Only a well-formed application error can leave a pooled worker healthy.
        if ("error" in response) {
          if (
            "result" in response ||
            typeof response.error?.message !== "string" ||
            typeof response.error?.name !== "string"
          )
            throw new VenueError("SOLVER_ERROR", "Worker 响应格式无效");
          healthy = true;
          throw Object.assign(new Error(response.error.message), {
            name: response.error.name,
          });
        }
        if (!response.result || typeof response.result !== "object")
          throw new VenueError("SOLVER_ERROR", "Worker 响应格式无效");
        validate(input, response.result);
        healthy = true;
        return response.result;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        if (healthy && !disposed && idle.length < poolSize) {
          worker.onmessage = worker.onerror = worker.onmessageerror = null;
          idle.push(worker);
        } else {
          worker.terminate();
        }
      }
    } finally {
      releaseSlot();
      if (onTiming) {
        const end = performance.now();
        try {
          onTiming({
            queueMs: dispatched - queued,
            executionMs: end - dispatched,
          });
        } catch (error) {
          // eslint-disable-next-line no-console -- failures in the host timing callback must not replace the solver result
          console.error("[venue-seating] onTiming", error);
        }
      }
    }
  };

  function rejectQueued(error: Error): number {
    let count = 0;
    while (queue.length > 0) {
      const waiter = queue.shift()!;
      waiter.cleanup();
      waiter.reject(error);
      count++;
    }
    return count;
  }

  return Object.defineProperties(
    Object.assign(solver, {
      cancelPending(reason = "Worker queued job cancelled") {
        return rejectQueued(new VenueError("CONFLICT", reason));
      },
      dispose() {
        disposed = true;
        rejectQueued(new VenueError("DISPOSED", "Worker 求解器已释放"));
        for (const w of idle.splice(0)) w.terminate();
      },
    }),
    {
      pending: {
        get: () => queue.length,
        enumerable: true,
      },
      inFlight: {
        get: () => active,
        enumerable: true,
      },
    },
  ) as WorkerSolver;
}

export async function solveJob(job: Job, solver: Solver): Promise<Reply> {
  try {
    return {
      ...(job.requestId !== undefined ? { requestId: job.requestId } : {}),
      result: await solver(job.input, { timeoutMs: job.timeoutMs }),
    };
  } catch (error) {
    return {
      ...(job.requestId !== undefined ? { requestId: job.requestId } : {}),
      error: {
        name: error instanceof Error ? error.name : "Error",
        message: String(error),
      },
    };
  }
}
