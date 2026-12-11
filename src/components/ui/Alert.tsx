import type { ReactNode } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";

export type AlertVariant = "verified" | "info" | "caution" | "error";

const variantStyles: Record<
  AlertVariant,
  { container: string; icon: typeof Info }
> = {
  verified: {
    container:
      "bg-verified-bg border-verified-border border-l-4 border-l-verified-text text-verified-text shadow-[0_1px_3px_rgba(4,120,87,0.06)]",
    icon: CheckCircle2,
  },
  info: {
    container:
      "bg-info-bg border-info-border border-l-4 border-l-info-text text-info-text shadow-[0_1px_3px_rgba(12,74,110,0.06)]",
    icon: Info,
  },
  caution: {
    container:
      "bg-caution-bg border-caution-border border-l-4 border-l-caution-text text-caution-text shadow-[0_1px_3px_rgba(146,64,14,0.06)]",
    icon: AlertTriangle,
  },
  error: {
    container:
      "bg-error-bg border-error-border border-l-4 border-l-error-text text-error-text shadow-[0_1px_3px_rgba(186,26,26,0.07)]",
    icon: AlertCircle,
  },
};

interface AlertProps {
  variant?: AlertVariant;
  title?: string;
  children: ReactNode;
  className?: string;
}

/**
 * Calm, left-accented inline alert banner for validation, status, and clinical notifications.
 */
export function Alert({
  variant = "info",
  title,
  children,
  className,
}: AlertProps) {
  const { container, icon: Icon } = variantStyles[variant];
  const role = variant === "error" || variant === "caution" ? "alert" : "status";

  return (
    <div
      role={role}
      className={cn(
        "flex items-start gap-3 rounded-lg border px-4 py-3.5 text-[14px] leading-relaxed",
        container,
        className
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}
