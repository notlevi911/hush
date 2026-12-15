"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AudioLines, ChartCandlestick, Layers2, WalletCards } from "lucide-react";
import { usePaperAccount } from "./paper-account";
import { usdc } from "./format";

const nav = [
  { href: "/markets", label: "Markets", icon: ChartCandlestick },
  { href: "/portfolio", label: "Portfolio", icon: WalletCards },
  { href: "/orders", label: "Orders", icon: Layers2 },
] as const;

export function WorkspaceNav() {
  const path = usePathname();
  const { portfolio } = usePaperAccount();
  return <header className="topbar">
    <div className="topbar-inner">
      <Link href="/markets" className="brand" aria-label="Hush home"><span><AudioLines size={19} /></span>hush</Link>
      <nav aria-label="Main navigation">
        {nav.map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined}
          className={path === href ? "selected-nav" : undefined}><Icon size={15} /> {label}</Link>)}
      </nav>
      <Link href="/portfolio" className="top-account">
        <span className="paper-badge">Paper account</span>
        <span className="cash-top">{portfolio ? usdc(portfolio.cash) : "—"} <small>USDC</small></span>
      </Link>
    </div>
  </header>;
}
