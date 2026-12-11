"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BadgeCheck,
  Bell,
  ChevronDown,
  ClipboardList,
  Clock,
  FileText,
  FlaskConical,
  HeartPulse,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Pill,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  UserRound,
  X,
} from "lucide-react";
import { signOutAction } from "@/app/auth/actions";
import { EmergencyCardModal } from "@/components/features/emergency-card/EmergencyCardModal";
import { Badge, Button } from "@/components/ui";
import { cn } from "@/lib/utils/cn";
import { BrandMark } from "./BrandMark";

interface PortalShellProps {
  patientName: string;
  patientEmail: string;
  onboardingCompleted?: boolean;
  children: ReactNode;
}

type NavGroup =
  | "Summary & Continuity"
  | "Clinical Records"
  | "Documents & Trust"
  | "Account";

interface NavItem {
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
  group: NavGroup;
  comingSoon?: boolean;
}

const navGroupOrder: readonly NavGroup[] = [
  "Summary & Continuity",
  "Clinical Records",
  "Documents & Trust",
  "Account",
];

const navItems: NavItem[] = [
  {
    label: "Overview",
    href: "/portal",
    icon: LayoutDashboard,
    group: "Summary & Continuity",
  },
  {
    label: "Health Passport",
    href: "/portal/health-passport",
    icon: HeartPulse,
    group: "Summary & Continuity",
  },
  {
    label: "Medical Timeline",
    href: "/portal/timeline",
    icon: Clock,
    group: "Summary & Continuity",
  },
  {
    label: "Reminders",
    href: "/portal/reminders",
    icon: Bell,
    group: "Summary & Continuity",
  },
  {
    label: "Personal Health Profile",
    href: "/portal/profile",
    icon: UserRound,
    group: "Clinical Records",
  },
  {
    label: "Health History",
    href: "/portal/medical-history",
    icon: ClipboardList,
    group: "Clinical Records",
  },
  {
    label: "Allergies & Reactions",
    href: "/portal/allergies",
    icon: ShieldAlert,
    group: "Clinical Records",
  },
  {
    label: "Medications",
    href: "/portal/medications",
    icon: Pill,
    group: "Clinical Records",
  },
  {
    label: "Visit Records",
    href: "/portal/encounters",
    icon: Stethoscope,
    group: "Clinical Records",
  },
  {
    label: "Health Measurements",
    href: "/portal/measurements",
    icon: Activity,
    group: "Clinical Records",
  },
  {
    label: "Lab Results",
    href: "/portal/laboratory",
    icon: FlaskConical,
    group: "Clinical Records",
  },
  {
    label: "Medical Documents",
    href: "/portal/documents",
    icon: FileText,
    group: "Documents & Trust",
  },
  {
    label: "Record Verification",
    href: "/portal/verification",
    icon: BadgeCheck,
    group: "Documents & Trust",
  },
  {
    label: "Settings",
    href: "/portal/settings",
    icon: Settings,
    group: "Account",
    comingSoon: true,
  },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "MP";
  }
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? parts[parts.length - 1]?.[0] ?? "" : "";
  return `${first}${second}`.toUpperCase() || "MP";
}

function SidebarNavList({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Patient portal navigation" className="space-y-4">
      {navGroupOrder.map((group) => {
        const groupItems = navItems.filter((item) => item.group === group);
        return (
          <div key={group} className="space-y-1">
            <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
              {group}
            </p>
            {groupItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.href === "/portal"
                  ? pathname === "/portal"
                  : pathname === item.href ||
                    pathname.startsWith(`${item.href}/`);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-[14px] font-medium transition-all duration-150",
                    isActive
                      ? "bg-brand text-white shadow-[0_2px_6px_rgba(0,79,69,0.22)]"
                      : "text-secondary hover:bg-light-blue hover:text-brand"
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        isActive ? "text-white" : "text-muted"
                      )}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </span>

                  {item.comingSoon ? (
                    <span
                      className={cn(
                        "shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-medium",
                        isActive
                          ? "border-white/30 bg-white/15 text-white"
                          : "border-border-subtle bg-surface text-secondary"
                      )}
                    >
                      Soon
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

/**
 * Shared Patient Portal shell with calm sidebar navigation, patient account menu,
 * responsive mobile drawer, and server-backed logout action.
 */
export function PortalShell({
  patientName,
  patientEmail,
  onboardingCompleted = false,
  children,
}: PortalShellProps) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [emergencyCardOpen, setEmergencyCardOpen] = useState(false);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        setAccountMenuOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const initials = getInitials(patientName);

  return (
    <div className="min-h-screen flex bg-canvas text-primary">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-border-strong bg-surface">
        <div className="flex h-16 items-center border-b border-border-strong/75 px-5 bg-surface">
          <BrandMark href="/portal" size="sm" />
        </div>

        <div className="flex flex-1 flex-col justify-between p-4">
          <div className="space-y-4">
            <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
              Patient Portal
            </p>
            <SidebarNavList pathname={pathname} />
            {!onboardingCompleted ? (
              <Link
                href="/portal/onboarding"
                className="block rounded-lg border border-caution-border bg-caution-bg px-3 py-2.5 text-[13px] font-medium text-caution-text hover:opacity-95"
              >
                Complete Onboarding
              </Link>
            ) : null}
          </div>

          <div className="space-y-3 border-t border-border-subtle pt-4">
            <div className="rounded-lg border border-border-subtle bg-surface p-3">
              <p className="truncate text-[13px] font-semibold text-primary">
                {patientName}
              </p>
              <p className="truncate text-[12px] text-muted">{patientEmail}</p>
            </div>

            <form action={signOutAction}>
              <Button type="submit" variant="secondary" size="sm" fullWidth>
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sign Out</span>
              </Button>
            </form>
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen ? (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile portal navigation"
        >
          <div
            className="fixed inset-0 bg-primary/35"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-border-strong bg-surface shadow-lg">
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-border-subtle bg-surface px-4">
              <BrandMark href="/portal" size="sm" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-secondary hover:bg-subtle hover:text-primary cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-1 flex-col justify-between gap-6 overflow-y-auto p-4">
              <div className="space-y-4">
                <SidebarNavList
                  pathname={pathname}
                  onNavigate={() => setMobileMenuOpen(false)}
                />
                {!onboardingCompleted ? (
                  <Link
                    href="/portal/onboarding"
                    onClick={() => setMobileMenuOpen(false)}
                    className="block rounded-lg border border-caution-border bg-caution-bg px-3 py-2.5 text-[13px] font-medium text-caution-text hover:opacity-95"
                  >
                    Complete Onboarding
                  </Link>
                ) : null}
              </div>

              <div className="space-y-3 border-t border-border-subtle pt-4">
                <div className="rounded-lg border border-border-subtle bg-surface p-3">
                  <p className="truncate text-[13px] font-semibold text-primary">
                    {patientName}
                  </p>
                  <p className="truncate text-[12px] text-muted">
                    {patientEmail}
                  </p>
                </div>

                <form action={signOutAction}>
                  <Button type="submit" variant="secondary" size="sm" fullWidth>
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>Sign Out</span>
                  </Button>
                </form>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-border-strong/75 bg-surface/95 backdrop-blur-sm px-4 sm:px-6 shadow-[0_1px_4px_rgba(0,31,42,0.04)]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border-subtle bg-surface text-secondary hover:bg-subtle hover:text-primary lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="lg:hidden">
              <BrandMark href="/portal" size="sm" />
            </div>

            <Badge
              variant="verified"
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
              className="hidden sm:inline-flex"
            >
              Private Patient Session
            </Badge>
          </div>

          {/* Emergency Card Trigger & Patient Account Menu */}
          <div className="flex items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => {
                setAccountMenuOpen(false);
                setEmergencyCardOpen(true);
              }}
              title="Emergency Card"
              aria-label="Open Emergency Card"
              aria-haspopup="dialog"
              aria-expanded={emergencyCardOpen}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-error-border bg-error-bg px-3 py-1.5 text-[13px] font-semibold text-error-text hover:bg-error-hover shadow-[0_1px_3px_rgba(186,26,26,0.10)] transition-colors duration-150 cursor-pointer"
            >
              <HeartPulse
                className="h-4 w-4 shrink-0 text-error-text"
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Emergency Card</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((prev) => !prev)}
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                className="inline-flex items-center gap-2.5 rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-left hover:bg-subtle transition-colors duration-150 cursor-pointer"
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-blue-accent bg-light-blue text-[12px] font-semibold text-brand">
                  {initials}
                </span>
                <span className="hidden sm:block max-w-[160px] truncate text-[13px] font-medium text-primary">
                  {patientName}
                </span>
                <ChevronDown
                  className="h-4 w-4 text-muted"
                  aria-hidden="true"
                />
              </button>

              {accountMenuOpen ? (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setAccountMenuOpen(false)}
                  />
                  <div
                    role="menu"
                    aria-label="Patient account menu"
                    className="absolute right-0 z-30 mt-2 w-64 rounded-xl border border-border-subtle bg-surface p-2 shadow-[0_6px_16px_rgba(0,31,42,0.08)]"
                  >
                    <div className="border-b border-border-subtle px-3 py-2.5">
                      <p className="truncate text-[14px] font-semibold text-primary">
                        {patientName}
                      </p>
                      <p className="truncate text-[12px] text-muted">
                        {patientEmail}
                      </p>
                    </div>

                    <div className="py-1 space-y-0.5">
                      <Link
                        href="/portal/profile"
                        role="menuitem"
                        onClick={() => setAccountMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium text-secondary hover:bg-subtle hover:text-primary"
                      >
                        <UserRound className="h-4 w-4 text-muted" aria-hidden="true" />
                        <span>Personal Health Profile</span>
                      </Link>

                      <Link
                        href="/reset-password"
                        role="menuitem"
                        onClick={() => setAccountMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium text-secondary hover:bg-subtle hover:text-primary"
                      >
                        <KeyRound className="h-4 w-4 text-muted" aria-hidden="true" />
                        <span>Change Password</span>
                      </Link>

                      <Link
                        href="/portal/settings"
                        role="menuitem"
                        onClick={() => setAccountMenuOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium text-secondary hover:bg-subtle hover:text-primary"
                      >
                        <Settings className="h-4 w-4 text-muted" aria-hidden="true" />
                        <span>Account Settings</span>
                      </Link>
                    </div>

                    <div className="border-t border-border-subtle pt-1">
                      <form action={signOutAction}>
                        <button
                          type="submit"
                          role="menuitem"
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-error-text hover:bg-error-bg cursor-pointer"
                        >
                          <LogOut className="h-4 w-4" aria-hidden="true" />
                          <span>Sign Out</span>
                        </button>
                      </form>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </header>

        <main className="flex-1 min-w-0 mx-auto w-full max-w-5xl px-4 py-7 sm:px-6 sm:py-9">
          {children}
        </main>
      </div>

      <EmergencyCardModal
        open={emergencyCardOpen}
        onClose={() => setEmergencyCardOpen(false)}
      />
    </div>
  );
}
