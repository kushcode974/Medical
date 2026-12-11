import Link from "next/link";
import { AuthShell } from "@/components/layout/AuthShell";
import { RegisterForm } from "@/components/features/auth/RegisterForm";

export const metadata = {
  title: "Create Account",
};

export default function RegisterPage() {
  return (
    <AuthShell
      title="Create your MedPass account"
      subtitle="Start your private, patient-owned medical identity."
      footer={
        <>
          Already have a MedPass account?{" "}
          <Link
            href="/login"
            className="font-medium text-brand hover:text-brand-hover hover:underline underline-offset-2"
          >
            Sign in
          </Link>
        </>
      }
    >
      <RegisterForm />
    </AuthShell>
  );
}
