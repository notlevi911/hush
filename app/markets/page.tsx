import type { Metadata } from "next";
import { TradeDesk } from "../trade-desk";

export const metadata: Metadata = { title: "Markets · hush" };

export default function Markets() {
  return <TradeDesk />;
}
