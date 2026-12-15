"use client";

import dynamic from "next/dynamic";

const MarketCanopy = dynamic(() => import("./market-canopy"), { ssr: false });

export function LandingCanopy() { return <MarketCanopy />; }
