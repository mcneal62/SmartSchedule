import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import { MemberPicker } from "@/components/member-picker";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "SmartSchedule",
  description: "Shift scheduling for fire departments",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#dc2626",
};

const nav = [
  { href: "/", label: "Schedule" },
  { href: "/members", label: "Members" },
  { href: "/apparatus", label: "Apparatus" },
];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <header className="bg-stone-900 text-white">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-3 px-4 py-3">
            <Link href="/" className="text-lg font-bold">
              <span className="text-brand">Smart</span>Schedule
            </Link>
            <nav className="flex gap-1 text-sm">
              {nav.map((n) => (
                <Link key={n.href} href={n.href} className="rounded-full px-3 py-1 hover:bg-stone-700">
                  {n.label}
                </Link>
              ))}
            </nav>
            <div className="ml-auto">
              <Suspense fallback={null}>
                <MemberPicker />
              </Suspense>
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
