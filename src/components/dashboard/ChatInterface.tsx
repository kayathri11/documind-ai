
"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { Send, BrainCircuit, MessageSquare } from "lucide-react";
import type { Message } from "@/types/chat";

type ChatInterfaceProps = {
    file: File | null;
    messages: Message[];
    setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
};

export default function ChatInterface({
    file,
    messages,
    setMessages,
}: ChatInterfaceProps) {
    const [input, setInput] = useState("");

    function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        const question = input.trim();

        if (!question || !file) return;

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

        setMessages((previousMessages) => [
            ...previousMessages,
            userMessage,
            assistantMessage,
        ]);

        setInput("");
    }

    return (
        <div className="flex w-full max-w-3xl flex-col rounded-2xl border border-zinc-800 bg-zinc-900/50">

            {/* Message area */}
            <div
                role="log"
                aria-label="Chat messages"
                className="flex min-h-72 max-h-96 flex-col gap-4 overflow-y-auto p-6"
            >
                {messages.length === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center text-center">
                        <MessageSquare className="mb-4 h-10 w-10 text-indigo-400" />

                        <h3 className="text-lg font-semibold">
                            Start a conversation
                        </h3>

                        <p className="mt-2 text-sm text-zinc-400">
                            Ask a question about your document.
                        </p>
                    </div>
                ) : (
                    messages.map((message) => (
                        <div
                            key={message.id}
                            className={`flex items-start gap-3 ${message.role === "user"
                                ? "justify-end"
                                : "justify-start"
                                }`}
                        >
                            {message.role === "assistant" && (
                                <BrainCircuit className="mt-2 h-6 w-6 shrink-0 text-indigo-400" />
                            )}

                            <div
                                className={`max-w-[85%] wrap-break-word whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm ${message.role === "user"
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

            {/* Message input */}
            <form
                onSubmit={handleSubmit}
                className="flex items-center gap-3 border-t border-zinc-800 p-4"
            >
                <input
                    type="text"
                    aria-label="Your question"
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    placeholder={
                        file
                            ? "Ask anything about your document..."
                            : "Select a PDF to start chatting..."
                    }
                    disabled={!file}
                    className="disabled:cursor-not-allowed disabled:opacity-50 min-w-0 flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-white outline-none transition-colors placeholder:text-zinc-500 focus:border-indigo-500"
                />

                <button
                    type="submit"
                    disabled={!input.trim() || !file}
                    aria-label="Send message"
                    className="cursor-pointer rounded-xl bg-indigo-600 p-3 text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                    <Send size={20} />
                </button>
            </form>

            <p className="pb-3 text-center text-xs text-zinc-500">
                DocuMind AI · Document intelligence
            </p>
        </div>
    );
}
