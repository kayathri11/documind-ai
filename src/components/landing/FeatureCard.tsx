
import type { LucideIcon } from "lucide-react";

type FeatureCardProps = {
  icon: LucideIcon;
  title: string;
  description: string;
};

export default function FeatureCard({
  icon: Icon,
  title,
  description,
}: FeatureCardProps) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 transition-colors hover:border-indigo-500/50">
      <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-500/10">
        <Icon className="h-6 w-6 text-indigo-400" />
      </div>

      <h3 className="mb-3 text-xl font-semibold text-white">
        {title}
      </h3>

      <p className="leading-relaxed text-zinc-400">
        {description}
      </p>
    </div>
  );
}
