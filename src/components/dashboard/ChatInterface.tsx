
"use client";

import { useState } from "react";
import type { FormEvent, Dispatch, SetStateAction } from "react";
import { Send, BrainCircuit, MessageSquare } from "lucide-react";

import type { Message } from "@/types/chat";
import type { Document } from "@/types/document";

type ChatInterfaceProps = {
  document: Document | null;
  messages: Message[];
  setMessages: Dispatch<SetStateAction<Message[]>>;
};

export default function ChatInterface({
  document,
  messages,
  setMessages,
}: ChatInterfaceProps) {
  const [input, setInput] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const question = input.trim();

    if (!question || !document) return;

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content: question,
    };

    const assistantMessage: Message = {
      id: crypto.randomUUID(),
      role: "assistant",
      content:
        "Your message has been received. AI integration is coming soon!",
    };

    setMessages((previous) => [
      ...previous,
      userMessage,
      assistantMessage,
    ]);

    setInput("");
  }

  return (
    <div className="w-full max-w-3xl rounded-2xl border border-zinc-800 bg-zinc-900/50 text-left">
      <div className="flex items-center gap-3 border-b border-zinc-800 p-4">
        <BrainCircuit
          size={24}
          className="shrink-0 text-indigo-400"
        />

        <div className="min-w-0">
          <h3 className="font-semibold">Document chat</h3>

          <p className="truncate text-xs text-zinc-400">
            {document
              ? document.file_name
              : "Upload or open a document to begin"}
          </p>
        </div>
      </div>

      <div
        role="log"
        aria-live="polite"
        className="min-h-72 max-h-96 space-y-4 overflow-y-auto p-4"
      >
        {messages.length === 0 ? (
          <div className="flex min-h-64 flex-col items-center justify-center text-center">
            <MessageSquare
              size={40}
              className="text-zinc-600"
            />

            <h4 className="mt-4 font-medium">
              Start a conversation
            </h4>

            <p className="mt-2 text-sm text-zinc-400">
              {document
                ? "Ask a question about your document."
                : "Upload or select a saved PDF first."}
            </p>
          </div>
        ) : (
          messages.map((message) => (
            <div
              key={message.id}
              className={`flex ${
                message.role === "user"
                  ? "justify-end"
                  : "justify-start"
              }`}
            >
              <div
                className={`max-w-[85%] whitespace-pre-wrap break-words rounded-xl px-4 py-3 text-sm ${
                  message.role === "user"
                    ? "bg-indigo-600 text-white"
                    : "bg-zinc-800 text-zinc-200"
                }`}
              >
                {message.content}
              </div>
            </div>
          ))
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex gap-2 border-t border-zinc-800 p-4"
      >
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          disabled={!document}
          aria-label="Your question"
          placeholder="Ask about your document..."
          className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm outline-none focus:border-indigo-500 disabled:opacity-50"
        />

        <button
          type="submit"
          disabled={!document || !input.trim()}
          aria-label="Send message"
          className="cursor-pointer rounded-lg bg-indigo-600 px-4 text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send size={18} />
        </button>
      </form>

      <p className="pb-3 text-center text-xs text-zinc-500">
        DocuMind AI · Document intelligence
      </p>
    </div>
  );
}
