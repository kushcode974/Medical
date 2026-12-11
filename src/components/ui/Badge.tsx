import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export type BadgeVariant =
  | "verified"
  | "info"
  | "caution"
  | "error"
  | "priority"
  | "neutral";

const badgeVariants: Record<BadgeVariant, string> = {
  verified: "bg-verified-bg text-verified-text border-verified-border",
  info: "bg-info-bg text-info-text border-info-border",
  caution: "bg-caution-bg text-caution-text border-caution-border",
  error: "bg-error-bg text-error-text border-error-border",
  priority: "bg-priority-bg text-priority-text border-priority-border",
  neutral: "bg-subtle text-secondary border-border-strong",
};

interface BadgeProps {
  variant?: BadgeVariant;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Status and provenance badge that pairs soft semantic tinting with explicit text and optional icon.
 */
export function Badge({
  variant = "neutral",
  icon,
  children,
  className,
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] font-semibold leading-none tracking-[0.01em] shadow-[0_1px_1px_rgba(0,31,42,0.03)]",
        badgeVariants[variant],
        className
      )}
    >
      {icon ? <span className="shrink-0" aria-hidden="true">{icon}</span> : null}
      <span>{children}</span>
    </span>
  );
}
