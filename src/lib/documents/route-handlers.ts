import { createDocumentHandlers } from "@/lib/documents/handlers";
import { createDocumentAdmin } from "@/lib/supabase/document-admin";
import { createClient } from "@/lib/supabase/server";

export const documentHandlers = createDocumentHandlers({
  createUserClient: createClient,
  createAdmin: createDocumentAdmin,
});
