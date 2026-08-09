import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Print Shop Job Board",
  description:
    "WhatsApp-driven job board backed by GoHighLevel (mock by default; live reads/writes gated).",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="font-sans text-neutral-900 antialiased dark:text-neutral-100">
        {children}
      </body>
    </html>
  );
}
