import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import worker from "../tree-guy/src/worker.js";

const root = resolve(import.meta.dirname, "../tree-guy/public");
const db = new DatabaseSync(":memory:");
db.exec(await readFile(resolve(import.meta.dirname, "../tree-guy/migrations/0001_portal.sql"), "utf8"));
const DB = { prepare(sql) {
  let args = [];
  return {
    bind(...values) { args = values; return this; },
    async first() { return db.prepare(sql).get(...args) || null; },
    async all() { return { results: db.prepare(sql).all(...args) }; },
    async run() { return { meta: { changes: Number(db.prepare(sql).run(...args).changes) } }; }
  };
} };
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, options) => {
  const url = new URL(input);
  if (url.hostname === "api.open-meteo.com") {
    return Response.json({
      timezone: "America/New_York",
      current: { time: "2026-11-29T13:15", temperature_2m: 60, wind_speed_10m: 10, weather_code: 0 },
      hourly: { time: ["2026-11-29T13:00", "2026-11-29T14:00"], temperature_2m: [60, 59], weather_code: [0, 1] },
      daily: { time: ["2026-11-29"], temperature_2m_max: [62], temperature_2m_min: [40], weather_code: [0] }
    });
  }
  return realFetch(input, options);
};
const env = { DB, RTG_FREE_ACCESS: "true", ASSETS: { async fetch(request) {
  const path = resolve(root, "." + new URL(request.url).pathname);
  if (!path.startsWith(root + "/")) return new Response("Not found", { status: 404 });
  try {
    const type = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }[extname(path)] || "application/octet-stream";
    return new Response(await readFile(path), { headers: { "content-type": type } });
  } catch { return new Response("Not found", { status: 404 }); }
} } };
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const request = new Request(`http://${req.headers.host}${req.url}`, {
    method: req.method, headers: req.headers, body: body.length ? body : undefined
  });
  const response = await worker.fetch(request, env);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
});
server.listen(0, "0.0.0.0", () => console.log(`http://127.0.0.1:${server.address().port}`));
