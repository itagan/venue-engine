import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { solveAllocation } from "@itagan/venue-engine/seating";

// 仅本地开发使用。拒绝浏览器跨源请求，宿主服务负责鉴权。
export function listen(port = 0) {
  let jobs = 0;
  const server = createServer({ requestTimeout: 10000 }, async (req, res) => {
    const send = (code, value) => {
      if (!res.destroyed)
        res
          .writeHead(code, {
            "content-type": "application/json",
            "cache-control": "no-store",
          })
          .end(JSON.stringify(value));
    };
    if (req.method !== "POST" || req.url !== "/solve") return send(404, null);
    if (
      req.headers.origin ||
      req.headers["content-type"]?.split(";")[0] !== "application/json"
    )
      return send(403, null);
    if (jobs >= 2) return send(429, null);
    jobs++;
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 4 * 1024 * 1024) return send(413, null);
        chunks.push(chunk);
      }
      const input = JSON.parse(Buffer.concat(chunks).toString());
      const preview = await solveAllocation(input, {
        signal: controller.signal,
        timeoutMs: 3000,
      });
      send(200, preview);
    } catch (error) {
      send(error.name === "TimeoutError" ? 504 : 400, null);
    } finally {
      jobs--;
    }
  });
  return server.listen(port, "127.0.0.1");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  listen(8787);
