
"use client";

import { useState, useRef } from "react";
import type { ChangeEvent } from "react";
import {
  CloudUpload,
  FileText,
  X,
  AlertCircle,
  CheckCircle,
  Loader2,
} from "lucide-react";

import { MAX_FILE_SIZE } from "@/lib/documents/validation";
import type { Document } from "@/types/document";

type FileUploadProps = {
  file: File | null;
  setFile: (file: File | null) => void;
  uploadedDocument: Document | null;
  isUploading: boolean;
  onUpload: () => Promise<void>;
  uploadError: string;
};

export default function FileUpload({
  file,
  setFile,
  uploadedDocument,
  isUploading,
  onUpload,
  uploadError,
}: FileUploadProps) {
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleFileChange(
    event: ChangeEvent<HTMLInputElement>
  ) {
    if (isUploading) return;

    const selectedFile = event.target.files?.[0];

    if (!selectedFile) return;

    setError("");

    if (
      selectedFile.type !== "application/pdf" ||
      !selectedFile.name.toLowerCase().endsWith(".pdf")
    ) {
      setError("Please select a valid PDF file.");
      event.target.value = "";
      return;
    }

    if (selectedFile.size === 0) {
      setError("The selected file is empty.");
      event.target.value = "";
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE) {
      setError("File size must not exceed 10 MB.");
      event.target.value = "";
      return;
    }

    setFile(selectedFile);
  }

  function removeFile() {
    if (isUploading) return;

    setFile(null);
    setError("");

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  const displayError = error || uploadError;

  return (
    <div className="w-full max-w-xl">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        onChange={handleFileChange}
        disabled={isUploading}
        className="hidden"
      />

      {!file && !uploadedDocument ? (
        <div className="rounded-2xl border-2 border-dashed border-zinc-700 p-4 text-center transition-colors hover:border-indigo-500/50 sm:p-6 md:p-8">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-500/10">
            <CloudUpload className="h-8 w-8 text-indigo-400" />
          </div>

          <h3 className="text-lg font-semibold">
            Upload a PDF document
          </h3>

          <p className="mt-2 text-sm text-zinc-400">
            Select a PDF to start your AI conversation.
          </p>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="mt-6 cursor-pointer rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
          >
            Choose PDF
          </button>

          <p className="mt-4 text-xs text-zinc-500">
            PDF only · Maximum 10 MB
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
          <div className="flex items-center gap-4">
            <FileText className="h-10 w-10 shrink-0 text-indigo-400" />

            <div className="min-w-0 flex-1 text-left">
              <p className="truncate font-medium">
                {uploadedDocument?.file_name ?? file?.name}
              </p>

              <p className="mt-1 text-sm text-zinc-400">
                {(
                  (uploadedDocument?.file_size ?? file?.size ?? 0) /
                  (1024 * 1024)
                ).toFixed(2)} MB
              </p>
            </div>

            <button
              type="button"
              onClick={removeFile}
              disabled={isUploading}
              aria-label="Clear selected document"
              className="cursor-pointer rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <X size={20} />
            </button>
          </div>

          {uploadedDocument ? (
            <div
              role="status"
              className="mt-4 text-left"
            >
              <div className="flex items-center gap-2 text-sm text-green-400">
                <CheckCircle size={16} />
                {file
                  ? "Document uploaded successfully"
                  : "Saved document opened"}
              </div>

              <p className="mt-2 text-xs text-zinc-500">
                Saved securely · Processing pending
              </p>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void onUpload()}
              disabled={isUploading}
              aria-busy={isUploading}
              className="mt-4 flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isUploading ? (
                <Loader2
                  size={18}
                  className="animate-spin"
                />
              ) : (
                <CloudUpload size={18} />
              )}

              {isUploading
                ? "Uploading document..."
                : uploadError
                  ? "Retry upload"
                  : "Upload document"}
            </button>
          )}

          {isUploading && (
            <p
              role="status"
              className="mt-3 text-xs text-zinc-400"
            >
              Saving your PDF to secure storage.
            </p>
          )}
        </div>
      )}

      {displayError && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-left text-sm text-red-400"
        >
          <AlertCircle size={18} className="shrink-0" />
          {displayError}
        </div>
      )}
    </div>
  );
}
