"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight } from "lucide-react";

const destinations = [
  { href: "/markets", label: "Markets" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/orders", label: "Orders" },
] as const;

export function WorkspaceNav() {
  const path = usePathname();
  return <header className="topbar">
    <div className="topbar-inner">
      <Link href="/" className="brand" aria-label="Hush home">hush<span>.</span></Link>
      <nav aria-label="Main navigation">
        {destinations.map(({ href, label }) => <Link key={href} href={href}
          aria-current={path === href ? "page" : undefined}>{label}</Link>)}
        <Link href="/markets" className="pill-button top-cta">Open terminal <ArrowRight size={14} /></Link>
      </nav>
    </div>
  </header>;
}
