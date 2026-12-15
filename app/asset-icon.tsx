import Image from "next/image";
import type { MarketId } from "@/lib/hush/market";

export function AssetIcon({ market, size }: { market: MarketId; size: 22 | 32 | 44 }) {
  return <Image className="asset-icon" src={`/markets/${market.toLowerCase()}.png`}
    alt="" width={size} height={size} unoptimized />;
}
