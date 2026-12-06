import type { Product } from "./catalog";

/** Whether a design has a studio-style concept picture. Never a sample-photo claim. */
export function hasStudioImage(product: Pick<Product, "image">) {
  return Boolean(product.image.studio);
}

/** The picture to show: the studio concept if there is one, else the mockup. */
export function productImageSrc(
  product: Pick<Product, "image">,
  view: "full" | "detail" = "full",
) {
  return view === "detail"
    ? (product.image.detail ?? product.image.src)
    : (product.image.studio ?? product.image.src);
}
