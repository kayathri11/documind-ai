import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_FILE_SIZE, validatePdf } from "../src/lib/documents/validation.ts";
import { uploadLimits } from "../src/lib/documents/upload-limits.ts";
import { documentId, fakeSupabase, fixture, otherUser, owner, retryKey } from "./fake-supabase.mjs";

const url = "https://workspace.invalid/api/documents";
const pdf = (content = "%PDF-1.7\n", name = "sample.pdf", type = "application/pdf") => new File([content], name, { type });

function upload(file = pdf(), key = retryKey, headers = {}) {
  const body = new FormData();
  body.append("file", file);
  return new Request(url, { method: "POST", body, headers: key === null ? headers : { "Idempotency-Key": key, ...headers } });
}

function remove(handlers, id = documentId, headers = {}) {
  return handlers.remove(new Request(`${url}/${id}`, { method: "DELETE", headers }), Promise.resolve({ id }));
}

async function documentFrom(response, status) {
  assert.equal(response.status, status);
  return (await response.json()).document;
}

test("accepts a PDF header and case-insensitive extension", async () => {
  assert.equal(await validatePdf(pdf(undefined, "sample.PDF")), null);
});

for (const [name, makeFile, error] of [
  ["empty PDF", () => pdf(""), /empty/],
  ["oversized PDF", () => pdf(new Uint8Array(MAX_FILE_SIZE + 1)), /10 MB/],
  ["incorrect suffix", () => pdf(undefined, "wrong.txt"), /Only PDF/],
  ["incorrect MIME type", () => pdf(undefined, undefined, "text/plain"), /type/],
  ["spoofed PDF header", () => pdf("not a PDF"), /header/],
  ["oversized filename", () => pdf(undefined, `${"x".repeat(252)}.pdf`), /file name/i],
]) {
  test(`rejects ${name}`, async () => assert.match(await validatePdf(makeFile()), error));
}

test("all document methods deny unauthenticated requests before backend access", async () => {
  const mock = fakeSupabase();
  const handlers = mock.handlers(null);
  const responses = await Promise.all([handlers.get(), handlers.post(upload()), remove(handlers)]);
  for (const response of responses) {
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
  assert.deepEqual(mock.calls, []);
});

test("mutation routes reject cross-origin browser requests", async () => {
  const mock = fakeSupabase();
  assert.equal((await mock.handlers().post(upload(pdf(), retryKey, { origin: "https://elsewhere.invalid" }))).status, 403);
  assert.equal((await remove(mock.handlers(), documentId, { "sec-fetch-site": "same-site" })).status, 403);
  assert.deepEqual(mock.calls, []);
});

test("same-origin browser requests work when Next resolves the route against an internal URL", async () => {
  const mock = fakeSupabase();
  const { post } = mock.handlers(null);
  const behindProxy = { host: "workspace.invalid", "x-forwarded-proto": "https" };
  const request = (headers) => new Request("http://internal.invalid/api/documents", {
    method: "POST", headers: { ...behindProxy, ...headers },
  });

  assert.equal((await post(request({ origin: "https://workspace.invalid", "sec-fetch-site": "same-origin" }))).status, 401);
  assert.equal((await post(request({ origin: "https://workspace.invalid" }))).status, 401);
  assert.equal((await post(request({ origin: "https://elsewhere.invalid" }))).status, 403);
  assert.deepEqual(mock.calls, []);
});

test("validates multipart format, request key, and the single-file rule", async () => {
  const mock = fakeSupabase();
  const { post } = mock.handlers();
  const twoFiles = new FormData();
  twoFiles.append("file", pdf());
  twoFiles.append("file", pdf());
  assert.equal((await post(new Request(url, { method: "POST", body: "plain" }))).status, 415);
  assert.equal((await post(new Request(url, { method: "POST", body: twoFiles }))).status, 400);
  assert.equal((await post(upload(pdf(), "invalid"))).status, 400);
  assert.equal((await post(upload(pdf("spoofed")))).status, 400);
  assert.deepEqual(mock.calls.map(({ path }) => path), Array(3).fill("/rest/v1/rpc/documind_take_upload_attempt"));
});

test("bounds uploads with no Content-Length or a falsely small value", async () => {
  const mock = fakeSupabase();
  for (const headers of [{}, { "content-length": "1" }]) {
    let cancelled = false;
    const body = new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(MAX_FILE_SIZE + 65537)); },
      cancel() { cancelled = true; },
    });
    const request = new Request(url, {
      method: "POST", body, duplex: "half",
      headers: { "content-type": "multipart/form-data; boundary=synthetic", ...headers },
    });
    const response = await mock.handlers().post(request);
    assert.equal(response.status, 413);
    assert.equal(cancelled, true);
  }
  assert.deepEqual(mock.calls.map(({ path }) => path), Array(2).fill("/rest/v1/rpc/documind_take_upload_attempt"));
});

test("accepts a PDF at the configured size limit", async () => {
  const bytes = new Uint8Array(MAX_FILE_SIZE);
  bytes.set(new TextEncoder().encode("%PDF-"));
  const result = await documentFrom(await fakeSupabase().handlers().post(upload(pdf(bytes))), 201);
  assert.equal(result.file_size, MAX_FILE_SIZE);
});

test("invalid document ID fails before database or storage access", async () => {
  const mock = fakeSupabase();
  assert.equal((await remove(mock.handlers(), "invalid")).status, 400);
  assert.deepEqual(mock.calls, []);
});

test("list includes the owner's unfinished uploads without exposing retry metadata", async () => {
  const mock = fakeSupabase();
  const row = fixture();
  mock.rows.set(row.id, { ...row, upload_key: retryKey, content_sha256: "internal" });
  const unfinished = { ...row, id: retryKey, storage_state: "uploading" };
  mock.rows.set(retryKey, unfinished);
  const response = await mock.handlers().get();
  assert.deepEqual((await response.json()).documents, [row, unfinished]);
  assert.deepEqual((await (await mock.handlers(otherUser).get()).json()).documents, []);
  assert.equal(mock.calls[0].privileged, false);
  assert.equal(mock.calls[0].filters.user_id, `eq.${owner}`);
});

test("another user cannot delete the document or invoke privileged operations", async () => {
  const mock = fakeSupabase();
  mock.rows.set(documentId, fixture());
  assert.equal((await remove(mock.handlers(otherUser))).status, 404);
  assert.equal(mock.calls.length, 1);
  assert.equal(mock.calls[0].privileged, false);
  assert.equal(mock.calls[0].filters.user_id, `eq.${otherUser}`);
});

test("deletion refuses noncanonical legacy paths before privileged access", async () => {
  const mock = fakeSupabase();
  mock.rows.set(documentId, { ...fixture(), file_path: `${otherUser}/${documentId}/document.pdf` });
  assert.equal((await remove(mock.handlers())).status, 503);
  assert.equal(mock.calls.length, 1);
  assert.equal(mock.rows.size, 1);
});

test("reservation failure performs no storage writes and returns a sanitized error", async () => {
  const mock = fakeSupabase();
  mock.failures.add("reserve");
  const response = await mock.handlers().post(upload());
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /provider diagnostic/);
  assert.equal(mock.calls.length, 2);
  assert.equal(mock.objects.size, 0);
});

test("upload derives ownership, path, and processing state even when extra fields are supplied", async () => {
  const mock = fakeSupabase();
  const body = new FormData();
  body.append("file", pdf());
  body.append("user_id", otherUser);
  body.append("file_path", fixture().file_path);
  body.append("status", "completed");
  const response = await mock.handlers().post(new Request(url, { method: "POST", body }));
  const document = await documentFrom(response, 201);
  assert.equal(document.user_id, owner);
  assert.equal(document.status, "pending");
  assert.equal(document.file_path, `${owner}/${document.id}/document.pdf`);
});

test("storage failure leaves an unfinished reservation that is recoverable without the key", async () => {
  const mock = fakeSupabase();
  mock.failures.add("upload");
  assert.equal((await mock.handlers().post(upload())).status, 503);
  assert.equal([...mock.rows.values()][0].storage_state, "uploading");
  const { documents } = await (await mock.handlers().get()).json();
  assert.equal(documents[0].storage_state, "uploading");
  mock.failures.clear();
  const recovered = await documentFrom(await mock.handlers().post(upload(pdf(), null)), 201);
  assert.equal(recovered.id, documents[0].id);
  assert.equal((await documentFrom(await mock.handlers().post(upload(pdf(), null)), 200)).id, recovered.id);
  assert.equal(mock.rows.size, 1);
  assert.equal(mock.objects.size, 1);
});

test("storage quota counts incomplete reservations and prevents concurrent distinct uploads exceeding the limit", async () => {
  const file = pdf();
  const mock = fakeSupabase({ quota: file.size });
  const responses = await Promise.all([
    mock.handlers().post(upload(file, null)),
    mock.handlers().post(upload(pdf(undefined, "different.pdf"), null)),
  ]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 403]);
  assert.equal(mock.rows.size, 1);
  assert.equal(mock.objects.size, 1);
  assert.equal((await mock.handlers(otherUser).post(upload(file, null))).status, 201);
});

test("rate refusal returns Retry-After before reading a body or sending bytes to Storage", async () => {
  const mock = fakeSupabase({ attempts: 1 });
  assert.equal((await mock.handlers().post(new Request(url, { method: "POST", body: "bad" }))).status, 415);
  const request = upload();
  const response = await mock.handlers().post(request);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "900");
  assert.equal(request.bodyUsed, false);
  assert.equal(mock.objects.size, 0);
  assert.deepEqual(mock.calls.map(({ path }) => path), Array(2).fill("/rest/v1/rpc/documind_take_upload_attempt"));
});

test("upload limit settings use bounded positive integers", () => {
  assert.deepEqual(uploadLimits({}), { quota: 25 * 1024 * 1024, attempts: 6, windowSeconds: 900 });
  assert.deepEqual(uploadLimits({ DOCUMENT_STORAGE_QUOTA_BYTES: "20000000", DOCUMENT_UPLOAD_RATE_LIMIT: "4", DOCUMENT_UPLOAD_WINDOW_SECONDS: "70" }),
    { quota: 20000000, attempts: 4, windowSeconds: 70 });
  assert.throws(() => uploadLimits({ DOCUMENT_UPLOAD_RATE_LIMIT: "0" }), /Invalid document upload limits/);
  assert.throws(() => uploadLimits({ DOCUMENT_STORAGE_QUOTA_BYTES: "999999999999999999999" }), /Invalid document upload limits/);
});

test("only the owner can explicitly discard an inactive reservation and recover its quota", async () => {
  const mock = fakeSupabase({ quota: pdf().size });
  mock.failures.add("upload");
  assert.equal((await mock.handlers().post(upload())).status, 503);
  const row = [...mock.rows.values()][0];
  assert.equal((await remove(mock.handlers(otherUser), row.id)).status, 404);
  assert.equal((await remove(mock.handlers(), row.id)).status, 409);
  assert.equal((await mock.handlers().post(upload(pdf(undefined, "other.pdf"), null))).status, 403);
  row.upload_touched_at = new Date(Date.now() - 901_000).toISOString();
  assert.equal((await remove(mock.handlers(), row.id)).status, 200);
  mock.failures.clear();
  assert.equal((await mock.handlers().post(upload(pdf(undefined, "other.pdf"), null))).status, 201);
});

for (const failure of ["probe-auth", "probe-network", "probe-500", "probe-bucket"]) {
  test(`installed Storage SDK throws for ${failure} and deletion retains metadata`, async () => {
    const mock = fakeSupabase();
    mock.rows.set(documentId, fixture());
    mock.failures.add(failure);
    await assert.rejects(mock.bucket.exists(fixture().file_path));
    const response = await remove(mock.handlers());
    assert.equal(response.status, 503);
    assert.equal(mock.rows.get(documentId).storage_state, "deleting");
  });
}

test("SDK returns false for uncoded 404 but only explicit NoSuchKey permits deletion", async () => {
  const mock = fakeSupabase();
  mock.rows.set(documentId, fixture());
  mock.failures.add("probe-bare-404");
  const ambiguous = await mock.bucket.exists(fixture().file_path);
  assert.equal(ambiguous.data, false);
  assert.equal(ambiguous.error.code, undefined);
  assert.equal((await remove(mock.handlers())).status, 503);
  mock.failures.clear();
  const missing = await mock.bucket.exists(fixture().file_path);
  assert.equal(missing.data, false);
  assert.equal(missing.error.code, "NoSuchKey");
  assert.equal((await remove(mock.handlers())).status, 200);
  assert.equal(mock.rows.size, 0);
});

test("a lost storage response can be resolved against the reserved object", async () => {
  const mock = fakeSupabase();
  mock.failures.add("upload-response");
  const document = await documentFrom(await mock.handlers().post(upload()), 201);
  assert.equal(document.storage_state, "ready");
  assert.equal(mock.objects.size, 1);
});

test("publish failure after writing the PDF can be retried on the same row and object", async () => {
  const mock = fakeSupabase();
  mock.failures.add("ready");
  assert.equal((await mock.handlers().post(upload())).status, 503);
  assert.equal(mock.objects.size, 1);
  const row = [...mock.rows.values()][0];
  assert.equal(row.storage_state, "uploading");
  mock.failures.clear();
  const document = await documentFrom(await mock.handlers().post(upload()), 201);
  assert.equal(document.id, row.id);
  assert.equal(mock.objects.size, 1);
});

test("parallel duplicate requests converge on the same document without overwriting the object", async () => {
  const mock = fakeSupabase();
  const responses = await Promise.all([mock.handlers().post(upload()), mock.handlers().post(upload())]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 201]);
  const documents = await Promise.all(responses.map(async (response) => (await response.json()).document));
  assert.equal(documents[0].id, documents[1].id);
  assert.equal(mock.rows.size, 1);
  assert.equal(mock.objects.size, 1);
});

test("upload keys are bound to the same user and file, including the input bytes", async () => {
  const mock = fakeSupabase();
  const original = await documentFrom(await mock.handlers().post(upload()), 201);
  assert.equal((await mock.handlers().post(upload(pdf("%PDF-1.8\n")))).status, 409);
  assert.equal((await mock.handlers().post(upload(pdf(undefined, "different.pdf")))).status, 409);
  const other = await documentFrom(await mock.handlers(otherUser).post(upload()), 201);
  assert.notEqual(other.id, original.id);
  assert.equal(mock.rows.size, 2);
});

test("deletion mark failure leaves the ready row and object intact", async () => {
  const mock = fakeSupabase();
  mock.rows.set(documentId, fixture());
  mock.objects.add(fixture().file_path);
  mock.failures.add("deleting");
  assert.equal((await remove(mock.handlers())).status, 503);
  assert.equal(mock.rows.get(documentId).storage_state, "ready");
  assert.equal(mock.objects.size, 1);
});

test("failed object deletion leaves a visible, retryable deleting row", async () => {
  const mock = fakeSupabase();
  mock.rows.set(documentId, fixture());
  mock.objects.add(fixture().file_path);
  mock.failures.add("remove");
  assert.equal((await remove(mock.handlers())).status, 503);
  assert.equal(mock.objects.size, 1);
  const { documents } = await (await mock.handlers().get()).json();
  assert.equal(documents[0].storage_state, "deleting");
  mock.failures.clear();
  assert.equal((await remove(mock.handlers())).status, 200);
  assert.equal(mock.objects.size, 0);
  assert.equal(mock.rows.size, 0);
});

test("retries metadata deletion after the PDF is already gone", async () => {
  const mock = fakeSupabase();
  mock.rows.set(documentId, fixture());
  mock.objects.add(fixture().file_path);
  mock.failures.add("delete");
  assert.equal((await remove(mock.handlers())).status, 503);
  assert.equal(mock.objects.size, 0);
  assert.equal(mock.rows.get(documentId).storage_state, "deleting");
  mock.failures.clear();
  assert.equal((await remove(mock.handlers())).status, 200);
  assert.equal(mock.rows.size, 0);
});

test("a lost removal response does not leave stale document metadata if absence is confirmed", async () => {
  const mock = fakeSupabase();
  mock.rows.set(documentId, fixture());
  mock.objects.add(fixture().file_path);
  mock.failures.add("remove-response");
  assert.equal((await remove(mock.handlers())).status, 200);
  assert.equal(mock.rows.size, 0);
  assert.equal(mock.objects.size, 0);
});

test("concurrent deletions converge without double-removal errors", async () => {
  const mock = fakeSupabase();
  mock.rows.set(documentId, fixture());
  mock.objects.add(fixture().file_path);
  const responses = await Promise.all([remove(mock.handlers()), remove(mock.handlers())]);
  assert.deepEqual(responses.map(({ status }) => status), [200, 200]);
  assert.equal(mock.rows.size, 0);
  assert.equal(mock.objects.size, 0);
});

test("a duplicate upload that writes after deletion cleans up its late object", async () => {
  const mock = fakeSupabase();
  const paused = Promise.withResolvers();
  const started = Promise.withResolvers();
  mock.hooks.beforeUpload = async () => {
    delete mock.hooks.beforeUpload;
    started.resolve();
    await paused.promise;
  };
  const late = mock.handlers().post(upload());
  await started.promise;
  try {
    const finished = await documentFrom(await mock.handlers().post(upload()), 201);
    assert.equal((await remove(mock.handlers(), finished.id)).status, 200);
  } finally {
    paused.resolve();
  }
  assert.equal((await late).status, 409);
  assert.equal(mock.rows.size, 0);
  assert.equal(mock.objects.size, 0);
});
