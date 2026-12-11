import type { ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils/cn";

interface FormFieldProps {
  id: string;
  label: string;
  optional?: boolean;
  helperText?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}

/**
 * Consistent form field wrapper placing labels above controls with helper and error messages below.
 */
export function FormField({
  id,
  label,
  optional = false,
  helperText,
  error,
  children,
  className,
}: FormFieldProps) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <label
          htmlFor={id}
          className="block text-[14px] font-medium text-primary"
        >
          {label}
          {optional ? (
            <span className="ml-1.5 font-normal text-muted">(Optional)</span>
          ) : null}
        </label>
      </div>

      {children}

      {error ? (
        <p
          id={`${id}-error`}
          role="alert"
          className="flex items-start gap-1.5 text-[13px] text-error-text"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : helperText ? (
        <p id={`${id}-helper`} className="text-[13px] text-muted">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
