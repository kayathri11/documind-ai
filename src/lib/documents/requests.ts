import { MAX_FILE_SIZE, validatePdf } from "./validation.ts";

const MAX_UPLOAD_BODY = MAX_FILE_SIZE + 64 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string) {
  return UUID.test(value);
}

export function isSameOrigin(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  // Browsers set Fetch Metadata against the public URL before any proxy rewrites it.
  if (site && site !== "none") return site === "same-origin";

  const origin = request.headers.get("origin");
  if (!origin) return true;

  // Older browsers send Origin without Fetch Metadata. Next may supply an internal URL.
  const url = new URL(request.url);
  const host = request.headers.get("host");
  if (!host) return origin === url.origin;
  const scheme = request.headers.get("x-forwarded-proto")?.split(",", 1)[0].trim() ?? url.protocol.slice(0, -1);
  return (scheme === "https" || scheme === "http") && origin === `${scheme}://${host}`;
}

export async function readPdf(request: Request): Promise<
  { file: File } | { message: string; status: number }
> {
  const type = request.headers.get("content-type");
  if (!type || !/^multipart\/form-data\s*;/i.test(type)) {
    return { message: "Expected multipart form data.", status: 415 };
  }

  const tooLarge = { message: "The upload request is too large.", status: 413 };
  const invalid = { message: "Invalid upload request.", status: 400 };
  const length = request.headers.get("content-length");
  if (length !== null && !/^\d+$/.test(length)) return invalid;
  if (length !== null && Number(length) > MAX_UPLOAD_BODY) return tooLarge;
  if (!request.body) return invalid;

  // Bound the bytes read even when the client omits or understates Content-Length.
  const reader = request.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_UPLOAD_BODY) {
        void reader.cancel().catch(() => undefined);
        return tooLarge;
      }
      chunks.push(Uint8Array.from(value));
    }

    const form = await new Response(new Blob(chunks), {
      headers: { "content-type": type },
    }).formData();
    const files = form.getAll("file");
    const file = files[0];
    if (files.length !== 1 || !(file instanceof File)) {
      return { message: "Provide a single PDF file.", status: 400 };
    }
    if (file.size > MAX_FILE_SIZE) return tooLarge;

    const validationError = await validatePdf(file);
    return validationError ? { message: validationError, status: 400 } : { file };
  } catch {
    return invalid;
  } finally {
    reader.releaseLock();
  }
}
