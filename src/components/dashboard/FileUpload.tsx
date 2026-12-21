
"use client";

import { useState, useRef } from "react";
import type { ChangeEvent } from "react";
import {
  CloudUpload,
  FileText,
  X,
  AlertCircle,
  CheckCircle,
} from "lucide-react";

const MAX_FILE_SIZE = 10 * 1024 * 1024;

type FileUploadProps = {
  file: File | null;
  setFile: (file: File | null) => void;
};

export default function FileUpload({
  file,
  setFile,
}: FileUploadProps) {
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleFileChange(
    event: ChangeEvent<HTMLInputElement>
  ) {
    const selectedFile = event.target.files?.[0];

    if (!selectedFile) return;

    setError("");

    // Validate file type
    if (selectedFile.type !== "application/pdf") {
      setError("Please select a valid PDF file.");
      event.target.value = "";
      return;
    }

    // Validate file size
    if (selectedFile.size > MAX_FILE_SIZE) {
      setError("File size must not exceed 10 MB.");
      event.target.value = "";
      return;
    }

    setFile(selectedFile);
  }

  function removeFile() {
    setFile(null);
    setError("");

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  return (
    <div className="w-full max-w-xl">

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        onChange={handleFileChange}
        className="hidden"
      />

      {!file ? (
        <div className="rounded-2xl border-2 border-dashed border-zinc-700 p-8 text-center transition-colors hover:border-indigo-500/50">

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
            className="mt-6 cursor-pointer rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500"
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
                {file.name}
              </p>

              <p className="mt-1 text-sm text-zinc-400">
                {(file.size / (1024 * 1024)).toFixed(2)} MB
              </p>
            </div>

            <button
              type="button"
              onClick={removeFile}
              aria-label="Remove selected file"
              className="cursor-pointer rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-red-400"
            >
              <X size={20} />
            </button>
          </div>

          <div className="mt-4 flex items-center gap-2 text-sm text-green-400">
            <CheckCircle size={16} />
            PDF selected successfully
          </div>

        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-400"
        >
          <AlertCircle size={18} />
          {error}
        </div>
      )}

    </div>
  );
}
