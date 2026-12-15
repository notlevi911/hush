import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import "./landing.css";
import { LandingCanopy } from "./landing-canopy";

export const metadata: Metadata = { title: "hush · Solana xStock trading desk" };

export default function Home() {
  return <main className="landing" aria-labelledby="landing-title">
    <LandingCanopy />
    <section className="landing-intro">
      <h1 id="landing-title">Read the market.</h1>
      <p>Live equity markets on Solana.<br />Practice buying and selling with virtual USDC.</p>
      <Link className="hero-action" href="/markets" aria-label="Open live markets">
        <ArrowRight size={24} strokeWidth={1.6} aria-hidden="true" />
      </Link>
    </section>
    <footer className="landing-footer">
      <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Powered by CoinGecko API</a>
      <span className="explore-hint">Scroll to explore</span>
    </footer>
  </main>;
}
