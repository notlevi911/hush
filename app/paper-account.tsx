"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Portfolio } from "@/lib/hush/workspace";
import { api } from "./api-client";

type AccountState = { portfolio: Portfolio | null; error: string | null; refresh: () => void };
const Account = createContext<AccountState>({ portfolio: null, error: null, refresh: () => {} });

export function PaperAccountProvider({ children }: { children: ReactNode }) {
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(revision => revision + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    void api<Portfolio>("/api/paper/portfolio", undefined, controller.signal).then(value => {
      if (!controller.signal.aborted) { setPortfolio(value); setError(null); }
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Paper account unavailable.");
    });
    return () => controller.abort();
  }, [revision]);

  return <Account.Provider value={{ portfolio, error, refresh }}>{children}</Account.Provider>;
}

export const usePaperAccount = () => useContext(Account);
