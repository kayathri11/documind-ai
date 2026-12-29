import { documentHandlers } from "@/lib/documents/route-handlers";

export const runtime = "nodejs";

export const GET = documentHandlers.get;
export const POST = documentHandlers.post;
