import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Broker Copilot",
  description: "AI suggests trades within your guardrails. You approve every order.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
