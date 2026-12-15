import type { Metadata } from "next";
import { PortfolioView } from "./portfolio-view";

export const metadata: Metadata = { title: "Portfolio · hush" };
export default function Portfolio() { return <PortfolioView />; }
