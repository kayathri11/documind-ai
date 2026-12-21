
import {
  FileUp,
  MessageSquare,
  BookOpen,
  Search,
  Zap,
  ShieldCheck,
  History
} from "lucide-react";

import FeatureCard from "./FeatureCard";

const features = [
  {
    id: "upload",
    icon: FileUp,
    title: "Smart Document Upload",
    description:
      "Upload PDF documents and transform them into searchable knowledge.",
  },
  {
    id: "chat",
    icon: MessageSquare,
    title: "AI-Powered Conversations",
    description:
      "Ask questions in natural language and receive context-aware answers.",
  },
  {
    id: "citations",
    icon: BookOpen,
    title: "Source Citations",
    description:
      "Trace AI-generated answers back to their original document sources.",
  },
  {
    id: "search",
    icon: Search,
    title: "Semantic Search",
    description:
      "Find relevant information based on meaning rather than exact keywords.",
  },
  {
    id: "streaming",
    icon: Zap,
    title: "Real-Time Responses",
    description:
      "Experience AI responses as they are generated through streaming.",
  },
  {
    id: "security",
    icon: ShieldCheck,
    title: "Secure Workspace",
    description:
      "Manage your documents within a private, authenticated workspace.",
  },
  {
    id: "History",
    icon: History,
    title: "Chat History",
    description:
      "Access and revisit your previous document conversations.",
  },
];

export default function Features() {
  return (
    <section
      id="features"
      className="mx-auto max-w-7xl px-6 py-24"
    >
      <div className="mb-14 text-center">
        <h2 className="text-3xl font-bold sm:text-4xl">
          Everything you need to understand your documents
        </h2>

        <p className="mx-auto mt-4 max-w-2xl text-zinc-400">
          Powerful AI capabilities designed to make working
          with documents simpler and smarter.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {features.map((feature) => (
          <FeatureCard
            key={feature.id}
            icon={feature.icon}
            title={feature.title}
            description={feature.description}
          />
        ))}
      </div>
    </section>
  );
}
