
import { Settings } from "lucide-react";

export default function SettingsPanel() {
  return (
    <div className="w-full max-w-3xl">
      <h2 className="text-2xl font-bold">Settings</h2>

      <p className="mt-2 text-sm text-zinc-400">
        Manage your workspace preferences.
      </p>

      <div className="mt-6 flex flex-col items-center rounded-xl border border-zinc-800 bg-zinc-900/50 p-12 text-center">
        <Settings className="mb-4 h-12 w-12 text-indigo-400" />

        <h3 className="font-semibold">
          Workspace settings
        </h3>

        <p className="mt-2 text-sm text-zinc-400">
          Account and profile settings will be available
          after authentication is implemented.
        </p>
      </div>
    </div>
  );
}
