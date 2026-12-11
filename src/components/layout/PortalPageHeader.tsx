import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export type PortalPageHeaderTone = "brand" | "danger" | "info";

const iconToneClasses: Record<PortalPageHeaderTone, string> = {
  brand: "border-blue-accent bg-light-blue text-brand",
  danger: "border-error-border bg-error-bg text-error-text",
  info: "border-blue-accent bg-light-blue text-primary",
};

interface PortalPageHeaderProps {
  icon: ReactNode;
  tone?: PortalPageHeaderTone;
  badges?: ReactNode;
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
  className?: string;
}

/**
 * Unified white header card with crisp light-blue/semantic icon badge matching the MedPass SS.zip design system.
 */
export function PortalPageHeader({
  icon,
  tone = "brand",
  badges,
  eyebrow,
  title,
  description,
  actions,
  className,
}: PortalPageHeaderProps) {
  return (
    <section
      className={cn(
        "rounded-xl border border-border-strong bg-surface p-5 sm:p-6 shadow-[0_2px_8px_rgba(0,31,42,0.05)] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4",
        className
      )}
    >
      <div className="flex items-start gap-4 min-w-0">
        <div
          className={cn(
            "mt-0.5 hidden sm:flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border",
            iconToneClasses[tone]
          )}
          aria-hidden="true"
        >
          {icon}
        </div>
        <div className="space-y-1.5 min-w-0">
          {badges ? (
            <div className="flex flex-wrap items-center gap-2">{badges}</div>
          ) : eyebrow ? (
            <p className="text-[12px] font-semibold uppercase tracking-wide text-brand">
              {eyebrow}
            </p>
          ) : null}

          <h1 className="text-[24px] sm:text-[28px] font-semibold tracking-tight text-primary">
            {title}
          </h1>
          <p className="max-w-3xl text-[14px] leading-relaxed text-secondary">
            {description}
          </p>
        </div>
      </div>

      {actions ? (
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {actions}
        </div>
      ) : null}
    </section>
  );
}
