import "./globals.css";
import type { Metadata } from "next";
import { cookies } from "next/headers";

export const metadata: Metadata = {
  title: "FIRM — Fleet Exit Cycle",
  description: "Sanghvi Movers – Fleet Exit Cycle",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const dark = (await cookies()).get("firm_theme")?.value === "dark";
  return (
    <html lang="en" className={dark ? "dark" : undefined}>
      <body className="min-h-screen bg-[#f6f6f7] text-slate-900 antialiased">{children}</body>
    </html>
  );
}
