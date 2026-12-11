import { forwardRef, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils/cn";

export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

/**
 * Accessible multiline text control matching MedPass surface and border tokens.
 */
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea({ className, hasError = false, rows = 3, ...props }, ref) {
    return (
      <textarea
        ref={ref}
        rows={rows}
        aria-invalid={hasError || undefined}
        className={cn(
          "w-full rounded-lg bg-subtle px-3.5 py-2.5 text-[15px] text-primary placeholder:text-muted border shadow-[inset_0_1px_2px_rgba(0,31,42,0.03)] transition-colors duration-150 focus:bg-surface focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-subtle disabled:text-muted",
          hasError
            ? "border-error-border bg-error-surface"
            : "border-border-strong hover:border-border-hover",
          className
        )}
        {...props}
      />
    );
  }
);
