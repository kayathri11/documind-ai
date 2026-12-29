import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const [mode, workdir] = process.argv.slice(2);
const fixtures = [
  ["10000000-0000-4000-a000-000000000001/10000000-0000-4000-a000-000000000003/document.pdf", "%PDF-1.4\n% fixture a\n%%EOF\n"],
  ["10000000-0000-4000-a000-000000000002/10000000-0000-4000-a000-000000000004/document.pdf", "%PDF-1.4\n% fixture b\n%%EOF\n"],
];

try {
  assert.ok(mode === "seed" || mode === "verify");
  assert.ok(workdir && isAbsolute(workdir) && existsSync(join(workdir, "supabase", "config.toml")));
  assert.ok(!existsSync(join(workdir, "supabase", ".temp", "project-ref")));
  const cli = process.env.PHASE3_SUPABASE_CLI || "supabase";
  const status = JSON.parse(execFileSync(cli, ["--workdir", workdir, "status", "-o", "json"], {
    cwd: workdir, encoding: "utf8", env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  }));
  const api = status.API_URL ?? status.api?.url;
  const database = new URL(status.DB_URL ?? status.db?.url);
  const secret = status.SECRET_KEY ?? status.auth?.secret_key ?? status.SERVICE_ROLE_KEY;
  assert.equal(api, "http://127.0.0.1:55421");
  assert.ok(["127.0.0.1", "localhost"].includes(database.hostname) && database.port === "55422" && secret);

  const bucket = createClient(api, secret, { auth: { persistSession: false } }).storage.from("documents");
  for (const [path, bytes] of fixtures) {
    if (mode === "seed") {
      const { error } = await bucket.upload(path, new Blob([bytes], { type: "application/pdf" }), { upsert: false });
      assert.ok(!error);
    } else {
      const { data, error } = await bucket.download(path);
      assert.ok(!error && data);
      assert.equal(await data.text(), bytes);
    }
  }
  console.log(mode === "seed" ? "Two synthetic legacy PDFs seeded through Storage." : "Two legacy PDFs verified byte-for-byte.");
} catch {
  console.error("Disposable Storage fixture verification failed. Check the mode, isolated workdir, and seeded fixture.");
  process.exitCode = 1;
}
