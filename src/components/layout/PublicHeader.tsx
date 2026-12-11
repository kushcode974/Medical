import Link from "next/link";
import { buttonStyles } from "@/components/ui";
import { BrandMark } from "./BrandMark";

interface PublicHeaderProps {
  isAuthenticated?: boolean;
  isEmailVerified?: boolean;
}

/**
 * Clean top navigation bar for public Welcome and legal pages.
 */
export function PublicHeader({
  isAuthenticated = false,
  isEmailVerified = false,
}: PublicHeaderProps) {
  return (
    <header className="border-b border-border-subtle bg-surface">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <BrandMark href="/" />

        <nav aria-label="Primary navigation" className="flex items-center gap-2.5 sm:gap-3">
          {isAuthenticated ? (
            <Link
              href={isEmailVerified ? "/portal" : "/verify-email"}
              className={buttonStyles({ variant: "primary", size: "sm" })}
            >
              {isEmailVerified ? "Open Patient Portal" : "Verify Email"}
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className={buttonStyles({ variant: "ghost", size: "sm" })}
              >
                Sign In
              </Link>
              <Link
                href="/signup"
                className={buttonStyles({ variant: "primary", size: "sm" })}
              >
                Create Account
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
