function positiveInteger(value: string | undefined, fallback: number, maximum: number) {
  if (value === undefined) return fallback;
  const number = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(number) || number > maximum) {
    throw new Error("Invalid document upload limits.");
  }
  return number;
}

export function uploadLimits(env = process.env) {
  return {
    quota: positiveInteger(env.DOCUMENT_STORAGE_QUOTA_BYTES, 25 * 1024 * 1024, 1024 * 1024 * 1024),
    attempts: positiveInteger(env.DOCUMENT_UPLOAD_RATE_LIMIT, 6, 1000),
    windowSeconds: positiveInteger(env.DOCUMENT_UPLOAD_WINDOW_SECONDS, 900, 86400),
  };
}
