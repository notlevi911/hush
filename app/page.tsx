import { DEFAULT_TICKET } from "@/lib/hush/ticket";
import { fixtureResult } from "@/lib/providers/desk";
import { envKey } from "@/lib/providers/http";
import { Desk } from "./desk";

export const dynamic = "force-dynamic";

export default function Home() {
  return <Desk initial={fixtureResult(DEFAULT_TICKET)} availability={{
    coinGecko: Boolean(envKey("COINGECKO_API_KEY")), jupiter: Boolean(envKey("JUPITER_API_KEY")),
  }} />;
}
