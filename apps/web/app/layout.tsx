import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "StudySync: plan, write and sketch together in real time",
  description:
    "A real-time collaborative study room: shared task board, notes and whiteboard, built with Yjs CRDTs.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
