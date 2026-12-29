import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createDocumentHandlers } from "../src/lib/documents/handlers.ts";

export const owner = "00000000-0000-4000-a000-000000000001";
export const otherUser = "00000000-0000-4000-a000-000000000002";
export const documentId = "00000000-0000-4000-a000-000000000003";
export const retryKey = "00000000-0000-4000-a000-000000000004";

export function fixture() {
  return {
    id: documentId, user_id: owner, file_name: "sample.pdf",
    file_path: `${owner}/${documentId}/document.pdf`, file_size: 13,
    status: "pending", storage_state: "ready", created_at: "2026-12-24T00:00:00Z",
  };
}

const json = (data, status = 200) => Response.json(data, { status });
const databaseError = () => json({ code: "XX000", message: "provider diagnostic" }, 500);
const storageError = (status, code) => json({ statusCode: String(status), code, message: "provider diagnostic" }, status);

const dbFilters = new Set(["id", "user_id", "upload_key", "storage_state", "file_path"]);

// Exercise the real Supabase SDK's HTTP requests with disposable in-memory data.
// This double intentionally does not implement RLS. See the SQL suite for grants and RLS tests.
export function fakeSupabase({ quota = 25 * 1024 * 1024, attempts = 6 } = {}) {
  const rows = new Map();
  const objects = new Set();
  const calls = [];
  const failures = new Set();
  const hooks = {};
  const keys = new Map();
  const rate = new Map();

  async function fetchMock(endpoint, init) {
    const { pathname, searchParams } = new URL(endpoint);
    const method = init.method ?? "GET";
    const headers = new Headers(init.headers);
    const privileged = headers.get("apikey") === "synthetic-server-key";
    calls.push({ method, path: pathname, filters: Object.fromEntries(searchParams), privileged });

    if (pathname.startsWith("/rest/v1/rpc/")) {
      assert.equal(privileged, true);
      const input = JSON.parse(init.body);
      const user = input.p_user;
      const operation = pathname.split("/").at(-1);

      if (operation === "documind_take_upload_attempt") {
        if (failures.has("rate")) return databaseError();
        const used = rate.get(user) ?? 0;
        if (used >= input.p_limit) return json(input.p_window_seconds);
        rate.set(user, used + 1);
        return json(0);
      }
      if (operation === "documind_reserve_upload") {
        if (failures.has("reserve")) return databaseError();
        const key = input.p_key ? `${user}/${input.p_key}` : null;
        const matches = (row) => row.user_id === user && row.file_name === input.p_name &&
          row.file_size === input.p_size && row.content_sha256 === input.p_digest;
        let row = key ? rows.get(keys.get(key)) : undefined;
        if (row && !matches(row)) return json({ outcome: "conflict" });
        row ??= [...rows.values()].find(matches);
        if (!row) {
          const usage = [...rows.values()].filter((doc) => doc.user_id === user).reduce((sum, doc) => sum + doc.file_size, 0);
          if (usage + input.p_size > input.p_quota) return json({ outcome: "quota" });
          const id = randomUUID();
          row = { ...fixture(), id, user_id: user, file_path: `${user}/${id}/document.pdf`,
            file_name: input.p_name, file_size: input.p_size, content_sha256: input.p_digest,
            storage_state: "uploading" };
          rows.set(id, row);
        }
        if (row.storage_state === "uploading") row.upload_touched_at = new Date().toISOString();
        if (key && row.storage_state !== "deleting") keys.set(key, row.id);
        return json({ outcome: "reserved", document: row });
      }
      if (operation === "documind_begin_document_delete") {
        if (failures.has("deleting")) return databaseError();
        const row = rows.get(input.p_document);
        if (!row || row.user_id !== user) return json("missing");
        if (row.storage_state === "uploading" && Date.parse(row.upload_touched_at) > Date.now() - 900_000) {
          return json("busy");
        }
        rows.set(row.id, { ...row, storage_state: "deleting" });
        return json("deleting");
      }
      assert.fail(`Unexpected RPC: ${operation}`);
    }

    if (pathname === "/rest/v1/documents") {
      let data = [];
      const matched = [...rows.values()].filter((row) => [...searchParams].every(([field, filter]) => {
        if (!dbFilters.has(field)) return true;
        if (filter.startsWith("eq.")) return row[field] === filter.slice(3);
        assert.ok(filter.startsWith("in.("));
        return filter.slice(4, -1).split(",").includes(row[field]);
      }));
      const input = init.body ? JSON.parse(init.body) : null;
      if (method !== "GET") assert.equal(privileged, true);

      if (method === "GET") {
        data = matched;
      } else if (method === "PATCH") {
        if (failures.has(input.storage_state)) return databaseError();
        data = matched.map((row) => ({ ...row, ...input }));
        for (const row of data) rows.set(row.id, row);
      } else if (method === "DELETE") {
        if (failures.has("delete")) return databaseError();
        for (const row of matched) {
          rows.delete(row.id);
          for (const [key, id] of keys) if (id === row.id) keys.delete(key);
        }
        return new Response(null, { status: 204 });
      } else {
        assert.fail(`Unexpected document method: ${method}`);
      }
      const fields = searchParams.get("select").split(",");
      return json(data.map((row) => Object.fromEntries(fields.map((field) => [field, row[field]]))));
    }

    assert.equal(privileged, true);
    if (pathname.startsWith("/storage/v1/object/info/documents/")) {
      const path = pathname.split("/documents/")[1];
      if (failures.has("probe-network")) throw new TypeError("fetch failed");
      if (failures.has("probe-auth")) return storageError(403, "AccessDenied");
      if (failures.has("probe-500")) return storageError(500, "InternalError");
      if (failures.has("probe-bucket")) return storageError(404, "NoSuchBucket");
      if (failures.has("probe-bare-404")) return storageError(404);
      return objects.has(path) ? json({ name: path }) : storageError(404, "NoSuchKey");
    }
    if (pathname.startsWith("/storage/v1/object/documents/") && method === "POST") {
      const path = pathname.split("/documents/")[1];
      assert.equal(headers.get("x-upsert"), "false");
      if (hooks.beforeUpload) await hooks.beforeUpload(path);
      if (failures.has("upload")) return storageError(500, "InternalError");
      if (objects.has(path)) return storageError(409, "ResourceAlreadyExists");
      objects.add(path);
      if (failures.has("upload-response")) return storageError(500, "InternalError");
      return json({ Key: path });
    }
    if (pathname === "/storage/v1/object/documents" && method === "DELETE") {
      if (failures.has("remove")) return storageError(500, "InternalError");
      const { prefixes } = JSON.parse(init.body);
      const removed = prefixes.filter((path) => objects.delete(path));
      if (failures.has("remove-response")) return storageError(500, "InternalError");
      return json(removed.map((name) => ({ name })));
    }
    throw new Error(`Unexpected mock request: ${method} ${pathname}`);
  }

  function client(key) {
    return createClient("https://supabase.invalid", key, {
      global: { fetch: fetchMock }, db: { retry: false },
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  function handlers(userId = owner) {
    return createDocumentHandlers({
      createUserClient: async () => {
        const scoped = client("synthetic-public-key");
        scoped.auth.getUser = async () => ({ data: { user: userId ? { id: userId } : null }, error: null });
        return scoped;
      },
      createAdmin: () => client("synthetic-server-key"),
      getLimits: () => ({ quota, attempts, windowSeconds: 900 }),
    });
  }

  return { rows, objects, calls, failures, hooks, handlers, bucket: client("synthetic-server-key").storage.from("documents") };
}
