"use client";

import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, ExternalLink, ListFilter, Waves } from "lucide-react";
import type { ReplayRow } from "@/lib/hush/replay";
import type { ReplayResponse } from "@/lib/hush/responses";
import { poolUrl, MARKETS } from "@/lib/hush/market";
import { compact, fullUtc, number, percent, reasonText, usd, usdc, utc, utcDate } from "./format";

const PAGE_SIZE = 10;
export type ReplayFilter = "All windows" | "Quiet windows" | "Guarded or skipped";

function filteredRows(replay: ReplayResponse, filter: ReplayFilter) {
  return replay.rows.map((row, index) => ({ row, index })).filter(({ row }) => {
    if (filter === "Quiet windows") return row.observed !== null && Number(row.observed) <= 1000;
    if (filter === "Guarded or skipped") return row.priceCheck !== "pass" ||
      row.coverage === "unknown" || Number(row.topWalletShare) > 0.5 || row.adaptive.amount === "0";
    return true;
  });
}

export function Summary({ replay }: { replay: ReplayResponse }) {
  return <div className="summary-grid">
    {(["adaptive", "fixed"] as const).map((id) => {
      const result = replay[id];
      return <article className={`card strategy ${id}`} key={id}>
        <div className="strategy-heading">
          <span className={`swatch ${id}`} />
          <h2>{id === "adaptive" ? "Adaptive" : "Fixed schedule"}</h2>
          <span className="strategy-icon">{id === "adaptive" ? <Waves size={16} /> : <ArrowUpRight size={16} />}</span>
        </div>
        <div className="allocation">{usdc(result.allocated)} <span>USDC</span></div>
        <p className="allocation-caption">Proposed allocation</p>
        <dl className="metrics">
          <div><dt>Unallocated</dt><dd>{usdc(result.unallocated)}</dd></div>
          <div><dt>Peak guarded</dt><dd>{percent(result.peak)}</dd></div>
          <div><dt>Over cap</dt><dd>{result.aboveCap}</dd></div>
          <div><dt>Zero-volume proposals</dt><dd>{result.emptyProposals}</dd></div>
        </dl>
      </article>;
    })}
  </div>;
}

function linePath(rows: ReplayRow[], field: "adaptive" | "fixed", x: (i: number) => number, y: (v: number) => number) {
  return rows.map((row, index) => `${index ? "L" : "M"} ${x(index)} ${y(Number(row[field].amount) / 1e6)}`).join(" ");
}

export function Timeline({ replay, selected, onSelect }: { replay: ReplayResponse; selected: number; onSelect: (i: number) => void }) {
  const rows = replay.rows;
  const width = 900;
  const height = 240;
  const left = 46;
  const right = 43;
  const top = 14;
  const bottom = 204;
  const plot = width - left - right;
  const spacing = plot / rows.length;
  const x = (index: number) => left + spacing * (index + 0.5);
  const volumeMax = Math.max(1, ...rows.map(row => Number(row.observed ?? 0)));
  const orderMax = Math.max(1, ...rows.flatMap(row => [Number(row.adaptive.amount) / 1e6, Number(row.fixed.amount) / 1e6]));
  const volY = (value: number) => bottom - value / volumeMax * (bottom - top);
  const orderY = (value: number) => bottom - value / orderMax * (bottom - top);
  const ticks = Array.from(new Set(Array.from({ length: 5 }, (_, i) => Math.round(i * (rows.length - 1) / 4))));
  return <section className="card timeline" aria-labelledby="timeline-heading">
    <div className="panel-heading">
      <div><h2 id="timeline-heading">Replay timeline</h2><p>{utcDate(replay.start)} · {utc(replay.start)} to {utc(replay.end)} UTC</p></div>
      <span className="tag subtle">{rows.length} windows</span>
    </div>
    <ul className="legend" aria-label="Chart legend">
      <li><i className="swatch volume" /> Pool volume · USD</li>
      <li><i className="swatch adaptive" /> Adaptive · USDC</li>
      <li><i className="swatch fixed" /> Fixed · USDC</li>
    </ul>
    <div className="chart">
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img"
        aria-label="Pool volume bars and adaptive and fixed paper proposal lines. Use the window table below to read each value.">
        {[0, 0.25, 0.5, 0.75, 1].map(tick => {
          const y = volY(volumeMax * tick);
          return <g key={tick}>
            <line className="chart-grid" x1={left} x2={width - right} y1={y} y2={y} />
            <text x={left - 8} y={y + 4} textAnchor="end">{compact(volumeMax * tick)}</text>
            <text x={width - right + 8} y={y + 4}>{compact(orderMax * tick)}</text>
          </g>;
        })}
        {selected >= 0 && <rect className="chart-selected" x={x(selected) - spacing / 2} y={top} width={spacing} height={bottom - top} />}
        {rows.map((row, i) => {
          const y = volY(Number(row.observed ?? 0));
          return <rect key={row.time} className={i === selected ? "bar bar-highlight" : "bar"}
            x={x(i) - spacing * 0.36} y={y} width={spacing * 0.72} height={bottom - y} />;
        })}
        <path className="plot-line fixed-line" d={linePath(rows, "fixed", x, orderY)} />
        <path className="plot-line adaptive-line" d={linePath(rows, "adaptive", x, orderY)} />
        {ticks.map(i => <text key={i} x={x(i)} y={bottom + 25} textAnchor="middle">{utc(rows[i].time)}</text>)}
        {rows.map((row, i) => <rect key={row.time} x={x(i) - spacing / 2} y={top} width={spacing}
          height={bottom - top} className="chart-target" onClick={() => onSelect(i)} aria-hidden="true">
          <title>{`${utc(row.time)} UTC · ${usd(row.observed)} volume · ${usdc(row.adaptive.amount)} adaptive · ${usdc(row.fixed.amount)} fixed`}</title>
        </rect>)}
      </svg>
    </div>
  </section>;
}

export function WindowTable({ replay, filter, onFilter, selected, onSelect, page, onPage }: {
  replay: ReplayResponse;
  filter: ReplayFilter;
  onFilter: (filter: ReplayFilter) => void;
  selected: number;
  onSelect: (i: number) => void;
  page: number;
  onPage: (page: number) => void;
}) {
  const rows = filteredRows(replay, filter);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const visible = rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  return <section className="card window-table" aria-labelledby="window-heading">
    <div className="panel-heading">
      <div><h2 id="window-heading">Decision log</h2><p>Five-minute windows · UTC</p></div>
      <label className="filter"><ListFilter size={14} aria-hidden="true" /><span className="sr-only">Filter windows</span>
        <select value={filter} onChange={event => onFilter(event.target.value as ReplayFilter)}>
          <option>All windows</option><option>Quiet windows</option><option>Guarded or skipped</option>
        </select>
      </label>
    </div>
    <div className="table-scroll">
      <table>
        <thead><tr><th scope="col">Window</th><th scope="col">Volume (USD)</th><th scope="col">Adaptive</th><th scope="col">Fixed</th><th scope="col">Decision</th></tr></thead>
        <tbody>
          {visible.map(({ row, index }) => {
            const state = row.priceCheck !== "pass" ? reasonText[row.priceCheck]
              : row.coverage === "unknown" ? "Unassessed" : row.coverage === "empty" ? "No trades"
              : Number(row.topWalletShare) > 0.5 ? "Concentration" : row.adaptive.amount === "0" ? reasonText[row.adaptive.reason] : "Within ceiling";
            return <tr key={row.time} data-selected={selected === index}>
              <th scope="row"><button type="button" className="row-select" aria-controls="window-evidence"
                aria-pressed={selected === index} onClick={() => onSelect(index)}>{utc(row.time)}</button></th>
              <td>{usd(row.observed)}</td><td className="mint-text">{usdc(row.adaptive.amount)}</td>
              <td>{usdc(row.fixed.amount)}</td><td><span className="row-state">{state}</span></td>
            </tr>;
          })}
          {visible.length === 0 && <tr><td colSpan={5} className="empty">No windows match this filter.</td></tr>}
        </tbody>
      </table>
    </div>
    <div className="pagination">
      <span>{rows.length ? `${current * PAGE_SIZE + 1}–${current * PAGE_SIZE + visible.length} of ${rows.length}` : "0 windows"}</span>
      <div><button type="button" className="icon-button" aria-label="Previous page" disabled={current === 0} onClick={() => onPage(current - 1)}><ChevronLeft size={16} /></button>
      <button type="button" className="icon-button" aria-label="Next page" disabled={current + 1 >= pages} onClick={() => onPage(current + 1)}><ChevronRight size={16} /></button></div>
    </div>
  </section>;
}

const description = (row: ReplayRow) => {
  if (row.priceCheck !== "pass") return `${reasonText[row.priceCheck]}. Both paper proposals are skipped.`;
  if (row.coverage === "empty") return "Adaptive stays at zero when the pool reports no volume. Fixed can still propose a slice.";
  if (row.coverage === "unknown") return `${row.coverageReason} Fixed can still propose a slice after the price check.`;
  if (Number(row.topWalletShare) > 0.5) return "The largest wallet accounted for more than half of reported trade USD. Adaptive removes that share from its sizing volume.";
  return "Adaptive sizes from guarded pool volume. Fixed uses an equal share of the original ticket budget.";
};

export function Evidence({ replay, row }: { replay: ReplayResponse; row: ReplayRow }) {
  const market = MARKETS[replay.market];
  return <aside className="card evidence" id="window-evidence" aria-labelledby="evidence-heading">
    <div className="panel-heading"><div><h2 id="evidence-heading">Window evidence</h2>
      <p>{utc(row.time)} to {utc(row.decisionAt)} UTC</p></div><ArrowDownRight size={17} className="muted" aria-hidden="true" /></div>
    <div className="evidence-body" aria-live="polite">
      <p className="evidence-explanation">{description(row)}</p>
      <dl className="evidence-facts">
        <div><dt>Paper decision time</dt><dd>{fullUtc(row.decisionAt)}</dd></div>
        <div><dt>Close / ceiling</dt><dd>{usd(row.close)} / {usd(replay.ceiling)}</dd></div>
        <div><dt>Observed / usable volume</dt><dd>{usd(row.observed)} / {usd(row.usable)}</dd></div>
        <div><dt>Trade coverage</dt><dd>{row.coverage} · {row.tradeCount} trades</dd></div>
        <div><dt>Largest wallet / wallets</dt><dd>{percent(row.topWalletShare)} / {row.distinctWallets ?? "—"}</dd></div>
      </dl>
      {row.distinctWallets !== null && row.distinctWallets < 3 && <p className="note">Low diversity · Fewer than 3 wallets</p>}
      <div className="ratio-grid">
        {(["adaptive", "fixed"] as const).map(kind => <div key={kind}>
          <h3>{kind === "adaptive" ? "Adaptive" : "Fixed"}</h3>
          <strong>{usdc(row[kind].amount)} <small>USDC</small></strong>
          <span>Observed {percent(row[kind].raw)}</span><span>Guarded {percent(row[kind].guarded)}</span>
          {row[kind].reason !== "proposed" && <span>{reasonText[row[kind].reason]}</span>}
        </div>)}
      </div>
      {row.sample.length > 0 && <div className="trades"><h3>{replay.mode === "fixture" ? "Sample trade IDs" : "Sample pool trades"}</h3>
        <ul>{row.sample.map(trade => <li key={trade.id}>
          {trade.signature ? <a href={`https://explorer.solana.com/tx/${trade.signature}`} target="_blank" rel="noreferrer"
            title={trade.signature}>{trade.signature.slice(0, 8)}…{trade.signature.slice(-5)} <ExternalLink size={11} /></a>
            : <span title={trade.id}>{trade.id.length > 25 ? `${trade.id.slice(0, 22)}…` : trade.id}</span>}
          <span title={trade.wallet}>{trade.wallet.length > 16 ? `${trade.wallet.slice(0, 6)}…${trade.wallet.slice(-4)}` : trade.wallet}</span>
          <span>{usd(trade.usd)}</span>
        </li>)}</ul>
      </div>}
      <div className="evidence-source"><a href={poolUrl(market.pool)} target="_blank" rel="noreferrer">GeckoTerminal pool <ExternalLink size={12} /></a>
        {replay.mode === "live" && <a href="https://www.coingecko.com/" target="_blank" rel="noreferrer">Data by CoinGecko <ExternalLink size={12} /></a>}</div>
    </div>
  </aside>;
}

export function PoolReserve({ replay }: { replay: ReplayResponse }) {
  return replay.reserveUsd !== null && replay.reserveFetchedAt
    ? <span>Pool liquidity estimate {usd(replay.reserveUsd)} · {fullUtc(Date.parse(replay.reserveFetchedAt) / 1000)}</span>
    : null;
}

export function replayCaption(replay: ReplayResponse) {
  return replay.ceiling === null ? "Set a buy ceiling to assess these windows."
    : `Buy ceiling ${usd(replay.ceiling)}${replay.anchor ? ` · Opening price ${number(replay.anchor, 6)} USD` : ""}`;
}
