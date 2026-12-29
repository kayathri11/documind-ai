import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import next from "next";

const API = "http://127.0.0.1:55421";
const APP = "http://127.0.0.1:43173";
const MAIL = "http://127.0.0.1:55424";
const QUOTA = 8192;
const runId = randomUUID();
let passed = 0;

class CheckFailure extends Error {}

function check(condition, label) {
  if (!condition) throw new CheckFailure(label);
}

async function scenario(label, run) {
  await run();
  passed++;
  console.log(`PASS ${label}`);
}

function localFetch(input, options) {
  const destination = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  check([APP, API, MAIL].includes(destination.origin), "Refused a request outside the disposable loopback stack.");
  return fetch(input, { signal: AbortSignal.timeout(15000), ...options, redirect: "manual" });
}

function browser(key) {
  const jar = new Map();
  const sdk = createServerClient(API, key, {
    global: { fetch: localFetch },
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => {
        for (const { name, value, options } of cookies) {
          if (options.maxAge === 0 || !value) jar.delete(name);
          else jar.set(name, value);
        }
      },
    },
  });
  async function request(path, options = {}) {
    const destination = new URL(path, APP);
    check(destination.origin === APP, "Refused to forward the test session outside the app.");
    const headers = new Headers(options.headers);
    headers.set("cookie", [...jar].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("; "));
    if (options.method && options.method !== "GET") {
      headers.set("origin", APP);
      headers.set("sec-fetch-site", "same-origin");
    }
    const response = await localFetch(destination, { ...options, headers });
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attributes] = line.split(";");
      const equals = pair.indexOf("=");
      if (equals < 1) continue;
      const name = pair.slice(0, equals);
      const value = pair.slice(equals + 1);
      if (!value || attributes.some((attribute) => /^\s*max-age=0\s*$/i.test(attribute))) jar.delete(name);
      else jar.set(name, decodeURIComponent(value));
    }
    return response;
  }
  return { sdk, request };
}

function redirected(response, pathname) {
  const location = response.headers.get("location");
  return response.status >= 300 && response.status < 400 && location &&
    new URL(location, APP).href === new URL(pathname, APP).href;
}

async function confirmedSignup(account, email, password) {
  const { data, error } = await account.sdk.auth.signUp({
    email, password, options: { emailRedirectTo: `${APP}/auth/confirm`, data: { full_name: "Phase 3 fixture" } },
  });
  check(!error && data.user && !data.session, "Signup did not return a user awaiting email confirmation.");

  const inbox = new URL("/view/latest.html", MAIL);
  inbox.searchParams.set("query", `to:${email}`);
  let href;
  for (let attempt = 0; attempt < 25 && !href; attempt++) {
    const response = await localFetch(inbox);
    if (response.ok) {
      const html = await response.text();
      href = [...html.matchAll(/href=["']([^"']+)["']/gi)].map((match) => match[1].replaceAll("&amp;", "&"))
        .find((link) => link.startsWith(`${API}/auth/v1/verify?`));
    }
    if (!href) await delay(400);
  }
  check(href, "Local Mailpit did not return a confirmation link for the test account.");
  const verified = await localFetch(href);
  const destination = verified.headers.get("location");
  check(destination && verified.status >= 300 && verified.status < 400, "Auth did not redirect the verified email.");
  const callback = new URL(destination, API);
  check(callback.origin === APP && callback.pathname === "/auth/confirm" && callback.searchParams.has("code"),
    "Auth did not return a local PKCE confirmation callback.");
  const confirmed = await account.request(callback);
  check(redirected(confirmed, "/dashboard"), "The app failed to exchange the confirmation code for a session.");
  return data.user.id;
}

async function signedIn(account, email, password) {
  const { data, error } = await account.sdk.auth.signInWithPassword({ email, password });
  check(!error && data.session, "Password login failed for the disposable account.");
  return data.session;
}

function fixturePdf(label, padding = 0) {
  let pdf = "%PDF-1.4\n";
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>"];
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  pdf += `% ${label}${"x".repeat(padding)}\n`;
  const xref = pdf.length;
  pdf += `xref\n0 4\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new File([pdf], `${runId}-${label}.pdf`, { type: "application/pdf" });
}

async function upload(account, pdf) {
  const body = new FormData();
  body.append("file", pdf);
  return account.request("/api/documents", { method: "POST", body });
}

async function list(account) {
  const response = await account.request("/api/documents");
  check(response.ok, "Document listing failed for an authenticated account.");
  return (await response.json()).documents;
}

const server = createServer();
let app;

try {
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.SUPABASE_SECRET_KEY;
  check(process.env.PHASE3_LOCAL_INTEGRATION === "1" && process.env.NEXT_PUBLIC_SUPABASE_URL === API && key && secret,
    "Run through the disposable workdir launcher after explicit migration approval.");
  const admin = createClient(API, secret, {
    global: { fetch: localFetch }, auth: { persistSession: false, autoRefreshToken: false },
  });
  const bucket = admin.storage.from("documents");
  const { error: bucketError, data: bucketInfo } = await admin.storage.getBucket("documents");
  check(!bucketError && bucketInfo?.public === false, "The disposable Phase 3 migration or private bucket is missing.");

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(43173, "127.0.0.1", resolve);
  });
  app = next({ dev: false, hostname: "127.0.0.1", port: 43173 });
  await app.prepare();
  server.on("request", app.getRequestHandler());

  const anonymous = browser(key);
  let owner = browser(key);
  const other = browser(key);
  const ownerEmail = `phase3-a-${runId}@example.com`;
  const otherEmail = `phase3-b-${runId}@example.com`;
  const password = `Phase3-test-${randomUUID()}!`;
  let ownerId;
  let otherId;

  await scenario("anonymous access, two Mailpit confirmations, password login, and profile isolation", async () => {
    check(redirected(await anonymous.request("/dashboard"), "/login"), "Anonymous dashboard access was not redirected.");
    check((await anonymous.request("/api/documents")).status === 401, "Anonymous API access was not denied.");
    ownerId = await confirmedSignup(owner, ownerEmail, password);
    otherId = await confirmedSignup(other, otherEmail, password);
    check(ownerId !== otherId, "Expected distinct test accounts.");
    check(!(await owner.sdk.auth.signOut({ scope: "local" })).error, "Initial sign-out failed.");
    await signedIn(owner, ownerEmail, password);
    check((await owner.request("/dashboard")).status === 200, "Authenticated dashboard load failed.");
    const { data, error } = await owner.sdk.from("profiles").select("id,full_name").in("id", [ownerId, otherId]);
    check(!error && data.length === 1 && data[0].id === ownerId && data[0].full_name === "Phase 3 fixture",
      "Profile trigger or owner-only profile permissions failed.");
  });

  const file = fixturePdf("interrupted");
  let document;
  await scenario("re-login and lost-key upload recovery after the PDF reaches Storage", async () => {
    const digest = createHash("sha256").update(new Uint8Array(await file.arrayBuffer())).digest("hex");
    const { data, error } = await admin.rpc("documind_reserve_upload", {
      p_user: ownerId, p_key: randomUUID(), p_name: file.name, p_size: file.size, p_digest: digest, p_quota: QUOTA,
    });
    check(!error && data?.outcome === "reserved" && data.document?.storage_state === "uploading", "Could not seed an interrupted reservation.");
    const pending = data.document;
    check(pending.user_id === ownerId && pending.file_path === `${ownerId}/${pending.id}/document.pdf`, "Reservation is not scoped to the fixture owner.");
    const saved = await bucket.upload(pending.file_path, file, { contentType: "application/pdf", upsert: false });
    check(!saved.error, "Could not seed the interrupted upload's PDF.");
    const visible = await list(owner);
    check(visible.some((row) => row.id === pending.id && row.storage_state === "uploading"), "Owner cannot see the unfinished reservation.");
    check(!(await owner.sdk.auth.signOut({ scope: "local" })).error, "Sign-out before recovery failed.");
    owner = browser(key);
    await signedIn(owner, ownerEmail, password);
    const recovered = await upload(owner, file);
    check(recovered.status === 201, "Recovery with the original PDF and no retry key failed.");
    document = (await recovered.json()).document;
    check(document?.id === pending.id && document.storage_state === "ready", "Recovery published a different row or an incomplete document.");
    const repeated = await upload(owner, file);
    check(repeated.status === 200 && (await repeated.json()).document?.id === document.id, "Completed upload was duplicated on retry.");
  });

  await scenario("two-account app, Data API, and private Storage denial", async () => {
    check(!(await list(other)).some((row) => row.id === document.id), "The other account listed the owner's document.");
    check((await other.request(`/api/documents/${document.id}`, { method: "DELETE" })).status === 404,
      "The other account could delete or distinguish the owner's document.");
    const rows = await other.sdk.from("documents").select("id").eq("id", document.id);
    check(!rows.error && rows.data.length === 0, "Direct cross-account document read was not filtered.");
    const anonymousRows = await anonymous.sdk.from("documents").select("id").eq("id", document.id);
    check(anonymousRows.error?.code === "42501" || (!anonymousRows.error && anonymousRows.data.length === 0),
      "Anonymous direct Data API read was not denied.");
    const change = await owner.sdk.from("documents").update({ status: "completed" }).eq("id", document.id);
    check(change.error?.code === "42501", "Direct document status update was not denied.");
    const injectedId = randomUUID();
    const injected = await owner.sdk.from("documents").insert({
      id: injectedId, user_id: ownerId, file_name: file.name,
      file_path: `${ownerId}/${injectedId}/document.pdf`, file_size: file.size,
    });
    check(injected.error?.code === "42501", "Direct document insert was not denied.");
    const removed = await owner.sdk.from("documents").delete().eq("id", document.id);
    check(removed.error?.code === "42501", "Direct document deletion was not denied.");
    for (const account of [owner, other, anonymous]) {
      const result = await account.sdk.storage.from("documents").download(document.file_path);
      check(result.error && !result.data, "A browser role could download the private PDF directly.");
    }
    const storage = owner.sdk.storage.from("documents");
    const directUpload = await storage.upload(`${ownerId}/${randomUUID()}/document.pdf`, file, { contentType: "application/pdf" });
    check(directUpload.error && !directUpload.data, "A browser role could write to private document Storage.");
    await storage.remove([document.file_path]);
    const stillPresent = await bucket.exists(document.file_path);
    check(stillPresent.data && !stillPresent.error, "A browser role removed the stored test PDF.");
  });

  let quotaWinner;
  let otherDocument;
  await scenario("concurrent quota enforcement and a separate account allowance", async () => {
    const results = await Promise.all([upload(owner, fixturePdf("quota-a", 5000)), upload(owner, fixturePdf("quota-b", 5000))]);
    check(results.map(({ status }) => status).sort().join(",") === "201,403", "A concurrent upload bypassed quota or both uploads failed.");
    quotaWinner = (await results.find(({ status }) => status === 201).json()).document;
    const separate = await upload(other, fixturePdf("other", 5000));
    check(separate.status === 201, "The owner's quota incorrectly reduced the second account's allowance.");
    otherDocument = (await separate.json()).document;
    check(otherDocument?.user_id === otherId && !(await list(owner)).some((row) => row.id === otherDocument.id),
      "The second account's document was not isolated.");
  });

  await scenario("HTTP rate limit, Retry-After, and independent account window", async () => {
    const invalid = { method: "POST", body: "unsupported media" };
    let limited;
    for (let attempt = 0; attempt <= 8; attempt++) {
      const response = await owner.request("/api/documents", invalid);
      if (response.status === 429) { limited = response; break; }
      check(response.status === 415, "Unexpected response while exercising the upload window.");
    }
    const retryAfter = Number(limited?.headers.get("retry-after"));
    check(limited && Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 300,
      "Upload throttling did not return a valid Retry-After header.");
    check((await other.request("/api/documents", invalid)).status === 415, "The first account's rate limit affected the second account.");
  });

  await scenario("authorized deletion removes only fixture rows and their objects", async () => {
    for (const [actor, row] of [[owner, document], [owner, quotaWinner], [other, otherDocument]]) {
      const response = await actor.request(`/api/documents/${row.id}`, { method: "DELETE" });
      check(response.ok, "Authorized deletion of a fixture failed.");
      check(!(await list(actor)).some((item) => item.id === row.id), "Deleted fixture remains listed.");
      const result = await bucket.exists(row.file_path);
      check(result.data === false && result.error?.code === "NoSuchKey", "Storage did not confirm definite absence of a deleted fixture.");
    }
  });

  await scenario("expired access token refreshes through the proxy, then sign-out denies access", async () => {
    const refresh = browser(key);
    const original = await signedIn(refresh, otherEmail, password);
    const wait = original.expires_at * 1000 - Date.now() + 1500;
    check(wait > 0 && wait <= 150000, "Set the disposable JWT expiry to 120 seconds to test actual expiry.");
    await delay(wait);
    const response = await refresh.request("/dashboard");
    check(response.status === 200 && response.headers.getSetCookie().length > 0 &&
          /no-store/.test(response.headers.get("cache-control") || ""), "Proxy did not refresh the dashboard session and protect its response.");
    const { data, error } = await refresh.sdk.auth.getSession();
    check(!error && data.session && data.session.access_token !== original.access_token,
      "The refreshed cookie did not contain a rotated access token.");
    check(!(await refresh.sdk.auth.signOut({ scope: "local" })).error, "Disposable session sign-out failed.");
    check(redirected(await refresh.request("/dashboard"), "/login") && (await refresh.request("/api/documents")).status === 401,
      "Signed-out session still had protected access.");
  });

  console.log(`${passed} disposable integration scenarios passed.`);
} catch (error) {
  console.error(error instanceof CheckFailure ? error.message : "Unexpected integration error. Inspect the disposable local service logs privately.");
  process.exitCode = 1;
} finally {
  if (server.listening) {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  }
  await app?.close();
}
