import "server-only";

import { createClient } from "@supabase/supabase-js";

export function createDocumentAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;

  if (!url || !secret) {
    throw new Error("Document writes are not configured.");
  }

  // This client must never inherit an end-user session or cookies.
  return createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
