import type { MetadataRoute } from "next";
import { CATEGORIES, categorySlug, products } from "@/lib/catalog";
import { shopLog } from "@/lib/shop-log";
import { holdingMode, siteUrl } from "@/lib/site";

/** The day the page's copy was last settled, as YYYY-MM-DD. */
const DAY = {
  home: "2026-11-19",
  kit: "2026-11-19",
  story: "2026-11-19",
  catalogue: "2026-11-17",
  shipping: "2026-11-18",
  returns: "2026-11-18",
  terms: "2026-11-19",
  privacy: "2026-11-19",
  contact: "2026-11-18",
} as const;

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  const logDay = shopLog[0]?.at ?? DAY.home;
  const pages: [string, string][] = holdingMode()
    ? [
        ["", DAY.home],
        ["/privacy", DAY.privacy],
        ["/contact", DAY.contact],
      ]
    : [
        ["", DAY.home],
        ["/kit", DAY.kit],
        ["/story", DAY.story],
        ["/log", logDay],
        ["/shop", DAY.catalogue],
        ...CATEGORIES.map(
          (category) =>
            [`/shop/${categorySlug(category)}`, DAY.catalogue] as [
              string,
              string,
            ],
        ),
        ...products.map(
          (product) =>
            [`/products/${product.slug}`, DAY.catalogue] as [string, string],
        ),
        ["/shipping", DAY.shipping],
        ["/returns", DAY.returns],
        ["/terms", DAY.terms],
        ["/privacy", DAY.privacy],
        ["/contact", DAY.contact],
      ];
  return pages.map(([path, lastModified]) => ({
    url: `${base}${path}`,
    lastModified,
  }));
}
