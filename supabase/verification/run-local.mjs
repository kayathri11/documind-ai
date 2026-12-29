import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workdir = process.argv[2];
const repo = fileURLToPath(new URL("../../", import.meta.url));

function stop(message) {
  console.error(message);
  process.exit(1);
}

if (!workdir || !isAbsolute(workdir) || resolve(workdir) === resolve(repo) ||
    !existsSync(join(workdir, "supabase", "config.toml")) ||
    existsSync(join(workdir, "supabase", ".temp", "project-ref"))) {
  stop("Supply the absolute, unlinked disposable CLI workdir prepared for Phase 3.");
}

const status = spawnSync(process.env.PHASE3_SUPABASE_CLI || "supabase", ["--workdir", workdir, "status", "-o", "json"], {
  cwd: workdir,
  encoding: "utf8",
  env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: "1" },
});
if (status.status !== 0) stop("Cannot read disposable Supabase status. Check the CLI and local stack.");

let local;
try {
  // Keep the local keys in memory. Do not print CLI status, including on failures.
  local = JSON.parse(status.stdout);
} catch {
  stop("The CLI did not return JSON status. Check the installed version.");
}

const reportedUrl = local.API_URL ?? local.api?.url;
const api = typeof reportedUrl === "string" ? reportedUrl.replace(/\/$/, "") : undefined;
const publishable = local.PUBLISHABLE_KEY || local.auth?.publishable_key || local.ANON_KEY || local.auth?.anon_key;
const secret = local.SECRET_KEY || local.auth?.secret_key || local.SERVICE_ROLE_KEY || local.auth?.service_role_key;
if (api !== "http://127.0.0.1:55421" || !publishable || !secret) {
  stop("The status does not identify the Phase 3 loopback API and its keys.");
}

const env = {
  ...process.env,
  NEXT_TELEMETRY_DISABLED: "1",
  NEXT_PUBLIC_SUPABASE_URL: api,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishable,
  SUPABASE_SECRET_KEY: secret,
  DOCUMENT_STORAGE_QUOTA_BYTES: "8192",
  DOCUMENT_UPLOAD_RATE_LIMIT: "8",
  DOCUMENT_UPLOAD_WINDOW_SECONDS: "300",
  PHASE3_LOCAL_INTEGRATION: "1",
};
const buildArgs = process.env.PHASE3_BUILD_ENGINE === "webpack"
  ? ["run", "build", "--", "--webpack"]
  : ["run", "build"];
const options = { cwd: repo, env, stdio: "inherit" };
const build = spawnSync("npm", buildArgs, options);
if (build.status !== 0) stop("The disposable app build failed. Integration tests were skipped.");
const tests = spawnSync(process.execPath, ["tests/phase3-integration.mjs"], options);
if (tests.status !== 0) stop("Phase 3 integration verification failed.");
