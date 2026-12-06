import type { MetadataRoute } from "next";
import { robotsRules } from "@/lib/seo";

/** Crawlers are turned away until ALLOW_INDEXING=true. The rules are in src/lib/seo.ts. */
export default function robots(): MetadataRoute.Robots {
  return robotsRules();
}
