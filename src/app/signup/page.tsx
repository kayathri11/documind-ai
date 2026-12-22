
import type { Metadata } from "next";
import AuthForm from "@/components/auth/AuthForm";

export const metadata: Metadata = {
  title: "Create account | DocuMind AI",
  description: "Create your DocuMind AI account.",
};

export default function SignupPage() {
  return <AuthForm mode="signup" />;
}
