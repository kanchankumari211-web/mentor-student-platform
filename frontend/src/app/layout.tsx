import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "1-on-1 Mentor–Student Platform",
  description: "Real-time 1-on-1 coding mentorship platform",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
