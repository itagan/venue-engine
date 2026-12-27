// Serve only the built Playground. No filesystem browsing, uploads or source modules.
import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { networkInterfaces } from "node:os";
const dir = new URL("./dist/", import.meta.url);
const files = new Map();
for (const name of [
  "device.html",
  "index.html",
  ...readdirSync(new URL("assets/", dir)).map((n) => "assets/" + n),
]) {
  const mime = { html: "text/html", js: "text/javascript", css: "text/css" }[
    name.split(".").pop()
  ];
  if (mime)
    files.set("/" + name, { mime, data: readFileSync(new URL(name, dir)) });
}
const hosts = Object.values(networkInterfaces())
  .flat()
  .filter(
    (a) =>
      a.family === "IPv4" &&
      !a.internal &&
      /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address),
  )
  .map((a) => a.address);
const host = process.env.DEVICE_HOST || hosts[0] || "127.0.0.1";
if (!hosts.includes(host) && host !== "127.0.0.1")
  throw Error("请指定本机局域网 IPv4 地址");
const port = Number(process.env.DEVICE_PORT || 5191);
createServer((req, res) => {
  const path = req.url.split("?")[0];
  const file = files.get(path === "/" ? "/device.html" : path);
  if (!file || !["GET", "HEAD"].includes(req.method)) {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, {
    "Content-Type": file.mime + "; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(file.data);
}).listen(port, host, () =>
  console.log(
    "同一网络访问 http://" + host + ":" + port + "/device.html  ·  Ctrl+C 停止",
  ),
);
