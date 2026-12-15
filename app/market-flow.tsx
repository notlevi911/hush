import { Activity, ArrowUpRight, Waves } from "lucide-react";
import type { PoolFlow } from "@/lib/hush/market-feed";
import { compact, instantUtc } from "./format";

export function MarketFlow({ flow, pool }: { flow: PoolFlow | null; pool: string }) {
  const actual = flow?.short;
  const buys = Number(actual?.buyVolume ?? 0);
  const sells = Number(actual?.sellVolume ?? 0);
  const total = buys + sells;
  const share = total > 0 ? Math.round(buys / total * 100) : null;
  return <section className="flow-panel" aria-labelledby="flow-heading">
    <div className="flow-heading">
      <span className="flow-icon"><Waves size={19} /></span>
      <div><h2 id="flow-heading">Pool activity</h2><p>Rolling 5 minutes</p></div>
      <a href={pool} title="Open reference pool" aria-label="Open reference pool" target="_blank" rel="noreferrer"><ArrowUpRight size={15} /></a>
    </div>
    {actual ? <>
      <div className="flow-bar" aria-label={share === null ? "No buy or sell volume in this window" : `${share}% buy volume and ${100 - share}% sell volume`}>
        <div className="flow-buy" style={{ width: `${share ?? 0}%` }} />
        <div className="flow-sell" style={{ width: `${share === null ? 0 : 100 - share}%` }} />
      </div>
      <div className="flow-totals">
        <div><span>Buys</span><strong>${compact(buys)}</strong><small>{actual.buys} trades</small></div>
        <div><span>Sells</span><strong>${compact(sells)}</strong><small>{actual.sells} trades</small></div>
      </div>
      {flow && <p className="flow-note"><Activity size={13} /> <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko API</a> · {instantUtc(flow.time)}</p>}
    </> : <p className="flow-note"><Activity size={13} /> Activity appears when CoinGecko publishes a pool update.</p>}
  </section>;
}
