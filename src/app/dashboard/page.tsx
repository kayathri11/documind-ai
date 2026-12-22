
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import DashboardClient from "@/components/dashboard/DashboardClient";

export const metadata: Metadata = {
  title: "Dashboard | DocuMind AI",
  description: "Your AI-powered document workspace.",
};

export default async function DashboardPage() {
  const supabase = await createClient();

  const { data, error } =
    await supabase.auth.getUser();

  if (error || !data.user) {
    redirect("/login");
  }

  return <DashboardClient />;
}
