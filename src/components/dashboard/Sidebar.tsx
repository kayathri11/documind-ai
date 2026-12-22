
"use client";

import Link from "next/link";
import {
  BrainCircuit,
  Plus,
  LayoutDashboard,
  Files,
  History,
  ArrowLeft,
  Settings,
  X,
} from "lucide-react";

import UserAccount from "@/components/dashboard/UserAccount";

const navigation = [
  {
    id: "overview",
    label: "Overview",
    icon: LayoutDashboard,
  },
  {
    id: "documents",
    label: "Documents",
    icon: Files,
  },
  {
    id: "history",
    label: "Chat history",
    icon: History,
  },
  {
    id: "settings",
    label: "Settings",
    icon: Settings,
  },
];

type SidebarProps = {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onNewChat: () => void;
  isOpen: boolean;
  onClose: () => void;
};

export default function Sidebar({
  activeTab,
  setActiveTab,
  onNewChat,
  isOpen,
  onClose,
}: SidebarProps) {
  return (
    <>
      {isOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex h-dvh w-64 shrink-0 flex-col overflow-y-auto border-r border-zinc-800 bg-zinc-900 p-4 transition-transform duration-300 md:sticky md:top-0 md:visible md:translate-x-0 ${
          isOpen
            ? "visible translate-x-0"
            : "invisible -translate-x-full"
        }`}
      >
        <div className="mb-8 flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-2"
          >
            <BrainCircuit className="h-8 w-8 text-indigo-400" />

            <span className="text-lg font-bold">
              DocuMind AI
            </span>
          </Link>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className="cursor-pointer text-zinc-400 hover:text-white md:hidden"
          >
            <X size={22} />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onNewChat();
            onClose();
          }}
          className="mb-8 flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-3 font-medium transition-colors hover:bg-indigo-500"
        >
          <Plus size={18} />
          New chat
        </button>

        <p className="mb-3 px-3 text-xs font-semibold uppercase tracking-wider text-zinc-500">
          Workspace
        </p>

        <nav className="space-y-2">
          {navigation.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                onClose();
              }}
              className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-3 text-sm transition-colors ${
                activeTab === item.id
                  ? "bg-zinc-800 text-indigo-400"
                  : "text-zinc-400 hover:bg-zinc-800 hover:text-white"
              }`}
            >
              <item.icon size={18} />
              {item.label}
            </button>
          ))}
        </nav>

        <div className="mt-8 border-t border-zinc-800 pt-6">
          <p className="mb-4 px-3 text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Recent chats
          </p>

          <p className="px-3 text-sm text-zinc-500">
            No conversations yet
          </p>
        </div>

        <div className="mt-auto border-t border-zinc-800 pt-4">
          <UserAccount />

          <Link
            href="/"
            className="mt-2 flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
          >
            <ArrowLeft size={18} />
            Back to home
          </Link>
        </div>
      </aside>
    </>
  );
}
