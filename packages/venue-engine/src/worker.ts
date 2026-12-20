import type { AllocationRequest, AllocationPreview, Solver } from "./seating";

type Job = { input: AllocationRequest; timeoutMs: number };
type Reply =
  { result: AllocationPreview } | { error: { message: string; name: string } };

/** 每个请求独占一个模块 Worker。超时、主动取消和异常均终止线程。 */
export function workerSolver(
  factory: () => Worker,
  validate: (request: AllocationRequest, result: AllocationPreview) => void,
): Solver {
  return async (input, { signal, timeoutMs = 5000 } = {}) => {
    signal?.throwIfAborted();
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0 || timeoutMs > 2147483647)
      throw new RangeError("超时时间无效");
    const worker = factory();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abort = () => {};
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
      if ("error" in response)
        throw Object.assign(new Error(response.error.message), {
          name: response.error.name,
        });
      validate(input, response.result);
      return response.result;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      worker.terminate();
    }
  };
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
