
import Link from "next/link";
import { AlertCircle } from "lucide-react";

export default function AuthErrorPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-zinc-950 px-4 text-white">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-8 text-center">
        <AlertCircle className="mx-auto mb-4 h-12 w-12 text-red-400" />

        <h1 className="text-2xl font-bold">
          Authentication failed
        </h1>

        <p className="mt-3 text-sm text-zinc-400">
          Your confirmation link may be invalid,
          expired or already used.
          Try signing in or request a new confirmation.
        </p>

        <Link
          href="/login"
          className="mt-6 inline-block rounded-lg bg-indigo-600 px-6 py-3 text-sm font-medium transition-colors hover:bg-indigo-500"
        >
          Back to sign in
        </Link>
      </div>
    </main>
  );
}
