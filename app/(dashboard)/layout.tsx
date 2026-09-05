import type { Metadata } from "next";

import "../globals.css";

import { DashboardNav } from "@/components/dashboard/dashboard-nav";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: "Finance",
  description: "Financial overview and insights",
};

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 antialiased">
        <Providers>
          <DashboardNav />
          {children}
        </Providers>
      </body>
    </html>
  );
}
