import type {
  AllocationRequest,
  AllocationPreview,
  Solver,
} from "./seating.js";
import { VenueError } from "@itagan/venue-engine";

type Job = { input: AllocationRequest; timeoutMs: number };
type Reply =
  { result: AllocationPreview } | { error: { message: string; name: string } };

export type WorkerSolver = Solver & {
  /** 终止所有空闲 Worker。进行中的请求不受影响，结束后会被直接终止。 */
  dispose(): void;
};

/**
 * 默认每个请求独占一个 Worker，结束即终止。
 * 设置 `poolSize > 0` 后，成功完成的 Worker 会回到空闲池复用（最多保留 `poolSize` 个），
 * 避免频繁启动开销。超时、取消、异常或响应无效的 Worker 状态不可信，一律终止，不进池。
 */
export function workerSolver(
  factory: () => Worker,
  validate: (request: AllocationRequest, result: AllocationPreview) => void,
  { poolSize = 0 }: { poolSize?: number } = {},
): WorkerSolver {
  if (!Number.isSafeInteger(poolSize) || poolSize < 0)
    throw new VenueError("INVALID_ARGUMENT", "Worker 池大小无效");
  const idle: Worker[] = [];
  let disposed = false;
  const solver: Solver = async (input, { signal, timeoutMs = 5000 } = {}) => {
    if (disposed) throw new VenueError("DISPOSED", "Worker 求解器已释放");
    signal?.throwIfAborted();
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0 || timeoutMs > 2147483647)
      throw new VenueError("INVALID_ARGUMENT", "超时时间无效");
    const worker = idle.pop() ?? factory();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abort = () => {};
    let healthy = false;
    try {
      const response = await new Promise<Reply>((resolve, reject) => {
        abort = () => reject(signal?.reason);
        signal?.addEventListener("abort", abort, { once: true });
        timer = setTimeout(
          () => reject(new DOMException("排座超时", "TimeoutError")),
          timeoutMs,
        );
        worker.onmessage = ({ data }) => resolve(data);
        worker.onerror = (e) => reject(new Error(e.message));
        worker.onmessageerror = () => reject(new Error("排座响应无法反序列化"));
        worker.postMessage({ input, timeoutMs } satisfies Job);
      });
      signal?.throwIfAborted();
      if ("error" in response) {
        // 求解器已正常返回错误，线程本身仍可用。
        healthy = true;
        throw Object.assign(new Error(response.error.message), {
          name: response.error.name,
        });
      }
      validate(input, response.result);
      healthy = true;
      return response.result;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (healthy && !disposed && idle.length < poolSize) {
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        idle.push(worker);
      } else worker.terminate();
    }
  };
  return Object.assign(solver, {
    dispose() {
      disposed = true;
      for (const w of idle.splice(0)) w.terminate();
    },
  });
}
export async function solveJob(job: Job, solver: Solver): Promise<Reply> {
  try {
    return { result: await solver(job.input, { timeoutMs: job.timeoutMs }) };
  } catch (error) {
    return {
      error: {
        name: error instanceof Error ? error.name : "Error",
        message: String(error),
      },
    };
  }
}
