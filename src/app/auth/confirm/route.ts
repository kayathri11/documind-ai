
import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  let destination = "/auth/error";

  if (code) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) destination = "/dashboard";
    } catch {
      console.error("[auth] confirmation exchange failed");
    }
  }

  return new Response(null, {
    status: 307,
    headers: { Location: destination, "Cache-Control": "private, no-store" },
  });
}
