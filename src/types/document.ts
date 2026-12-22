
export type DocumentStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed";

export type Document = {
  id: string;
  user_id: string;
  file_name: string;
  file_path: string;
  file_size: number;
  status: DocumentStatus;
  created_at: string;
};

export type DocumentUploadResponse = {
  message: string;
  document: Document;
};

export type ApiError = {
  error: string;
};

export type DocumentsResponse = {
  documents: Document[];
};
