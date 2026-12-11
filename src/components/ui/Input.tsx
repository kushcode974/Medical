import { forwardRef, type InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

/**
 * Accessible text input with 44px minimum touch target and consistent healthcare surface styling.
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, hasError = false, type = "text", ...props },
  ref
) {
  return (
    <input
      ref={ref}
      type={type}
      aria-invalid={hasError || undefined}
      className={cn(
        "w-full min-h-11 rounded-lg bg-subtle px-3.5 py-2.5 text-[15px] text-primary placeholder:text-muted border shadow-[inset_0_1px_2px_rgba(0,31,42,0.03)] transition-colors duration-150 focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-subtle disabled:text-muted",
        hasError
          ? "border-error-border bg-error-surface"
          : "border-border-strong hover:border-border-hover",
        className
      )}
      {...props}
    />
  );
});
