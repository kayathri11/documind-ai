
import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import type { ApiError } from "@/types/document";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

function errorResponse(message: string, status: number) {
  return NextResponse.json<ApiError>(
    { error: message },
    { status }
  );
}

export async function DELETE(
  _request: Request,
  { params }: RouteContext
) {
  try {
    const supabase = await createClient();

    // 1. Verify authentication
    const { data, error: authError } =
      await supabase.auth.getUser();

    if (authError || !data.user) {
      return errorResponse(
        "You must be signed in to delete documents.",
        401
      );
    }

    const user = data.user;
    const { id } = await params;

    // 2. Validate document ID
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!uuidPattern.test(id)) {
      return errorResponse("Invalid document ID.", 400);
    }

    // 3. Find the document owned by this user
    const { data: document, error: lookupError } =
      await supabase
        .from("documents")
        .select("id, user_id, file_path")
        .eq("id", id)
        .eq("user_id", user.id)
        .maybeSingle();

    if (lookupError) {
      console.error(
        "Document lookup failed:",
        lookupError.message
      );

      return errorResponse(
        "Unable to retrieve the document.",
        500
      );
    }

    if (!document) {
      return errorResponse("Document not found.", 404);
    }

    // 4. Verify the expected storage path
    const expectedPath =
      `${user.id}/${document.id}/document.pdf`;

    if (document.file_path !== expectedPath) {
      console.error("Unexpected document storage path.");

      return errorResponse(
        "Invalid document storage path.",
        500
      );
    }

    // 5. Delete the PDF from private storage
    const { error: storageError } =
      await supabase.storage
        .from("documents")
        .remove([expectedPath]);

    if (storageError) {
      console.error(
        "Storage deletion failed:",
        storageError.message
      );

      return errorResponse(
        "Unable to delete the stored PDF.",
        500
      );
    }

    // 6. Delete the database record
    const { data: deletedDocument, error: databaseError } =
      await supabase
        .from("documents")
        .delete()
        .eq("id", document.id)
        .eq("user_id", user.id)
        .select("id")
        .maybeSingle();

    if (databaseError) {
      console.error(
        "Database deletion failed:",
        databaseError.message
      );

      return errorResponse(
        "Unable to delete document information. Please retry.",
        500
      );
    }

    if (!deletedDocument) {
      return errorResponse("Document not found.", 404);
    }

    // 7. Return successful response
    return NextResponse.json(
      {
        message: "Document deleted successfully.",
        id: deletedDocument.id,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Unexpected deletion error:", error);

    return errorResponse(
      "An unexpected error occurred.",
      500
    );
  }
}
