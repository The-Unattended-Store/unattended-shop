import Image from "next/image";
import type { Product } from "@/lib/catalog";
import { hasStudioImage, productImageSrc } from "@/lib/product-presentation";

// A mockup is not labelled on the picture itself: the product page says so
// under the picture, and so do the terms. A placeholder still is.
const STATUS_LABEL = {
  mockup: null,
  photo: null,
  placeholder: "Placeholder image",
} as const;

/** A clear product view. */
export default function ProductImage({
  product,
  sizes,
  priority = false,
  view = "full",
}: {
  product: Product;
  sizes: string;
  priority?: boolean;
  /** "detail" shows the close-up of the print when the product has one. */
  view?: "full" | "detail";
}) {
  const label = STATUS_LABEL[product.image.status];
  return (
    <span
      className={`ph${hasStudioImage(product) && view === "full" ? " ph-studio" : ""}`}
    >
      <Image
        src={productImageSrc(product, view)}
        alt={
          view === "detail"
            ? `${product.spec.method === "Embroidery" ? "Embroidery" : "Print"} artwork detail for ${product.name}`
            : product.image.alt
        }
        fill
        sizes={sizes}
        preload={priority}
      />
      {label && <span className="ph-label">{label}</span>}
    </span>
  );
}
