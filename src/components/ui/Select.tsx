import { forwardRef, type SelectHTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

/**
 * Accessible select control matching MedPass input styling and 44px touch target.
 */
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { className, hasError = false, children, ...props },
  ref
) {
  return (
    <select
      ref={ref}
      aria-invalid={hasError || undefined}
      className={cn(
        "w-full min-h-11 rounded-lg bg-subtle px-3.5 py-2.5 text-[15px] text-primary border shadow-[inset_0_1px_2px_rgba(0,31,42,0.03)] transition-colors duration-150 focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-subtle disabled:text-muted",
        hasError
          ? "border-error-border bg-error-surface"
          : "border-border-strong hover:border-border-hover",
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
});
