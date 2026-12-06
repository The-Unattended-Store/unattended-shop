import { authoriseDownload } from "@/lib/delivery";
import { json } from "@/lib/http";
import { DEMO_KIT_FILE, getKitFileConfig, KIT } from "@/lib/kit";
import { clientKey, downloadLimiter } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const attachment = (name: string, extra: Record<string, string> = {}) => ({
  "Content-Type": "application/zip",
  "Content-Disposition": `attachment; filename="${name}"`,
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex",
  ...extra,
});

/**
 * Hands over the kit file for a licence key.
 *
 * A demo key gets the placeholder file and nothing else. A real key is
 * checked with Stripe on every download (paid, not refunded) before the file
 * is fetched from private storage and passed on. The storage address and its
 * token never reach the browser.
 */
export async function GET(request: Request): Promise<Response> {
  const limit = downloadLimiter.check(clientKey(request.headers));
  if (!limit.ok)
    return json({ error: "Too many tries. Wait a minute." }, 429, {
      "Retry-After": String(limit.retryAfterSeconds),
    });
  const key = new URL(request.url).searchParams.get("key");
  let decision;
  try {
    decision = await authoriseDownload(key);
  } catch {
    return json({ error: "The download is unavailable right now." }, 500);
  }
  if (!decision.ok) return json({ error: decision.message }, decision.status);
  if (decision.demo)
    return new Response(Buffer.from(DEMO_KIT_FILE.base64, "base64"), {
      headers: attachment(DEMO_KIT_FILE.name),
    });

  const file = getKitFileConfig();
  if (!file)
    return json(
      {
        error:
          "Your purchase is confirmed, but the kit file is not available yet. Email us and we will send it.",
      },
      503,
    );
  let upstream: Response;
  try {
    upstream = await fetch(file.url, {
      headers: file.token ? { Authorization: `Bearer ${file.token}` } : {},
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    upstream = new Response(null, { status: 502 });
  }
  if (!upstream.ok || !upstream.body) {
    console.error(`[download] storage answered ${upstream.status}`);
    return json(
      {
        error:
          "Your purchase is confirmed, but the file could not be fetched just now. Try again in a minute.",
      },
      503,
    );
  }
  const name =
    /^[\w.-]+\.zip$/.exec(
      new URL(file.url).pathname.split("/").pop() ?? "",
    )?.[0] ?? `${KIT.id}.zip`;
  const length = upstream.headers.get("content-length");
  return new Response(upstream.body, {
    headers: attachment(name, length ? { "Content-Length": length } : {}),
  });
}
