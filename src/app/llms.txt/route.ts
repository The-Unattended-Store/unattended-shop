import { llmsText } from "@/lib/seo";
import { indexingAllowed } from "@/lib/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The shop in plain words for AI assistants (src/lib/seo.ts). Like the
 * sitemap's welcome, it is only on offer once ALLOW_INDEXING=true; until
 * then the address answers 404, the same as any page that is not there.
 */
export function GET(): Response {
  if (!indexingAllowed())
    return new Response("Not found.\n", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  return new Response(llmsText(), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
