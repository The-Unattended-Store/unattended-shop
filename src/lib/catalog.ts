import { coreProducts, isAvailable, type CoreProduct } from "./core-catalog";
import { allDesigns, DEMO_RANGE, GARMENT_NOUN } from "./designs";

/**
 * This shop's own catalogue: what its pages show about a product. The rules
 * the checkout depends on (prices, options, what is on sale, money, shipping)
 * are in core-catalog.ts and are passed on from here unchanged, so pages can
 * keep reading everything from one place.
 */
export * from "./core-catalog";
export { allDesigns, DEMO_RANGE };

export type Category = "Tees" | "Caps" | "Crewnecks" | "Hoodies" | "Mugs";
export const ALL_CATEGORIES: readonly Category[] = [
  "Tees",
  "Caps",
  "Crewnecks",
  "Hoodies",
  "Mugs",
];

/**
 * Where a product image came from, so the site can label it honestly.
 * - "mockup": a digital garment illustration or generated concept image.
 *   Labelled "Digital mockup" on the site. The print artwork remains the
 *   authority for what is printed.
 * - "photo": a real photograph of the printed sample
 * - "placeholder": a stand-in picture with no product in it. Labelled
 *   "Placeholder image" on the site.
 *
 * `src` is the whole garment (product page). `detail`, when present, is a
 * close-up of the print used on the shop grid so the design reads at
 * thumbnail size; without it the grid uses `src`.
 *
 * To swap an image: drop the new file in public/products/, point `src` at it
 * and set `status` to "photo". Nothing else needs to change.
 */
export type ImageStatus = "mockup" | "photo" | "placeholder";

/** This shop's products: the core, and what its own pages show about a garment or a mug. */
export type Product = CoreProduct & {
  slug: string;
  /** The design's number in the shop's own list of designs. */
  designNo: string;
  subtitle: string;
  category: Category;
  image: {
    src: string;
    detail?: string;
    /** A studio-style concept picture shown in place of `src` when present. */
    studio?: string;
    status: ImageStatus;
    alt: string;
  };
  color: string;
  hex: string;
  description: string;
  spec: {
    garment: string;
    placement: string;
    method: string;
    /** Decoration size in millimetres. */
    widthMm: number;
    heightMm: number;
  };
};

/** The everyday word for a product's garment. */
export const garmentNoun = (p: Pick<Product, "category">) =>
  GARMENT_NOUN[p.category];

/** The designs on the site, as this shop's pages know them. */
export const products = coreProducts as readonly Product[];
export const getProduct = (id: string) => products.find((p) => p.id === id);
/** The designs that can be bought now. */
export const dropOne = products.filter(isAvailable);
/** The categories that have something on the site. */
export const CATEGORIES: readonly Category[] = ALL_CATEGORIES.filter(
  (category) => products.some((product) => product.category === category),
);
/** Something worn. A mug is not, and the pages word it so. */
export const isGarment = (p: Pick<Product, "category">) =>
  p.category !== "Mugs";
/**
 * The same design on other things, in shop order: the mug that carries a
 * tee's artwork, and the other way round. Matched on the
 * design's number.
 */
export const otherFormats = (product: Product) =>
  products.filter(
    (other) => other.designNo === product.designNo && other.id !== product.id,
  );
export const categorySlug = (category: Category) => category.toLowerCase();
export const getProductBySlug = (slug: string) =>
  products.find((p) => p.slug === slug);

export const formatPrint = (p: Product) =>
  `${p.spec.widthMm} × ${p.spec.heightMm} mm`;
