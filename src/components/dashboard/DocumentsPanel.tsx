
import { Files, FileText } from "lucide-react";

type DocumentsPanelProps = {
  file: File | null;
};

export default function DocumentsPanel({
  file,
}: DocumentsPanelProps) {
  return (
    <div className="w-full max-w-3xl">
      <h2 className="text-2xl font-bold">Your documents</h2>

      <p className="mt-2 text-sm text-zinc-400">
        View documents in your current workspace.
      </p>

      {file ? (
        <div className="mt-6 flex items-center gap-4 rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <FileText className="h-10 w-10 shrink-0 text-indigo-400" />

          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">
              {file.name}
            </p>

            <p className="mt-1 text-sm text-zinc-400">
              {(file.size / (1024 * 1024)).toFixed(2)} MB
            </p>
          </div>

          <span className="rounded-full bg-indigo-500/10 px-3 py-1 text-xs text-indigo-400">
            Selected
          </span>
        </div>
      ) : (
        <div className="mt-6 flex flex-col items-center rounded-xl border border-dashed border-zinc-700 p-12 text-center">
          <Files className="mb-4 h-12 w-12 text-zinc-500" />

          <h3 className="font-semibold">
            No documents selected
          </h3>

          <p className="mt-2 text-sm text-zinc-400">
            Select a PDF from the Overview tab.
          </p>
        </div>
      )}
    </div>
  );
}
