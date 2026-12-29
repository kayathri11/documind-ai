import { documentHandlers } from "@/lib/documents/route-handlers";

export const runtime = "nodejs";

export function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  return documentHandlers.remove(request, context.params);
}
