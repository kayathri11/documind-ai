
import Link from "next/link";
import { Sparkles, ArrowRight } from "lucide-react";

export default function Hero() {
  return (
    <section className="relative overflow-hidden px-6 py-24 text-center sm:py-32">

      {/* Background glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-0 h-80 w-80 -translate-x-1/2 rounded-full bg-indigo-600/30 blur-[120px]"
      />

      <div className="relative mx-auto max-w-4xl">

        {/* Badge */}
        <div className="mb-8 inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-4 py-2 text-sm text-indigo-300">
          <Sparkles size={16} />
          AI-powered document intelligence
        </div>

        {/* Heading */}
        <h1 className="text-4xl font-bold tracking-tight sm:text-6xl lg:text-7xl">
          Your documents.
          <span className="mt-2 block bg-linear-to-r from-purple-400 to-pink-400 bg-clip-text text-transparent">
            A whole new conversation.
          </span>
        </h1>

        {/* Description */}
        <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-zinc-400">
          Upload PDFs, ask questions, discover insights, and get
          intelligent answers backed by your own documents.
        </p>

        {/* Action buttons */}
        <div className="mt-10 flex flex-wrap justify-center gap-4">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-6 py-3 font-medium text-white transition-colors hover:bg-indigo-500"
          >
            Get started
            <ArrowRight size={18} />
          </Link>

          <Link
            href="#features"
            className="rounded-lg border border-zinc-700 px-6 py-3 font-medium text-zinc-300 transition-colors hover:bg-zinc-800"
          >
            Explore features
          </Link>
        </div>

      </div>
    </section>
  );
}
