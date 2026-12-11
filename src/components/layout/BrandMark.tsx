import Link from "next/link";
import { cn } from "@/lib/utils/cn";

interface BrandMarkProps {
  href?: string;
  size?: "sm" | "md";
  className?: string;
}

/**
 * MedPass institutional brand emblem and wordmark.
 */
export function BrandMark({
  href = "/",
  size = "md",
  className,
}: BrandMarkProps) {
  const iconBoxSize = size === "sm" ? "h-8 w-8" : "h-9 w-9";
  const textSize = size === "sm" ? "text-[17px]" : "text-[19px]";

  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-2.5 rounded-md text-primary hover:opacity-90 transition-opacity duration-150",
        className
      )}
    >
      <span
        className={cn(
          "inline-flex items-center justify-center rounded-lg bg-brand text-white border border-brand-hover shadow-[0_2px_6px_rgba(0,79,69,0.22)]",
          iconBoxSize
        )}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          className="h-5 w-5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3z" />
          <path d="M12 8v6" />
          <path d="M9 11h6" />
        </svg>
      </span>
      <span className="flex flex-col leading-none">
        <span className={cn("font-semibold tracking-tight text-primary", textSize)}>
          MedPass
        </span>
        <span className="mt-0.5 text-[11px] font-medium tracking-wide text-muted uppercase">
          Patient Health Identity
        </span>
      </span>
    </Link>
  );
}
