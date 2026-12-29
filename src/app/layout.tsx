import type { Metadata, Viewport } from "next";
import { Montserrat, Nunito } from "next/font/google";
import "./globals.css";

// Matched by eye to the APS SmartHub portal; APS can confirm the exact fonts.
const nunito = Nunito({ variable: "--font-nunito", subsets: ["latin"] });
const montserrat = Montserrat({ variable: "--font-montserrat", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "SmartSchedule",
  description: "Shift scheduling for fire departments",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ef4127",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${nunito.variable} ${montserrat.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}
