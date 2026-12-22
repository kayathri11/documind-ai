
import type { Metadata } from "next";
import AuthForm from "@/components/auth/AuthForm";

export const metadata: Metadata = {
  title: "Sign in | DocuMind AI",
  description: "Sign in to your DocuMind AI workspace.",
};

export default function LoginPage() {
  return <AuthForm mode="login" />;
}
