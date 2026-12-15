"use client";

import { useRef, useState } from "react";
import {
  Activity, ArrowDownUp, ArrowRight, AudioLines, Clock3, ExternalLink, FlaskConical, Play, Radio, ShieldCheck,
} from "lucide-react";
import { MARKETS, poolUrl, VERIFIED_WINDOW, WINDOW } from "@/lib/hush/market";
import type { MarketStatus, QuotesResponse, ReplayResponse } from "@/lib/hush/responses";
import { DEFAULT_TICKET, type Ticket } from "@/lib/hush/ticket";
import { fullUtc } from "./format";
import { QuoteView } from "./quote-view";
import { Evidence, PoolReserve, replayCaption, type ReplayFilter, Summary, Timeline, WindowTable } from "./replay-view";

type Availability = Pick<MarketStatus["providers"], "coinGecko" | "jupiter">;

async function request<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message ?? "The request could not complete. Try again.");
  return data;
}

export function Desk({ initial, availability }: { initial: ReplayResponse; availability: Availability }) {
  const [ticket, setTicket] = useState<Ticket>(DEFAULT_TICKET);
  const [duration, setDuration] = useState("720");
  const [end, setEnd] = useState("");
  const [replay, setReplay] = useState(initial);
  const [filter, setFilter] = useState<ReplayFilter>("All windows");
  const [selected, setSelected] = useState(1);
  const [page, setPage] = useState(0);
  const [replayWaiting, setReplayWaiting] = useState(false);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [quotes, setQuotes] = useState<QuotesResponse | null>(null);
  const [quotesOpen, setQuotesOpen] = useState(false);
  const [quotesWaiting, setQuotesWaiting] = useState(false);
  const [quotesError, setQuotesError] = useState<string | null>(null);
  const quoteVersion = useRef(0);
  const submitting = useRef(false);
  const resultsMarket = MARKETS[replay.market];
  const ticketMarket = MARKETS[ticket.market];

  function invalidateQuotes() {
    quoteVersion.current += 1;
    setQuotes(null);
    setQuotesError(null);
    setQuotesWaiting(false);
  }

  function change<K extends keyof Ticket>(key: K, value: Ticket[K]) {
    setTicket(current => ({ ...current, [key]: value }));
    invalidateQuotes();
  }

  const prepared = () => ({ ...ticket, windows: Number(duration) / 5, ceiling: ticket.ceiling || undefined });

  async function runReplay(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setReplayWaiting(true);
    setReplayError(null);
    try {
      const settings = prepared();
      const endTime = end ? Date.parse(`${end}Z`) / 1000 : null;
      const range = ticket.mode === "live" && endTime !== null
        ? { start: endTime - settings.windows * WINDOW, end: endTime } : undefined;
      const data = await request<ReplayResponse>("/api/replay", {
        ticket: settings, range, fixtureId: ticket.mode === "fixture" ? "reference" : undefined,
      });
      setReplay(data);
      setSelected(data.rows.length > 1 ? 1 : 0);
      setPage(0);
      setFilter("All windows");
    } catch (error) {
      setReplayError(error instanceof Error ? error.message : "Replay could not complete.");
    } finally {
      submitting.current = false;
      setReplayWaiting(false);
    }
  }

  async function checkQuotes(scroll = false) {
    const version = ++quoteVersion.current;
    setQuotesOpen(true);
    setQuotesWaiting(true);
    setQuotesError(null);
    setQuotes(null);
    if (scroll) requestAnimationFrame(() => {
      const panel = document.getElementById("quotes");
      panel?.scrollIntoView({ block: "start" });
      panel?.focus({ preventScroll: true });
    });
    try {
      const result = await request<QuotesResponse>("/api/quotes", prepared());
      if (quoteVersion.current === version) setQuotes(result);
    } catch (error) {
      if (quoteVersion.current === version) setQuotesError(error instanceof Error ? error.message : "Quote check failed.");
    } finally {
      if (quoteVersion.current === version) setQuotesWaiting(false);
    }
  }

  function selectFromChart(index: number) {
    setSelected(index);
    setFilter("All windows");
    setPage(Math.floor(index / 10));
  }

  return <>
    <header className="topbar">
      <div className="topbar-inner">
        <a href="#top" className="brand" aria-label="Hush home"><span className="brand-icon"><AudioLines size={19} /></span>hush</a>
        <nav aria-label="Desk navigation">
          <a className="nav-active" href="#replay"><Activity size={15} /> Replay</a>
          <button type="button" onClick={() => { void checkQuotes(true); }}><ArrowDownUp size={14} /> Quotes</button>
        </nav>
        <span className="paper"><ShieldCheck size={15} /> Paper only</span>
      </div>
    </header>
    <main id="top" className="shell">
      <div className="page-heading"><div>
        <h1>Paper trading desk</h1>
        <p>Size a spot buy against five-minute liquidity on Solana.</p>
      </div><div className="network"><i /> Solana mainnet</div></div>
      <div className="desk-grid">
        <aside className="ticket-column">
          <section className="card ticket" aria-labelledby="ticket-heading">
            <div className="panel-heading"><div><h2 id="ticket-heading">Order ticket</h2><p>USDC spot buy</p></div>
              <span className="ticket-icon"><ArrowDownUp size={17} aria-hidden="true" /></span>
            </div>
            <form onSubmit={runReplay}>
              <fieldset disabled={replayWaiting}>
                <legend className="sr-only">Paper order settings</legend>
                <label className="field">Data mode
                  <select value={ticket.mode} onChange={event => change("mode", event.target.value as Ticket["mode"])}>
                    <option value="fixture">Synthetic fixture</option><option value="live">Live providers</option>
                  </select>
                </label>
                <label className="field">Market
                  <select value={ticket.market} onChange={event => change("market", event.target.value as Ticket["market"])}>
                    <option value="COINx">COINx / USDC</option><option value="NVDAx">NVDAx / USDC</option>
                  </select>
                </label>
                <a className="pool-link" href={poolUrl(ticketMarket.pool)} target="_blank" rel="noreferrer">
                  Raydium CLMM reference pool <ExternalLink size={12} /></a>
                <label className="field">Total budget
                  <span className="field-wrap"><input required inputMode="decimal" value={ticket.budget}
                    onChange={event => change("budget", event.target.value)} /><span>USDC</span></span>
                </label>
                <div className="field-grid">
                  <label className="field">Duration
                    <span className="field-wrap"><input type="number" min={60} max={720} step={5} required value={duration}
                      onChange={event => { setDuration(event.target.value); invalidateQuotes(); }} /><span>min</span></span>
                  </label>
                  <label className="field">Participation
                    <span className="field-wrap"><input inputMode="decimal" required value={ticket.participation}
                      onChange={event => change("participation", event.target.value)} /><span>%</span></span>
                  </label>
                </div>
                {ticket.mode === "live" && <label className="field">Replay end (UTC)
                  <input type="datetime-local" step={300} value={end} onChange={event => setEnd(event.target.value)} />
                  <span className="hint">Defaults to the latest closed boundary.</span>
                </label>}
                {ticket.mode === "live" && availability.coinGecko && <button type="button" className="preset"
                  onClick={() => {
                    change("market", VERIFIED_WINDOW.market);
                    setDuration("720");
                    setEnd(new Date(VERIFIED_WINDOW.end * 1000).toISOString().slice(0, 16));
                  }}>Use verified COINx window <ArrowRight size={12} /></button>}
                <label className="field">Maximum slice
                  <span className="field-wrap"><input inputMode="decimal" required value={ticket.maxSlice}
                    onChange={event => change("maxSlice", event.target.value)} /><span>USDC</span></span>
                </label>
                <label className="field">Buy ceiling
                  <span className="field-wrap"><input inputMode="decimal" placeholder="Opening price + 1%" value={ticket.ceiling ?? ""}
                    onChange={event => change("ceiling", event.target.value)} /><span>USD</span></span>
                  <span className="hint">Per displayed {ticket.market} unit</span>
                </label>
                {ticket.mode === "live" && (!availability.coinGecko || !availability.jupiter) &&
                  <p className="note">Configure the live provider keys on the server to enable all data reads.</p>}
              </fieldset>
              <button type="submit" className="primary" disabled={replayWaiting}><Play size={16} />
                {replayWaiting ? "Running replay…" : "Run paper replay"}</button>
              <button type="button" className="secondary" disabled={quotesWaiting} onClick={() => { void checkQuotes(true); }}>
                Check current quotes <ArrowRight size={16} /></button>
              {replayError && <p role="alert" className="status-message issue">{replayError}</p>}
            </form>
          </section>
          <div className="ticket-footer"><ShieldCheck size={16} /><p>Paper proposals and read-only quotes. Wallet access is never needed.</p></div>
        </aside>
        <div className="workspace" id="replay" aria-busy={replayWaiting}>
          <div className="workspace-head">
            <div className="pair"><span className={`asset-icon ${replay.market === "NVDAx" ? "nvidia" : ""}`}>{replay.market.slice(0, 1)}</span>
              <div><h2>{replay.market} <span>/ USDC</span></h2><p>{resultsMarket.name} · Raydium CLMM</p></div>
            </div>
            <div className="provenance"><span className="tag">{replay.mode === "fixture" ? <FlaskConical size={14} /> : <Radio size={14} />}
              {replay.mode === "fixture" ? "Synthetic replay" : "CoinGecko observation"}</span></div>
          </div>
          {replayWaiting && <p className="status-message" role="status">Loading the requested replay…</p>}
          <Summary replay={replay} />
          <p className="summary-note">Guarded participation uses usable pool volume. {replay.unassessed} positive-volume windows unassessed.</p>
          <Timeline replay={replay} selected={selected} onSelect={selectFromChart} />
          <div className="timeline-meta"><span><Clock3 size={13} />{replayCaption(replay)}</span><PoolReserve replay={replay} /></div>
          {replay.coverageStatus.map(issue => <p className="status-message issue" key={`${issue.code}-${issue.message}`}>{issue.message}</p>)}
          {replay.rows.every(row => row.coverage === "gap") && <p className="status-message">There are no completed candles in this range. Try a different end time.</p>}
          <div className="evidence-grid">
            <WindowTable replay={replay} filter={filter} onFilter={value => { setFilter(value); setPage(0); }} selected={selected}
              onSelect={setSelected} page={page} onPage={setPage} />
            <Evidence replay={replay} row={replay.rows[selected]} />
          </div>
          {quotesOpen && <QuoteView result={quotes} loading={quotesWaiting} error={quotesError} refresh={() => { void checkQuotes(); }} />}
          <footer className="workspace-footer"><span>1 USDC ≈ 1 USD for sizing and participation. Each proposal uses a closed window from one reference pool.</span>
            <span>{fullUtc(replay.start)} · {replay.mode === "fixture" ? "Synthetic data" : "CoinGecko onchain data"}</span></footer>
        </div>
      </div>
    </main>
  </>;
}
