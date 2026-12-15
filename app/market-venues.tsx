"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { poolUrl, type MarketId } from "@/lib/hush/market";
import type { MarketVenue } from "@/lib/hush/market-feed";
import { api } from "./api-client";
import { compact, usd } from "./format";

const shortUsd = (value: string | null) => value === null ? "—" : `$${compact(Number(value))}`;

export function MarketVenues({ market }: { market: MarketId }) {
  const [pools, setPools] = useState<MarketVenue[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void api<{ pools: MarketVenue[] }>(`/api/market/venues?market=${market}`, undefined, controller.signal).then(data => {
      if (!controller.signal.aborted) setPools(data.pools);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Venue comparison unavailable.");
    });
    return () => controller.abort();
  }, [market]);

  return <>
    <div className="scroll-table"><table>
      <thead><tr><th scope="col">Venue</th><th scope="col">Price (USD)</th><th scope="col">Liquidity</th><th scope="col">24h volume</th><th scope="col">Pool</th></tr></thead>
      <tbody>{pools?.map(pool => <tr key={pool.address}>
        <th scope="row">{pool.dex} {pool.reference && <span className="reference-pill">Reference</span>}</th>
        <td>{usd(pool.price)}</td><td>{shortUsd(pool.reserve)}</td><td>{shortUsd(pool.volume)}</td>
        <td><a target="_blank" rel="noreferrer" href={poolUrl(pool.address)}>View <ArrowUpRight size={13} /></a></td>
      </tr>)}
      {!pools?.length && <tr><td className="empty-row" colSpan={5}>{error ?? (pools ? "No matching Solana USDC pools were returned." : "Finding USDC pools…")}</td></tr>}
      </tbody>
    </table></div>
    <p className="activity-footnote">Pool prices and liquidity are observations from CoinGecko. Jupiter can choose different routes.</p>
  </>;
}
