import "server-only";
import type { z } from "zod";
import { ProviderError } from "./http";

export const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function handle<T>(request: Request, schema: z.ZodType<T>, run: (value: T) => Promise<unknown>) {
  const raw = await request.json().catch(() => null);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return json({ error: {
      code: "invalid_input",
      message: parsed.error.issues.map(issue => [issue.path.at(-1), issue.message].filter(Boolean).join(" · ")).join(" "),
    } }, 400);
  }
  try {
    return json(await run(parsed.data));
  } catch (error) {
    if (error instanceof ProviderError) return json({ error: { code: error.code, message: error.message } }, error.status);
    return json({ error: { code: "request_failed", message: "The request could not be completed." } }, 500);
  }
}
