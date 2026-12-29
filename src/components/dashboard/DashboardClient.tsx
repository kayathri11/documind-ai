
"use client";

import { useRef, useState } from "react";

import Sidebar from "@/components/dashboard/Sidebar";
import FileUpload from "@/components/dashboard/FileUpload";
import ChatInterface from "@/components/dashboard/ChatInterface";
import DocumentsPanel from "@/components/dashboard/DocumentsPanel";
import HistoryPanel from "@/components/dashboard/HistoryPanel";
import SettingsPanel from "@/components/dashboard/SettingsPanel";

import {
  uploadDocument,
  deleteDocument,
} from "@/lib/documents/api";

import type { Message } from "@/types/chat";
import type { Document } from "@/types/document";

import { BrainCircuit, Menu } from "lucide-react";

const tabTitles: Record<string, string> = {
  overview: "Workspace",
  documents: "Documents",
  history: "Chat history",
  settings: "Settings",
};

export default function DashboardClient() {
  const [file, setFile] = useState<File | null>(null);

  const [uploadedDocument, setUploadedDocument] =
    useState<Document | null>(null);

  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");

  const uploadLock = useRef(false);

  const [messages, setMessages] = useState<Message[]>([]);
  const [activeTab, setActiveTab] = useState("overview");
  const [chatVersion, setChatVersion] = useState(0);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  function handleNewChat() {
    if (uploadLock.current) return;

    setFile(null);
    setUploadedDocument(null);
    setUploadError("");
    setMessages([]);
    setActiveTab("overview");

    setChatVersion((previous) => previous + 1);
  }

  function handleFileChange(newFile: File | null) {
    if (uploadLock.current) return;

    setFile(newFile);
    setUploadedDocument(null);
    setUploadError("");
    setMessages([]);

    setChatVersion((previous) => previous + 1);
  }

  function handleOpenDocument(document: Document) {
    if (uploadLock.current || document.storage_state !== "ready") return;

    setFile(null);
    setUploadedDocument(document);
    setUploadError("");
    setMessages([]);
    setActiveTab("overview");
    setIsSidebarOpen(false);

    setChatVersion((previous) => previous + 1);
  }

  async function handleUpload() {
    if (!file || uploadLock.current || uploadedDocument) {
      return;
    }

    uploadLock.current = true;

    setUploadError("");
    setIsUploading(true);

    try {
      const document = await uploadDocument(file);

      setUploadedDocument(document);
    } catch (error) {
      setUploadError(
        error instanceof Error
          ? error.message
          : "Unable to upload the document."
      );
    } finally {
      uploadLock.current = false;
      setIsUploading(false);
    }
  }


  async function handleDeleteDocument(
    document: Document
  ) {
    if (uploadLock.current) {
      throw new Error(
        "Another document operation is in progress."
      );
    }

    uploadLock.current = true;

    try {
      await deleteDocument(document.id);

      if (uploadedDocument?.id === document.id) {
        setFile(null);
        setUploadedDocument(null);
        setUploadError("");
        setMessages([]);

        setChatVersion((previous) => previous + 1);
      }
    } finally {
      uploadLock.current = false;
    }
  }


  return (
    <main className="flex min-h-dvh bg-zinc-950 text-white">
      <Sidebar
        activeTab={activeTab}
        setActiveTab={(tab) => {
          if (uploadLock.current) return;

          setActiveTab(tab);
        }}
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
            className={`w-full flex-col items-center text-center ${activeTab === "overview" ? "flex" : "hidden"
              }`}
          >
            <BrainCircuit className="mb-6 h-12 w-12 text-indigo-400 md:h-16 md:w-16" />

            <h2 className="text-2xl font-bold md:text-3xl">
              Welcome to DocuMind AI
            </h2>

            <p className="mt-4 text-sm text-zinc-400 md:text-base">
              Upload or open a document to start your conversation.
            </p>

            <div className="mt-6 flex w-full justify-center md:mt-8">
              <FileUpload
                key={chatVersion}
                file={file}
                setFile={handleFileChange}
                uploadedDocument={uploadedDocument}
                isUploading={isUploading}
                onUpload={handleUpload}
                uploadError={uploadError}
              />
            </div>

            <div className="mt-6 flex w-full justify-center md:mt-8">
              <ChatInterface
                key={chatVersion}
                document={uploadedDocument}
                messages={messages}
                setMessages={setMessages}
              />
            </div>
          </div>

          {activeTab === "documents" && (
            <DocumentsPanel
              onOpenDocument={handleOpenDocument}
              onDeleteDocument={handleDeleteDocument}
              isUploading={isUploading}
            />
          )}
          {activeTab === "history" && <HistoryPanel />}

          {activeTab === "settings" && <SettingsPanel />}
        </div>
      </section>
    </main>
  );
}
