import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ops Pulse · Morning Service Telemetry",
  description:
    "30-day service reliability, latency, and spend triage dashboard for operations leads.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#F7F8FA] text-[#101828] antialiased">
        {children}
      </body>
    </html>
  );
}
