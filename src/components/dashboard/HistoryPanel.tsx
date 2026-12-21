
import { History } from "lucide-react";

export default function HistoryPanel() {
  return (
    <div className="w-full max-w-3xl">
      <h2 className="text-2xl font-bold">Chat history</h2>

      <p className="mt-2 text-sm text-zinc-400">
        Access your previous conversations.
      </p>

      <div className="mt-6 flex flex-col items-center rounded-xl border border-dashed border-zinc-700 p-12 text-center">
        <History className="mb-4 h-12 w-12 text-zinc-500" />

        <h3 className="font-semibold">
          No saved conversations
        </h3>

        <p className="mt-2 text-sm text-zinc-400">
          Conversation history will be available after
          database integration.
        </p>
      </div>
    </div>
  );
}
