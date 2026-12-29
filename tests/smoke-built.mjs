import assert from "node:assert/strict";
import { createServer } from "node:http";
import next from "next";

process.env.NEXT_TELEMETRY_DISABLED = "1";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://supabase.invalid";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "synthetic-build-key";

const server = createServer();
let app;

try {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  app = next({ dev: false, hostname: "127.0.0.1", port });
  await app.prepare();
  server.on("request", app.getRequestHandler());
  const base = `http://127.0.0.1:${port}`;
  const browser = { origin: base, "sec-fetch-site": "same-origin" };
  const cases = [
    { method: "GET", path: "/dashboard", status: 307, location: "/login" },
    { method: "GET", path: "/dashboard/missing", status: 307, location: "/login" },
    { method: "GET", path: "/login", status: 200 },
    { method: "GET", path: "/auth/confirm", status: 307, location: "/auth/error" },
    { method: "GET", path: "/api/documents", status: 401 },
    { method: "POST", path: "/api/documents", status: 401, headers: browser },
    { method: "POST", path: "/api/documents", status: 401, headers: { origin: base } },
    { method: "POST", path: "/api/documents", status: 403, headers: { origin: "https://foreign.invalid" } },
    {
      method: "DELETE", path: "/api/documents/00000000-0000-4000-a000-000000000003",
      status: 401, headers: browser,
    },
  ];

  for (const { method, path, status, location, headers } of cases) {
    const response = await fetch(base + path, { method, headers, redirect: "manual" });
    assert.equal(response.status, status, `${method} ${path}`);
    if (location) {
      assert.ok(response.headers.has("location"));
      assert.equal(new URL(response.headers.get("location"), base).href, base + location);
    }
    assert.match(response.headers.get("cache-control"), /no-store/);
    await response.arrayBuffer();
    console.log(`${method} ${path}: ${status}`);
  }
  console.log(`${cases.length} anonymous HTTP smoke checks passed.`);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (server.listening) await new Promise((resolve) => server.close(resolve));
  await app?.close();
}
