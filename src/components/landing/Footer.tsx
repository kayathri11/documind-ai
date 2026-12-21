
import Link from "next/link";
import { BrainCircuit, GitFork } from "lucide-react";

export default function Footer() {
  return (
    <footer className="border-t border-zinc-800">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-6 px-6 py-8 sm:flex-row">

        <Link href="/" className="flex items-center gap-2">
          <BrainCircuit className="h-6 w-6 text-indigo-400" />
          <span className="font-semibold text-white">
            DocuMind AI
          </span>
        </Link>

        <p className="text-sm text-zinc-500">
          © {new Date().getFullYear()} DocuMind AI.
          Built for curious minds.
        </p>

        <a
          href="https://github.com/kayathri11/documind-ai"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="View DocuMind AI on GitHub"
          className="text-zinc-400 transition-colors hover:text-white"
        >
          <GitFork size={22} />
        </a>

      </div>
    </footer>
  );
}
