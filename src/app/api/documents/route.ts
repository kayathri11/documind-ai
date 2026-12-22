
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  MAX_FILE_SIZE,
  validatePdf,
} from "@/lib/documents/validation";
import type {
  ApiError,
  DocumentUploadResponse,
} from "@/types/document";

export const runtime = "nodejs";

function errorResponse(
  message: string,
  status: number
) {
  return NextResponse.json<ApiError>(
    { error: message },
    { status }
  );
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();

    // 1. Verify authentication
    const { data, error: authError } =
      await supabase.auth.getUser();

    if (authError || !data.user) {
      return errorResponse(
        "You must be signed in to upload documents.",
        401
      );
    }

    const user = data.user;

    // 2. Check request content type
    const contentType =
      request.headers.get("content-type") ?? "";

    if (!contentType.includes("multipart/form-data")) {
      return errorResponse(
        "Expected multipart form data.",
        415
      );
    }

    // 3. Reject oversized requests early
    const contentLength =
      request.headers.get("content-length");

    if (
      contentLength &&
      Number(contentLength) >
        MAX_FILE_SIZE + 64 * 1024
    ) {
      return errorResponse(
        "The upload request is too large.",
        413
      );
    }

    // 4. Extract the uploaded file
    let formData: FormData;

    try {
      formData = await request.formData();
    } catch {
      return errorResponse(
        "Invalid upload request.",
        400
      );
    }

    const file = formData.get("file");

    if (!(file instanceof File)) {
      return errorResponse(
        "No PDF file was provided.",
        400
      );
    }

    // 5. Validate file content
    if (file.size > MAX_FILE_SIZE) {
      return errorResponse(
        "File size must not exceed 10 MB.",
        413
      );
    }

    const validationError = await validatePdf(file);

    if (validationError) {
      return errorResponse(validationError, 400);
    }

    // 6. Generate a unique document ID
    const documentId = crypto.randomUUID();

    const filePath =
      `${user.id}/${documentId}/document.pdf`;

    // 7. Upload PDF to private storage
    const { error: storageError } =
      await supabase.storage
        .from("documents")
        .upload(filePath, file, {
          contentType: "application/pdf",
          upsert: false,
        });

    if (storageError) {
      console.error(
        "Document storage upload failed:",
        storageError.message
      );

      return errorResponse(
        "Unable to upload the document.",
        500
      );
    }

    // 8. Save document metadata
    const {
      data: document,
      error: databaseError,
    } = await supabase
      .from("documents")
      .insert({
        id: documentId,
        user_id: user.id,
        file_name: file.name,
        file_path: filePath,
        file_size: file.size,
        status: "pending",
      })
      .select()
      .single();

    // 9. Compensating cleanup
    if (databaseError || !document) {
      console.error(
        "Document metadata insertion failed:",
        databaseError?.message
      );

      // Check whether the row exists before cleanup.
      const {
        data: existingDocument,
        error: lookupError,
      } = await supabase
        .from("documents")
        .select("id")
        .eq("id", documentId)
        .maybeSingle();

      if (!lookupError && !existingDocument) {
        const { error: cleanupError } =
          await supabase.storage
            .from("documents")
            .remove([filePath]);

        if (cleanupError) {
          console.error(
            "Storage cleanup failed:",
            cleanupError.message
          );
        }
      }

      return errorResponse(
        "Unable to save document information.",
        500
      );
    }

    // 10. Return successful response
    return NextResponse.json<DocumentUploadResponse>(
      {
        message: "Document uploaded successfully.",
        document,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Unexpected upload error:", error);

    return errorResponse(
      "An unexpected upload error occurred.",
      500
    );
  }
}


export async function GET() {
  try {
    const supabase = await createClient();

    const { data, error: authError } =
      await supabase.auth.getUser();

    if (authError || !data.user) {
      return errorResponse(
        "You must be signed in to view documents.",
        401
      );
    }

    const {
      data: documents,
      error: databaseError,
    } = await supabase
      .from("documents")
      .select(
        "id, user_id, file_name, file_path, file_size, status, created_at"
      )
      .eq("user_id", data.user.id)
      .order("created_at", { ascending: false });

    if (databaseError) {
      console.error(
        "Document retrieval failed:",
        databaseError.message
      );

      return errorResponse(
        "Unable to retrieve documents.",
        500
      );
    }

    return NextResponse.json(
      {
        documents: documents ?? [],
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (error) {
    console.error(
      "Unexpected document retrieval error:",
      error
    );

    return errorResponse(
      "An unexpected error occurred.",
      500
    );
  }
}

