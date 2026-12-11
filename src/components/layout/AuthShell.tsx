import type { ReactNode } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { BrandMark } from "./BrandMark";

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
}

/**
 * Shared layout shell for all authentication, verification, and password recovery views.
 */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: AuthShellProps) {
  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <header className="border-b border-border-subtle bg-surface/90">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <BrandMark href="/" />
          <Link
            href="/"
            className="text-[14px] font-medium text-secondary hover:text-primary transition-colors duration-150"
          >
            Back to Welcome
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10 sm:px-6 sm:py-14">
        <div className="w-full max-w-[440px] space-y-6">
          <div className="text-center space-y-2">
            <h1 className="text-[26px] font-semibold tracking-tight text-primary leading-tight">
              {title}
            </h1>
            <p className="text-[15px] leading-relaxed text-secondary">
              {subtitle}
            </p>
          </div>

          <div className="rounded-xl border border-border-subtle bg-surface p-6 sm:p-7 shadow-[0_1px_2px_rgba(0,31,42,0.04)]">
            {children}
          </div>

          {footer ? (
            <div className="text-center text-[14px] text-secondary">
              {footer}
            </div>
          ) : null}

          <div className="flex items-center justify-center gap-2 text-[12px] text-muted">
            <Lock className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            <span>
              Protected patient access. Your health records stay isolated to your account.
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
