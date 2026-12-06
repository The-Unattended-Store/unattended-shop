// @ts-nocheck: the sample shop as the kit shipped it, frozen.
/**
 * The shop's designs: every product, and which of them are on the site.
 * This is the shop's own data. The rules that use it are in catalog.ts.
 *
 * These are samples. Replace them with your own products. Prices are whole
 * cents and are only ever read on the server.
 */
import type { Product } from "../../src/lib/catalog";

/** The everyday word for each kind of thing this shop sells. */
export const GARMENT_NOUN = {
  Tees: "tee",
  Caps: "cap",
  Crewnecks: "crewneck",
  Hoodies: "hoodie",
  Mugs: "mug",
} as const;

/**
 * What the payment page, search engines and the merchant feed are told about
 * a product, in this shop's own words. The code that builds those reads
 * these and nothing else about it.
 */
const withNote = (design: Product): Product => {
  const noun = GARMENT_NOUN[design.category];
  const worn = design.category !== "Mugs";
  return {
    ...design,
    checkoutNote: `${design.color} ${noun}`,
    listing: {
      slug: design.slug,
      title: `${design.name} ${noun}`,
      description: design.description,
      image: design.image.studio ?? design.image.src,
      titleDetail: design.color,
      summary: `${design.color}; sizes ${design.sizes.join(", ")}`,
      data: { color: design.color, category: design.category },
      feed: {
        // Google's own category, by number: 212 is Shirts & Tops.
        ...(design.category === "Tees" && { google_product_category: "212" }),
        product_type: `${worn ? "Apparel" : "Home & Office"} > ${design.category}`,
        color: design.color,
        // Google asks for these on clothing only.
        ...(worn && { age_group: "adult", gender: "unisex" }),
      },
    },
  };
};

const TEE_SIZES = ["XS", "S", "M", "L", "XL", "2XL", "3XL"] as const;
const CAP_SIZES = ["One size"] as const;
const TEE = "Cotton tee (sample)";
const METHOD = "Digital print, made to order";

/** Every design, on sale or not. Only the ids in DEMO_RANGE are on the site. */
const sampleDesigns: readonly Product[] = [
  {
    id: "sample-one-tee",
    slug: "sample-one",
    designNo: "01",
    name: "Sample One",
    subtitle: "Replace this line",
    category: "Tees",
    availability: "available",
    price: 6900,
    image: {
      src: "/products/sample-one.svg",
      status: "placeholder",
      alt: "Placeholder picture for Sample One, a black tee",
    },
    color: "Black",
    hex: "#191919",
    sizes: TEE_SIZES,
    description:
      "A sample product. Replace the name, the words, the price and the picture with your own.",
    spec: {
      garment: TEE,
      placement: "Centre front",
      method: METHOD,
      widthMm: 260,
      heightMm: 150,
    },
  },
  {
    id: "sample-two-tee",
    slug: "sample-two",
    designNo: "02",
    name: "Sample Two",
    subtitle: "Replace this line",
    category: "Tees",
    availability: "available",
    price: 6900,
    image: {
      src: "/products/sample-two.svg",
      status: "placeholder",
      alt: "Placeholder picture for Sample Two, an army tee",
    },
    color: "Army",
    hex: "#6a6344",
    sizes: TEE_SIZES,
    description:
      "A sample product. Replace the name, the words, the price and the picture with your own.",
    spec: {
      garment: TEE,
      placement: "Centre front",
      method: METHOD,
      widthMm: 105,
      heightMm: 38,
    },
  },
  {
    id: "sample-three-tee",
    slug: "sample-three",
    designNo: "03",
    name: "Sample Three",
    subtitle: "Replace this line",
    category: "Tees",
    availability: "available",
    price: 6900,
    image: {
      src: "/products/sample-three.svg",
      status: "placeholder",
      alt: "Placeholder picture for Sample Three, an ecru tee",
    },
    color: "Ecru",
    hex: "#fffbf2",
    sizes: TEE_SIZES,
    description:
      "A sample product. Replace the name, the words, the price and the picture with your own.",
    spec: {
      garment: TEE,
      placement: "Centre front",
      method: METHOD,
      widthMm: 220,
      heightMm: 270,
    },
  },
  {
    id: "sample-four-tee",
    slug: "sample-four",
    designNo: "04",
    name: "Sample Four",
    subtitle: "Replace this line",
    category: "Tees",
    availability: "available",
    price: 6900,
    image: {
      src: "/products/sample-four.svg",
      status: "placeholder",
      alt: "Placeholder picture for Sample Four, a bone tee",
    },
    color: "Bone",
    hex: "#f3ede4",
    sizes: TEE_SIZES,
    description:
      "A sample product. Replace the name, the words, the price and the picture with your own.",
    spec: {
      garment: TEE,
      placement: "Centre front",
      method: METHOD,
      widthMm: 270,
      heightMm: 180,
    },
  },
  {
    // Held back: in this file, but not in DEMO_RANGE, so it has no page and
    // checkout refuses it.
    id: "sample-cap",
    slug: "sample-cap",
    designNo: "05",
    name: "Sample Cap",
    subtitle: "Not on sale",
    category: "Caps",
    availability: "available",
    price: 4500,
    image: {
      src: "/products/sample-cap.svg",
      status: "placeholder",
      alt: "Placeholder picture for Sample Cap, a forest green cap",
    },
    color: "Forest",
    hex: "#2d4838",
    sizes: CAP_SIZES,
    description:
      "A sample product that is held back. Add its id to DEMO_RANGE to put it on sale.",
    spec: {
      garment: "Cotton cap (sample)",
      placement: "Front panel",
      method: "Embroidery",
      widthMm: 75,
      heightMm: 42,
    },
  },
];

/** Every design, on sale or not. Only the ids in DEMO_RANGE are on the site. */
export const allDesigns: readonly Product[] = sampleDesigns.map(withNote);

/**
 * The range: the designs shown and sold, in shop order. To add a design, add
 * its id here. Nothing outside this list has a page, appears in a listing or
 * can be put through checkout.
 */
export const DEMO_RANGE: readonly string[] = [
  "sample-one-tee",
  "sample-two-tee",
  "sample-three-tee",
  "sample-four-tee",
];
