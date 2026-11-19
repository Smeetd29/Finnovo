import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";

import "./globals.css";

import { Providers } from "@/components/app/providers";

export const metadata: Metadata = {
  title: { default: "Finovo", template: "%s · Finovo" },
  description: "Cash flow, budgets, stock and an assistant that knows your books.",
};

export const viewport: Viewport = {
  themeColor: "#1a6fd8",
  colorScheme: "light",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="min-h-dvh">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
