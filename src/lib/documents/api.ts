
import type {
  ApiError,
  Document,
  DocumentUploadResponse,
  DocumentsResponse,
} from "@/types/document";

async function getErrorMessage(
  response: Response,
  fallback: string
): Promise<string> {
  const data: ApiError | null =
    await response.json().catch(() => null);

  return (
    data?.error ||
    `${fallback} (${response.status}).`
  );
}

export async function uploadDocument(
  file: File
): Promise<Document> {
  const formData = new FormData();

  formData.append("file", file);

  const response = await fetch("/api/documents", {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        "Document upload failed"
      )
    );
  }

  const data: DocumentUploadResponse =
    await response.json();

  return data.document;
}

export async function getDocuments(
  signal?: AbortSignal
): Promise<Document[]> {
  const response = await fetch("/api/documents", {
    method: "GET",
    cache: "no-store",
    signal,
  });

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        "Unable to retrieve documents"
      )
    );
  }

  const data: DocumentsResponse =
    await response.json();

  return data.documents;
}



export async function deleteDocument(
  documentId: string
): Promise<void> {
  const response = await fetch(
    `/api/documents/${encodeURIComponent(documentId)}`,
    {
      method: "DELETE",
    }
  );

  if (!response.ok) {
    throw new Error(
      await getErrorMessage(
        response,
        "Unable to delete the document"
      )
    );
  }
}
