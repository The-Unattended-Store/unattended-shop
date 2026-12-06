import { merchantFeed, merchantFeedOn } from "@/lib/merchant-feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The product feed for Google Merchant Center (src/lib/merchant-feed.ts).
 * Like /llms.txt, it is only on offer once ALLOW_INDEXING=true; until then
 * the address answers 404.
 */
export function GET(): Response {
  if (!merchantFeedOn())
    return new Response("Not found.\n", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  return new Response(merchantFeed(), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
