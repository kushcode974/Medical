import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: ReactNode;
  error?: string;
}

/**
 * Accessible checkbox control with integrated label and validation state.
 */
export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  function Checkbox({ id, label, error, className, ...props }, ref) {
    const errorId = id ? `${id}-error` : undefined;

    return (
      <div className="space-y-1.5">
        <label
          htmlFor={id}
          className={cn(
            "flex items-start gap-3 cursor-pointer select-none text-[14px] leading-relaxed text-secondary",
            props.disabled && "cursor-not-allowed opacity-60",
            className
          )}
        >
          <input
            ref={ref}
            id={id}
            type="checkbox"
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={error && errorId ? errorId : undefined}
            className="mt-0.5 h-5 w-5 shrink-0 rounded border border-border-strong accent-brand cursor-pointer"
            {...props}
          />
          <span>{label}</span>
        </label>
        {error ? (
          <p
            id={errorId}
            role="alert"
            className="flex items-start gap-1.5 text-[13px] text-error-text"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : null}
      </div>
    );
  }
);
