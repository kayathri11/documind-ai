
export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-950 text-white">
      <h1 className="text-5xl font-bold text-blue-400">
        DocuMind AI
      </h1>

      <p className="mt-4 text-lg text-slate-400">
        Chat with your documents using AI.
      </p>

      <button className="mt-8 rounded-lg bg-purple-600 px-6 py-3 font-medium hover:bg-purple-700">
        Get Started
      </button>
    </main>
  );
}
