"use client";

import { useEffect, useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { Exact } from "@/lib/hush/amount";
import { evaluateQuote, quoteExpired, type QuoteAttempt } from "@/lib/hush/quotes";
import type { QuotesResponse } from "@/lib/hush/responses";
import { fullUtc, instantUtc, number, reasonText, usdc } from "./format";

function QuoteRow({ label, attempt, result, now }: { label: string; attempt: QuoteAttempt; result: QuotesResponse; now: number }) {
  const synthetic = result.mode === "fixture";
  const checks = evaluateQuote(attempt, result.units, result.ceiling, now, synthetic);
  const expired = Boolean(attempt.quote && !synthetic && quoteExpired(attempt.quote, now));
  const active = expired ? null : attempt.quote;
  const route = active?.route.map(hop => hop.venue).join(" → ");
  const status = expired ? "Expired" : checks.status === "pass" ? "Pass" : checks.status === "fail" || checks.impactPass === false ? "Fails limits"
    : attempt.amount === "0" ? "Skipped" : "Unavailable";
  const labelCheck = (passed: boolean | null) => passed === null ? "unavailable" : passed ? "pass" : "fail";
  return <tr>
    <th scope="row">{label}<span className="quote-detail">{active ? instantUtc(active.fetchedAt) : ""}</span></th>
    <td>{usdc(attempt.amount)}</td>
    <td>{active ? `${number(new Exact(active.impact).abs().toString(), 4)}%` : "—"}</td>
    <td>{checks.effectivePrice ? `$${number(checks.effectivePrice, 6)}` : "—"}<span className="quote-detail">
      {checks.minimumDisplay && `min. ${number(checks.minimumDisplay, 8)} ${result.market}`}</span></td>
    <td>{route ?? "—"}{active?.route.map(({ pool }, index) =>
      !synthetic && pool !== result.referencePool
        ? <a key={`${pool}-${index}`} className="quote-detail" href={`https://explorer.solana.com/address/${pool}`}
          target="_blank" rel="noreferrer">Other venue or pool <ExternalLink size={11} /></a>
        : null)}</td>
    <td><span className={`tag ${checks.status}`}>{status}</span>
      {active && <span className="quote-detail">Impact {labelCheck(checks.impactPass)} · Price {labelCheck(checks.pricePass)}</span>}
      {attempt.issue && <span className="quote-detail">{attempt.issue.message}</span>}
      {attempt.amount === "0" && label === "Adaptive candidate" && <span className="quote-detail">{reasonText[result.adaptiveReason]}</span>}
    </td>
  </tr>;
}

export function QuoteView({ result, loading, error, refresh }: {
  result: QuotesResponse | null; loading: boolean; error: string | null; refresh: () => void;
}) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!result || result.mode === "fixture") return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [result]);
  const current = Math.max(now, result?.provenance.fetchedAt ? Date.parse(result.provenance.fetchedAt) : 0);
  const suggested = result && result.adaptiveReason !== "stale_window" && result.adaptive.find(attempt =>
    evaluateQuote(attempt, result.units, result.ceiling, current, result.mode === "fixture").status === "pass");
  const hasBlockingIssue = result?.issues.some(issue => issue.code === "stale_window" || issue.code === "unit_basis_unknown");
  const history = result && [result.full, result.fixed, ...result.adaptive];
  const individualIssues = history?.some(attempt => attempt.issue);
  const impacts = history?.slice(0, 3).map(attempt => attempt.quote && !quoteExpired(attempt.quote, current)
    ? new Exact(attempt.quote.impact).abs() : null);
  const smallerSlices = impacts?.length === 3 && impacts.every(impact => impact !== null)
    && impacts[0]!.gt(impacts[1]!) && impacts[0]!.gt(impacts[2]!);

  return <section className="card quote-panel" id="quotes" aria-labelledby="quotes-heading" tabIndex={-1}>
    <div className="panel-heading"><div><h2 id="quotes-heading">Route comparison</h2>
      <p>{result?.provenance.label ?? "Three read-only size checks"}</p></div>
      <button type="button" className="secondary small-button" disabled={loading} onClick={refresh}><RefreshCw size={14} /> Refresh</button>
    </div>
    <div className="quote-body">
      {loading && <p className="status-message" role="status">Checking routes and the latest sizing inputs…</p>}
      {error && <p className="status-message issue" role="alert">{error}</p>}
      {!loading && !error && !result && <p className="status-message">Check current quotes to compare the three ticket sizes.</p>}
      {result && !loading && <>
        <div className="quote-basis">
          <span>{result.mode === "fixture" ? "Fixture" : "Latest window"} closed {fullUtc(result.basisAt)}</span>
          <span>Ceiling {result.ceiling ? `$${number(result.ceiling, 6)} / ${result.market}` : "unavailable"}</span>
          {result.ceilingKind === "relative" && <span>Open anchor {result.anchor ? `$${number(result.anchor, 6)} × 1.01` : "unavailable"}</span>}
          {result.ceilingKind === "explicit" && <span>Ticket ceiling</span>}
          <span>{result.slippageBps} bps slippage · {result.impactLimit}% impact limit</span>
          {result.mode === "live" && <span>JupiterZ RFQ excluded to keep slippage comparable</span>}
        </div>
        {result.units && <p className="note">{result.units.note} Multiplier {result.units.multiplier}.</p>}
        {result.issues.map(issue => <p key={`${issue.code}-${issue.message}`} className="status-message issue">{issue.message}</p>)}
        <div className="table-scroll"><table className="quote-table">
          <thead><tr><th scope="col">Option</th><th scope="col">Size (USDC)</th><th scope="col">Abs. impact</th>
            <th scope="col">Worst price</th><th scope="col">Route</th><th scope="col">Checks</th></tr></thead>
          <tbody><QuoteRow label="Full budget" result={result} attempt={result.full} now={current} />
            <QuoteRow label="Fixed slice" result={result} attempt={result.fixed} now={current} />
            {result.adaptive.map((attempt, i) => <QuoteRow key={`${i}-${attempt.amount}`} label={i ? `Adaptive retry ${i}` : "Adaptive candidate"}
              result={result} attempt={attempt} now={current} />)}
          </tbody>
        </table></div>
        {smallerSlices && <p className="note">Both slices showed lower quoted impact than the full budget in this snapshot.</p>}
        <p className="suggestion" role="status">
          {suggested && !hasBlockingIssue ? <><strong>{usdc(suggested.amount)} USDC</strong> {result.mode === "fixture" ? "sample passing size" : "suggested paper size"}.</>
            : individualIssues || hasBlockingIssue ? "A passing adaptive size is unavailable for this comparison."
            : "No adaptive size currently passes both checks."}
        </p>
      </>}
    </div>
  </section>;
}
