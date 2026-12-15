"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, Check, LockKeyhole, ScanLine, Settings2, Timer, Waves } from "lucide-react";
import { Exact, fromBase } from "@/lib/hush/amount";
import type { MarketId } from "@/lib/hush/market";
import type { PaperOrder, PaperQuote, Portfolio, Side, SizeGuide } from "@/lib/hush/workspace";
import { api } from "./api-client";
import { fullUtc, number, percent, usd, usdc } from "./format";

export function OrderTicket({ market, portfolio, ready, onFill }: {
  market: MarketId;
  portfolio: Portfolio | null;
  ready: boolean;
  onFill: (receipt: PaperOrder) => void;
}) {
  const [side, setSide] = useState<Side>("buy");
  const [amount, setAmount] = useState("");
  const [all, setAll] = useState(false);
  const [limit, setLimit] = useState("");
  const [impact, setImpact] = useState("0.5");
  const [settings, setSettings] = useState(false);
  const [quote, setQuote] = useState<PaperQuote | null>(null);
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState<"preview" | "order" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<PaperOrder | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [participation, setParticipation] = useState("10");
  const [guide, setGuide] = useState<SizeGuide | null>(null);
  const [guideWaiting, setGuideWaiting] = useState(false);
  const [guideError, setGuideError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const buy = side === "buy";
  const position = portfolio?.positions.find(position => position.market === market);
  const available = buy ? portfolio ? usdc(portfolio.cash) : "—" : number(position?.quantity ?? "0", 8);
  const seconds = quote ? Math.max(0, Math.ceil((quote.expiresAt - now) / 1000)) : 0;
  const outputSymbol = buy ? market : "USDC";
  const inputSymbol = buy ? "USDC" : market;

  useEffect(() => {
    if (!quote) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [quote]);

  function clearQuote() {
    setQuote(null);
    setError(null);
    setReceipt(null);
  }

  function changeSide(next: Side) {
    if (next === side) return;
    setSide(next);
    setAmount("");
    setAll(false);
    setLimit("");
    setGuide(null);
    clearQuote();
  }

  function setBalanceFraction(fraction: number) {
    if (buy && portfolio) {
      setAmount(Exact.min(fromBase(portfolio.cash).times(fraction), "100000").toDecimalPlaces(6, Exact.ROUND_DOWN).toFixed());
      setAll(false);
    } else if (position?.quantity) {
      const quantity = new Exact(position.quantity).times(fraction);
      setAll(fraction === 1);
      setAmount(quantity.toDecimalPlaces(12, Exact.ROUND_DOWN).toFixed());
    }
    clearQuote();
  }

  async function preview(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || inFlight.current) return;
    inFlight.current = true;
    clearQuote();
    setBusy("preview");
    try {
      const result = await api<PaperQuote>("/api/paper/quote", {
        market, side, amount, all: all ? true : undefined, limit: limit || undefined, maxImpact: impact,
      });
      setNow(Date.now());
      setQuote(result);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Quote could not be retrieved.");
    } finally {
      setBusy(null);
      inFlight.current = false;
    }
  }

  async function place() {
    if (!quote || quote.expiresAt <= Date.now() || quote.blocks.length || inFlight.current) return;
    inFlight.current = true;
    setBusy("order");
    setError(null);
    try {
      const order = await api<PaperOrder>("/api/paper/orders", { quoteId: quote.id });
      setReceipt(order);
      setQuote(null);
      setAmount("");
      setAll(false);
      onFill(order);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Paper order could not be placed.");
    } finally {
      setBusy(null);
      inFlight.current = false;
    }
  }

  async function loadGuide() {
    setGuideWaiting(true);
    setGuideError(null);
    setGuide(null);
    try {
      setGuide(await api<SizeGuide>("/api/market/depth", { market, budget: amount || "100000", participation }));
    } catch (failure) {
      setGuideError(failure instanceof Error ? failure.message : "Pool activity is unavailable.");
    } finally {
      setGuideWaiting(false);
    }
  }

  return <aside id="order-ticket" className="order-column" aria-label="Order ticket">
    <section className="panel order-panel" aria-labelledby="order-heading">
      <div className="order-heading">
        <div><h2 id="order-heading">Place order</h2><p>{market} / USDC</p></div>
        <button type="button" className="icon-button" aria-label="Order price and impact settings" aria-expanded={settings} onClick={() => setSettings(value => !value)}>
          <Settings2 size={16} />
        </button>
      </div>
      <form onSubmit={preview}>
        <fieldset disabled={Boolean(busy)}>
          <legend className="sr-only">Paper spot order</legend>
          <div className="segmented side-picker" aria-label="Order side">
            <button type="button" className="buy" aria-pressed={buy} onClick={() => changeSide("buy")}>Buy</button>
            <button type="button" className="sell" aria-pressed={!buy} onClick={() => changeSide("sell")}>Sell</button>
          </div>
          <div className="market-order"><span>Market order</span><span><LockKeyhole size={12} /> Paper</span></div>
          <label className="order-field">You pay
            <span className="amount-field"><input value={amount} inputMode="decimal" placeholder="0.00" required
              onChange={event => { setAmount(event.target.value); setAll(false); clearQuote(); }} />
              <span>{inputSymbol}</span>
            </span>
          </label>
          <div className="order-balance">
            <span>Available</span><b>{available} {inputSymbol}</b>
          </div>
          <div className="quick-sizes" aria-label="Order size quick actions">
            {buy ? [100, 500, 1000].map(value => <button key={value} type="button" onClick={() => {
              setAmount(String(value)); clearQuote();
            }}>{value.toLocaleString("en-US")}</button>)
              : [0.25, 0.5, 0.75].map(value => <button key={value} type="button" disabled={!position?.quantity} onClick={() => setBalanceFraction(value)}>{Math.round(value * 100)}%</button>)}
            <button type="button" disabled={buy ? !portfolio : !position?.quantity} onClick={() => setBalanceFraction(1)}>Max</button>
          </div>
          {settings && <div className="risk-fields">
            <label className="order-field">{buy ? "Maximum buy price" : "Minimum sell price"}
              <span className="amount-field compact-field"><input value={limit} inputMode="decimal" placeholder="Optional"
                onChange={event => { setLimit(event.target.value); clearQuote(); }} /><span>USDC</span></span>
            </label>
            <label className="order-field">Maximum price impact
              <span className="amount-field compact-field"><input value={impact} inputMode="decimal" required
                onChange={event => { setImpact(event.target.value); clearQuote(); }} /><span>%</span></span>
            </label>
          </div>}
          <div className="receive"><ArrowDown size={15} /><div><span>Estimated minimum</span>
            <strong>{quote ? number(quote.minimum, 8) : "—"} <small>{outputSymbol}</small></strong></div></div>
          <button className={`primary ${buy ? "" : "sell-cta"}`} type="submit" disabled={!ready || Boolean(busy)}>
            {busy === "preview" ? "Getting quote…" : quote ? "Refresh quote" : "Review order"} <ArrowRight size={16} />
          </button>
        </fieldset>
      </form>
      <div className="ticket-result">
        {!quote && !receipt && <p className="order-note"><ScanLine size={14} /> Quotes by Jupiter</p>}
        {error && <p role="alert" className="alert">{error}</p>}
        {quote && <div className="quote-preview">
          <div className="quote-heading"><strong>Jupiter quote</strong><span className={seconds ? "quote-timer" : "negative"}><Timer size={13} /> {seconds ? `${seconds}s` : "Expired"}</span></div>
          <dl className="pairs">
            <div><dt>Expected output</dt><dd>{number(quote.expected, 8)} {outputSymbol}</dd></div>
            <div><dt>Worst fill price</dt><dd>{number(quote.worstPrice, 6)} USDC</dd></div>
            <div><dt>Price impact</dt><dd>{number(quote.impact, 4)}%</dd></div>
            <div><dt>Route slippage</dt><dd>{quote.slippageBps} bps</dd></div>
          </dl>
          <p className="route-names">{quote.route.join(" → ")}</p>
          {quote.blocks.map(block => <p className="alert" role="status" key={block}>{block}</p>)}
          <button type="button" className={`primary confirm ${buy ? "" : "sell-cta"}`}
            disabled={!seconds || Boolean(busy) || Boolean(quote.blocks.length)} onClick={() => { void place(); }}>
            {busy === "order" ? "Recording…" : buy ? `Place paper buy` : "Place paper sell"} <ArrowRight size={15} />
          </button>
        </div>}
        {receipt && <div className="receipt" role="status"><Check size={15} /><span>
          Paper {receipt.side} filled · {number(receipt.quantity, 8)} {receipt.market} <Link href="/orders">View orders</Link>
        </span></div>}
      </div>
    </section>

    {buy && <section className="panel liquidity-panel">
      <button type="button" className="liquidity-toggle" aria-expanded={guideOpen} onClick={() => setGuideOpen(value => !value)}>
        <Waves size={17} /> Liquidity sizing <span>{guideOpen ? "−" : "+"}</span>
      </button>
      {guideOpen && <div className="liquidity-content">
        <label className="order-field">Participation cap
          <span className="amount-field compact-field"><input inputMode="decimal" value={participation} onChange={event => {
            setParticipation(event.target.value); setGuide(null);
          }} /><span>%</span></span>
        </label>
        <button type="button" className="secondary" disabled={guideWaiting} onClick={() => { void loadGuide(); }}>
          {guideWaiting ? "Checking activity…" : "Check pool liquidity"}
        </button>
        {guideError && <p className="alert" role="alert">{guideError}</p>}
        {guide && <>
          <p className="order-note">{fullUtc(guide.start)}–{fullUtc(guide.end)}</p>
          <dl className="pairs">
            <div><dt>Observed volume</dt><dd>{usd(guide.observed)}</dd></div>
            <div><dt>Usable volume</dt><dd>{usd(guide.usable)}</dd></div>
            <div><dt>Largest wallet share</dt><dd>{percent(guide.topWalletShare)}</dd></div>
          </dl>
          <p className="route-names">{guide.message} <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">Powered by CoinGecko API</a></p>
          {guide.amount !== "0" && <button type="button" className="secondary" onClick={() => {
            setAmount(fromBase(guide.amount).toFixed()); clearQuote();
          }}>Use {usdc(guide.amount)} USDC</button>}
        </>}
      </div>}
    </section>}
  </aside>;
}
