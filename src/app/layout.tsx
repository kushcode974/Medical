import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "MedPass — Digital Medical Identity & Personal Health Record",
    template: "%s | MedPass",
  },
  description:
    "A calm, patient-owned longitudinal health record and digital medical identity platform.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      {/* Browser extensions (e.g., Grammarly) inject attributes onto <body> before hydration. */}
      <body
        className="min-h-screen bg-canvas text-primary antialiased"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
