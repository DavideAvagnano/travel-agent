import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "travel-agent",
  description: "An AI travel concierge",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
