
import Link from "next/link";
import { BrainCircuit, ArrowRight } from "lucide-react";

export default function Navbar() {
  return (
    <header className="border-b border-zinc-800">
      <nav className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">

        {/* Logo */}
        <Link href="/" className="flex items-center gap-2">
          <BrainCircuit className="h-8 w-8 text-indigo-400" />
          <span className="text-xl font-bold text-white">
            DocuMind AI
          </span>
        </Link>

        {/* Navigation links */}
        <div className="hidden items-center gap-8 md:flex">
          <Link
            href="#features"
            className="text-sm text-zinc-400 transition-colors hover:text-white"
          >
            Features
          </Link>

          <Link
            href="/login"
            className="text-sm text-zinc-400 transition-colors hover:text-white"
          >
            Sign in
          </Link>
        </div>

        {/* Call to action */}
        <Link
          href="/dashboard"
          className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-500"
        >
          Get started
          <ArrowRight size={16} />
        </Link>

      </nav>
    </header>
  );
}
