
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Loader2, UserRound } from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

type Profile = {
  id: string;
  full_name: string | null;
};

export default function UserAccount() {
  const router = useRouter();

  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const supabase = createClient();
    let isMounted = true;

    async function loadAccount() {
      try {
        const { data, error: authError } =
          await supabase.auth.getUser();

        if (!isMounted) return;

        if (authError || !data.user) {
          setUser(null);
          return;
        }

        setUser(data.user);

        const {
          data: profileData,
          error: profileError,
        } = await supabase
          .from("profiles")
          .select("id, full_name")
          .eq("id", data.user.id)
          .maybeSingle();

        if (!isMounted) return;

        if (profileError) {
          setError("Unable to load profile information.");
          return;
        }

        setProfile(profileData);
      } catch {
        if (isMounted) {
          setError("Unable to load account information.");
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    void loadAccount();

    return () => {
      isMounted = false;
    };
  }, []);

  async function handleSignOut() {
    if (isSigningOut) return;

    setError("");
    setIsSigningOut(true);

    try {
      const supabase = createClient();

      const { error } = await supabase.auth.signOut({
        scope: "local",
      });

      if (error) {
        setError(error.message);
        return;
      }

      setUser(null);
      setProfile(null);

      router.replace("/login");
      router.refresh();
    } catch {
      setError("Unable to sign out. Please try again.");
    } finally {
      setIsSigningOut(false);
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 px-3 py-4 text-sm text-zinc-400">
        <Loader2 size={16} className="animate-spin" />
        Loading account...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="px-3 py-3">
        <p className="text-sm text-zinc-500">
          Not signed in
        </p>

        {error && (
          <p role="alert" className="mt-2 text-xs text-red-400">
            {error}
          </p>
        )}
      </div>
    );
  }

  const metadataName =
    typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name.trim()
      : "";

  const displayName =
    profile?.full_name?.trim() ||
    metadataName ||
    user.email?.split("@")[0] ||
    "User";

  const initial = displayName.charAt(0).toUpperCase();

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 px-3 py-2">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 font-semibold text-indigo-300">
          {initial || <UserRound size={18} />}
        </div>

        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-white">
            {displayName}
          </p>

          <p className="truncate text-xs text-zinc-400">
            {user.email}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={handleSignOut}
        disabled={isSigningOut}
        className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-3 text-sm text-red-400 transition-colors hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isSigningOut ? (
          <Loader2 size={18} className="animate-spin" />
        ) : (
          <LogOut size={18} />
        )}

        {isSigningOut ? "Signing out..." : "Sign out"}
      </button>

      {error && (
        <p role="alert" className="px-3 text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
