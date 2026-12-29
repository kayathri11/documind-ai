import { createHash } from "node:crypto";
import { StorageApiError } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";

import { isSameOrigin, isUuid, readPdf } from "./requests.ts";
import { uploadLimits } from "./upload-limits.ts";
import type { Document } from "@/types/document";

const BUCKET = "documents";
const PUBLIC_FIELDS = "id, user_id, file_name, file_path, file_size, status, storage_state, created_at";

type DocumentRow = Document & {
  content_sha256: string | null;
};

type UploadReservation =
  | { outcome: "reserved"; document: DocumentRow }
  | { outcome: "conflict" | "quota" | "too_many_keys" };

type Clients = {
  createUserClient: () => Promise<SupabaseClient>;
  createAdmin: () => SupabaseClient;
  getLimits?: typeof uploadLimits;
};

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failure(message: string, status: number) {
  return json({ error: message }, status);
}

function unavailable(operation: string, message = "Document service unavailable. Please retry.") {
  // Provider errors can contain filenames, object paths, or request details.
  console.error(`[documents] ${operation} failed`);
  return failure(message, 503);
}

function objectPath(userId: string, id: string) {
  return `${userId}/${id}/document.pdf`;
}

function uploadResponse(row: DocumentRow, status: number) {
  const { id, user_id, file_name, file_path, file_size, created_at } = row;
  const document: Document = {
    id, user_id, file_name, file_path, file_size, created_at,
    status: row.status, storage_state: "ready",
  };
  return json({ message: "Document uploaded successfully.", document }, status);
}

type Bucket = ReturnType<SupabaseClient["storage"]["from"]>;

async function objectExists(bucket: Bucket, path: string) {
  const { data, error } = await bucket.exists(path);
  if (!error && data) return true;
  // The installed SDK also returns false for a 404 without a code. That response
  // does not prove the object is gone (for example, a missing bucket or an upstream 404).
  if (!data && error instanceof StorageApiError && error.status === 404 && error.code === "NoSuchKey") {
    return false;
  }
  throw new Error("Storage did not confirm the object state.");
}

async function removeObject(admin: SupabaseClient, path: string) {
  const bucket = admin.storage.from(BUCKET);
  const { data, error } = await bucket.remove([path]);
  if (!error && data.some((object) => object.name === path)) return true;

  // A previous attempt can remove the object before its response is lost.
  return !(await objectExists(bucket, path));
}

export function createDocumentHandlers({ createUserClient, createAdmin, getLimits = uploadLimits }: Clients) {
  async function get() {
    try {
      const client = await createUserClient();
      const { data: { user }, error: authError } = await client.auth.getUser();
      if (authError || !user) return failure("You must be signed in to view documents.", 401);

      const { data, error } = await client.from("documents").select(PUBLIC_FIELDS)
        .eq("user_id", user.id).order("created_at", { ascending: false }).order("id", { ascending: false });
      if (error) return unavailable("list", "Unable to retrieve documents. Please retry.");

      return json({ documents: data });
    } catch {
      return unavailable("list");
    }
  }

  async function post(request: Request) {
    if (!isSameOrigin(request)) return failure("Cross-origin document requests are blocked.", 403);

    try {
      const client = await createUserClient();
      const { data: { user }, error: authError } = await client.auth.getUser();
      if (authError || !user) return failure("You must be signed in to upload documents.", 401);

      const key = request.headers.get("idempotency-key");
      if (key !== null && !isUuid(key)) return failure("Invalid upload retry key.", 400);

      const limits = getLimits();
      const admin = createAdmin();
      const { data: retryAfter, error: rateError } = await admin.rpc("documind_take_upload_attempt", {
        p_user: user.id, p_limit: limits.attempts, p_window_seconds: limits.windowSeconds,
      });
      if (rateError || !Number.isInteger(retryAfter) || retryAfter < 0) return unavailable("check upload rate");
      if (retryAfter > 0) {
        const response = failure(`Too many upload attempts. Retry in ${retryAfter} seconds.`, 429);
        response.headers.set("Retry-After", String(retryAfter));
        return response;
      }

      const input = await readPdf(request);
      if ("message" in input) return failure(input.message, input.status);

      const { file } = input;
      const digest = createHash("sha256").update(new Uint8Array(await file.arrayBuffer())).digest("hex");
      const { data: result, error: reservationError } = await admin.rpc("documind_reserve_upload", {
        p_user: user.id, p_key: key, p_name: file.name, p_size: file.size, p_digest: digest, p_quota: limits.quota,
      });
      const reservation = result as UploadReservation | null;
      if (reservationError || !reservation) return unavailable("reserve upload");
      if (reservation.outcome === "quota") {
        return failure("Account storage is full. Delete a document or discard an abandoned upload before retrying.", 403);
      }
      if (reservation.outcome === "conflict") {
        return failure("This upload retry key belongs to a different file.", 409);
      }
      if (reservation.outcome === "too_many_keys") {
        return failure("Too many keys for this upload. Retry without an explicit key.", 409);
      }
      if (reservation.outcome !== "reserved") return unavailable("verify upload reservation");
      const row = reservation.document;
      if (!row || row.user_id !== user.id || !isUuid(row.id) || row.file_path !== objectPath(user.id, row.id) ||
          row.content_sha256 !== digest || row.file_name !== file.name || row.file_size !== file.size) {
        return unavailable("verify upload reservation");
      }
      if (row.storage_state === "ready") return uploadResponse(row, 200);
      if (row.storage_state === "deleting") return failure("This document is being deleted.", 409);
      if (row.storage_state !== "uploading") return unavailable("verify upload state");

      const bucket = admin.storage.from(BUCKET);
      const { error: uploadError } = await bucket.upload(row.file_path, file, {
        contentType: "application/pdf", upsert: false,
      });
      // Storage may have accepted the same reserved bytes before reporting a conflict or losing the response.
      if (uploadError && !(await objectExists(bucket, row.file_path))) {
        return unavailable("upload PDF", "Unable to upload the document. Please retry.");
      }

      const { data: completed, error: publishError } = await admin.from("documents")
        .update({ storage_state: "ready" }).eq("id", row.id).eq("user_id", user.id)
        .eq("storage_state", "uploading").select(PUBLIC_FIELDS)
        .maybeSingle().overrideTypes<DocumentRow, { merge: false }>();
      if (publishError) return unavailable("publish upload");
      if (completed) return uploadResponse(completed, 201);

      const { data: current, error: currentError } = await admin.from("documents")
        .select(PUBLIC_FIELDS).eq("id", row.id).eq("user_id", user.id)
        .maybeSingle().overrideTypes<DocumentRow, { merge: false }>();
      if (currentError) return unavailable("verify published upload");
      if (current?.storage_state === "ready") return uploadResponse(current, 200);
      if (current?.storage_state === "uploading") return unavailable("publish upload");

      // A concurrent delete won after this request read the reservation.
      if (!(await removeObject(admin, row.file_path))) return unavailable("reconcile late upload");
      return failure("This document was deleted during upload.", 409);
    } catch {
      return unavailable("upload");
    }
  }

  async function remove(request: Request, params: Promise<{ id: string }>) {
    if (!isSameOrigin(request)) return failure("Cross-origin document requests are blocked.", 403);

    try {
      const client = await createUserClient();
      const { data: { user }, error: authError } = await client.auth.getUser();
      if (authError || !user) return failure("You must be signed in to delete documents.", 401);

      const { id: rawId } = await params;
      if (!isUuid(rawId)) return failure("Invalid document ID.", 400);
      const id = rawId.toLowerCase();

      const { data: row, error: lookupError } = await client.from("documents")
        .select("id,user_id,file_path,storage_state").eq("id", id).eq("user_id", user.id)
        .maybeSingle();
      if (lookupError) return unavailable("find document for deletion");
      if (!row || row.id !== id || row.user_id !== user.id) return failure("Document not found.", 404);

      const path = objectPath(user.id, id);
      if (row.file_path !== path) return unavailable("verify document path");

      const admin = createAdmin();
      const { data: marked, error: markError } = await admin.rpc("documind_begin_document_delete", {
        p_user: user.id, p_document: id,
      });
      if (markError) return unavailable("mark deletion");
      if (marked === "busy") return failure("An upload was attempted recently. Reselect the same PDF to resume it or wait before discarding it.", 409);
      if (marked !== "missing" && marked !== "deleting") return unavailable("verify deletion state");
      if (marked === "deleting") {
        if (!(await removeObject(admin, path))) return unavailable("remove PDF");

        const { error: deleteError } = await admin.from("documents").delete()
          .eq("id", id).eq("user_id", user.id).eq("file_path", path).eq("storage_state", "deleting");
        if (deleteError) return unavailable("finish deletion");
      }

      return json({ message: "Document deleted successfully.", id });
    } catch {
      return unavailable("delete");
    }
  }

  return { get, post, remove };
}
