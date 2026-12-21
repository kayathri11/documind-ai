
"use client";

import { useState } from "react";
import Sidebar from "@/components/dashboard/Sidebar";
import FileUpload from "@/components/dashboard/FileUpload";
import ChatInterface from "@/components/dashboard/ChatInterface";
import DocumentsPanel from "@/components/dashboard/DocumentsPanel";
import HistoryPanel from "@/components/dashboard/HistoryPanel";
import SettingsPanel from "@/components/dashboard/SettingsPanel";
import type { Message } from "@/types/chat";
import { BrainCircuit, Menu } from "lucide-react";

const tabTitles: Record<string, string> = {
  overview: "Workspace",
  documents: "Documents",
  history: "Chat history",
  settings: "Settings",
};

export default function Dashboard() {
  const [file, setFile] = useState<File | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [activeTab, setActiveTab] = useState("overview");
  const [chatVersion, setChatVersion] = useState(0);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  function handleNewChat() {
    setFile(null);
    setMessages([]);
    setActiveTab("overview");
    setChatVersion((previous) => previous + 1);
  }

  function handleFileChange(newFile: File | null) {
    setFile(newFile);
    setMessages([]);
    setChatVersion((previous) => previous + 1);
  }

  return (
    <main className="flex min-h-dvh bg-zinc-950 text-white">
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onNewChat={handleNewChat}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-4 border-b border-zinc-800 px-4 py-4 md:px-8 md:py-5">
          <button
            type="button"
            onClick={() => setIsSidebarOpen(true)}
            aria-label="Open sidebar"
            aria-expanded={isSidebarOpen}
            className="cursor-pointer rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white md:hidden"
          >
            <Menu size={24} />
          </button>

          <h1 className="text-lg font-semibold md:text-xl">
            {tabTitles[activeTab] ?? "Workspace"}
          </h1>
        </header>

        <div className="flex flex-1 flex-col items-center justify-center p-4 sm:p-6 md:p-8">
          <div
            className={`w-full flex-col items-center text-center ${
              activeTab === "overview" ? "flex" : "hidden"
            }`}
          >
            <BrainCircuit className="mb-6 h-12 w-12 text-indigo-400 md:h-16 md:w-16" />

            <h2 className="text-2xl font-bold md:text-3xl">
              Welcome to DocuMind AI
            </h2>

            <p className="mt-4 text-sm text-zinc-400 md:text-base">
              Upload a document to start your conversation.
            </p>

            <div className="mt-6 flex w-full justify-center md:mt-8">
              <FileUpload
                key={chatVersion}
                file={file}
                setFile={handleFileChange}
              />
            </div>

            <div className="mt-6 flex w-full justify-center md:mt-8">
              <ChatInterface
                key={chatVersion}
                file={file}
                messages={messages}
                setMessages={setMessages}
              />
            </div>
          </div>

          {activeTab === "documents" && (
            <DocumentsPanel file={file} />
          )}

          {activeTab === "history" && <HistoryPanel />}

          {activeTab === "settings" && <SettingsPanel />}
        </div>
      </section>
    </main>
  );
}
