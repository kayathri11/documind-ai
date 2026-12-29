
"use client";

import { useRef, useState } from "react";

import {
  Files,
  FileText,
  RefreshCw,
  Loader2,
  AlertCircle,
  Clock,
  CheckCircle,
  XCircle,
  ArrowRight,
  Trash2,
} from "lucide-react";

import { useDocuments } from "@/hooks/useDocuments";

import {
  formatFileSize,
  formatUploadDate,
} from "@/lib/documents/format";

import type {
  Document,
  DocumentStatus,
} from "@/types/document";

type DocumentsPanelProps = {
  onOpenDocument: (document: Document) => void;
  onDeleteDocument: (document: Document) => Promise<void>;
  isUploading: boolean;
};

const statusConfig = {
  pending: {
    label: "Pending processing",
    icon: Clock,
    className: "text-yellow-400",
  },
  processing: {
    label: "Processing",
    icon: Loader2,
    className: "text-indigo-400",
  },
  completed: {
    label: "Ready",
    icon: CheckCircle,
    className: "text-green-400",
  },
  failed: {
    label: "Processing failed",
    icon: XCircle,
    className: "text-red-400",
  },
} satisfies Record<
  DocumentStatus,
  {
    label: string;
    icon: typeof Clock;
    className: string;
  }
>;

export default function DocumentsPanel({
  onOpenDocument,
  onDeleteDocument,
  isUploading,
}: DocumentsPanelProps) {
  const {
    documents,
    isLoading,
    error,
    refreshDocuments,
  } = useDocuments();

  const [deletingId, setDeletingId] =
    useState<string | null>(null);

  const [deleteError, setDeleteError] =
    useState("");

  const deleteLock = useRef(false);

  async function handleDelete(document: Document) {
    if (deleteLock.current || isUploading) return;

    const confirmed = document.storage_state === "deleting" || window.confirm(
      document.storage_state === "uploading"
        ? `Discard the unfinished upload for "${document.file_name}"?`
        : `Permanently delete "${document.file_name}" and its associated conversations?\n\nThis action cannot be undone.`
    );

    if (!confirmed) return;

    deleteLock.current = true;

    setDeletingId(document.id);
    setDeleteError("");

    try {
      await onDeleteDocument(document);
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : "Unable to delete the document."
      );
    } finally {
      await refreshDocuments();
      deleteLock.current = false;
      setDeletingId(null);
    }
  }

  const isBusy =
    isUploading || deletingId !== null;

  return (
    <div className="w-full max-w-3xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">
            Your documents
          </h2>

          <p className="mt-2 text-sm text-zinc-400">
            Manage your uploaded PDFs.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setDeleteError("");
            void refreshDocuments();
          }}
          disabled={isLoading || isBusy}
          className="flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-700 px-4 py-2 text-sm transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RefreshCw
            size={16}
            className={isLoading ? "animate-spin" : ""}
          />
          Refresh
        </button>
      </div>

      {deleteError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400"
        >
          <AlertCircle size={20} className="shrink-0" />
          {deleteError}
        </div>
      )}

      {isLoading ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-800 p-12">
          <Loader2
            size={32}
            className="animate-spin text-indigo-400"
          />

          <p className="mt-4 text-sm text-zinc-400">
            Loading your documents...
          </p>
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-6 text-center">
          <AlertCircle
            size={32}
            className="mx-auto text-red-400"
          />

          <p className="mt-3 text-sm text-red-400">
            {error}
          </p>

          <button
            type="button"
            onClick={() => void refreshDocuments()}
            disabled={isBusy}
            className="mt-4 cursor-pointer rounded-lg bg-zinc-800 px-4 py-2 text-sm hover:bg-zinc-700 disabled:opacity-50"
          >
            Try again
          </button>
        </div>
      ) : (
        <>
          <div className="mb-4 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
            <p className="text-sm text-zinc-400">
              {documents.length}{" "}
              {documents.length === 1
                ? "document"
                : "documents"}{" "}
                listed
            </p>
          </div>

          {documents.length === 0 ? (
            <div className="flex flex-col items-center rounded-xl border border-dashed border-zinc-700 p-12 text-center">
              <Files
                size={40}
                className="text-zinc-600"
              />

              <h3 className="mt-4 font-medium">
                No documents uploaded
              </h3>

              <p className="mt-2 text-sm text-zinc-400">
                Upload a PDF from your workspace to get
                started.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {documents.map((document) => {
                const awaitingDeletion = document.storage_state === "deleting";
                const unfinished = document.storage_state === "uploading";
                const status = awaitingDeletion
                  ? { label: "Deletion pending", icon: Clock, className: "text-yellow-400" }
                  : unfinished
                    ? { label: "Unfinished upload", icon: Clock, className: "text-yellow-400" }
                    : statusConfig[document.status];

                const StatusIcon = status.icon;

                const isDeleting =
                  deletingId === document.id;

                return (
                  <div
                    key={document.id}
                    className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 sm:p-5"
                  >
                    <div className="flex items-center gap-4">
                      <div className="shrink-0 rounded-lg bg-indigo-500/10 p-3">
                        <FileText
                          size={24}
                          className="text-indigo-400"
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <h3
                          title={document.file_name}
                          className="truncate font-medium"
                        >
                          {document.file_name}
                        </h3>

                        <p className="mt-1 text-xs text-zinc-400">
                          {formatFileSize(
                            document.file_size
                          )}{" "}
                          ·{" "}
                          {formatUploadDate(
                            document.created_at
                          )}
                        </p>
                      </div>
                    </div>

                    <div
                      className={`mt-4 flex items-center gap-2 text-xs ${status.className}`}
                    >
                      <StatusIcon
                        size={15}
                        className={
                          document.status === "processing"
                            ? "animate-spin"
                            : ""
                        }
                      />

                      {status.label}
                    </div>

                    {unfinished && (
                      <p className="mt-2 text-xs text-zinc-400">
                        Reselect the same PDF in Workspace to resume. You can discard it after 15 minutes without an upload attempt.
                      </p>
                    )}

                    <div className="mt-4 flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenDocument(document)
                        }
                        disabled={isBusy || awaitingDeletion || unfinished}
                        className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-indigo-600/10 px-4 py-2.5 text-sm font-medium text-indigo-400 transition-colors hover:bg-indigo-600/20 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Open document
                        <ArrowRight size={16} />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          void handleDelete(document)
                        }
                        disabled={isBusy}
                        aria-label={`${unfinished ? "Discard upload" : "Delete"} ${document.file_name}`}
                        className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-red-500/20 px-4 py-2.5 text-sm font-medium text-red-400 transition-colors hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isDeleting ? (
                          <>
                            <Loader2
                              size={16}
                              className="animate-spin"
                            />
                            Deleting...
                          </>
                        ) : (
                          <>
                            <Trash2 size={16} />
                            {awaitingDeletion ? "Retry deletion" : unfinished ? "Discard upload" : "Delete"}
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
