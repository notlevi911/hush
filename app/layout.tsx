import type { Metadata } from "next";
import "@fontsource-variable/manrope";
import "@fontsource/antonio/400.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./globals.css";
import { WorkspaceNav } from "./workspace-nav";

export const metadata: Metadata = {
  title: "hush — Solana trading workspace",
  description: "Live Solana xStock charts, market trades, and paper portfolio management.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><WorkspaceNav />{children}</body></html>;
}
