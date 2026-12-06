import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import AddToBag from "@/components/AddToBag";
import ProductCard from "@/components/ProductCard";
import ProductGallery from "@/components/ProductGallery";
import { productImageSrc } from "@/lib/product-presentation";
import {
  categorySlug,
  formatMoney,
  formatPrint,
  garmentNoun,
  getProductBySlug,
  isAvailable,
  isGarment,
  otherFormats,
  products,
  COUNTRIES,
  CURRENCY,
  SHIPPING,
  shortCountry,
} from "@/lib/catalog";
import { breadcrumbLd, ldJson, pageMetadata, productLd } from "@/lib/seo";
import { holdingMode } from "@/lib/site";
import { commerceMode } from "@/lib/stripe";

type ProductPageProps = { params: Promise<{ slug: string }> };

// Only catalogue slugs exist; anything else is a 404 without rendering on demand.
export const dynamicParams = false;

export function generateStaticParams() {
  return products.map((product) => ({ slug: product.slug }));
}

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = getProductBySlug(slug);
  if (!product) return {};
  const title = `${product.name} ${garmentNoun(product)}`;
  return pageMetadata({
    title,
    description: product.description,
    path: `/products/${product.slug}`,
    image: { url: productImageSrc(product), alt: product.image.alt },
  });
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { slug } = await params;
  const product = getProductBySlug(slug);
  if (!product || holdingMode()) notFound();
  const kind = garmentNoun(product);
  const onSale = isAvailable(product);
  const garment = isGarment(product);
  // The same design on a mug or a tee.
  const also = otherFormats(product);
  // Next and previous run through the whole range in shop order, and wrap.
  const index = products.indexOf(product);
  const previous = products[(index - 1 + products.length) % products.length];
  const next = products[(index + 1) % products.length];
  const sameCategory = products.filter(
    (other) => other.category === product.category && other !== product,
  );
  // Start from the designs after this one so related picks vary by page.
  const start = sameCategory.findIndex(
    (other) => products.indexOf(other) > index,
  );
  const related = [
    ...sameCategory.slice(Math.max(start, 0)),
    ...sameCategory.slice(0, Math.max(start, 0)),
  ].slice(0, 4);
  const crumbs = breadcrumbLd([
    { name: "Shop", path: "/shop" },
    {
      name: product.category,
      path: `/shop/${categorySlug(product.category)}`,
    },
    { name: product.name, path: `/products/${product.slug}` },
  ]);
  const specs: [string, string][] = [
    [garment ? "Garment" : "Item", product.spec.garment],
    ["Colour", product.color],
    [
      product.spec.method === "Embroidery" ? "Embroidery" : "Print",
      formatPrint(product),
    ],
    ["Placement", product.spec.placement],
    ["Method", product.spec.method],
    ["Design", `No. ${product.designNo}`],
  ];
  return (
    <div className="product">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: ldJson(productLd(product)),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: ldJson(crumbs) }}
      />
      <p className="crumbs">
        <Link href="/shop">← All designs</Link> /{" "}
        <Link href={`/shop/${categorySlug(product.category)}`}>
          {product.category}
        </Link>{" "}
        / {product.name}
      </p>
      <div className="product-grid">
        <ProductGallery key={product.slug} product={product} />
        <div className="product-info">
          <p className="product-edition">
            {onSale ? "Drop 001" : "Next in the queue"} / Design{" "}
            {product.designNo}
          </p>
          <h1>{product.name}</h1>
          <p className="sub">{product.subtitle}</p>
          {onSale ? (
            <p className="price big">
              {formatMoney(product.price)} {CURRENCY}
            </p>
          ) : (
            <p className="soon big">Coming soon</p>
          )}
          <p>{product.description}</p>
          {onSale ? (
            <AddToBag product={product} />
          ) : (
            <div className="soon-box">
              <p>This design is not on sale yet.</p>
              <a className="btn solid" href="#signup">
                Tell me when it&rsquo;s out
              </a>
            </div>
          )}
          {also.length > 0 && (
            <div className="also">
              <p>Want this design on something else?</p>
              <div className="also-links">
                {also.map((other) => (
                  <Link
                    key={other.id}
                    className="btn"
                    href={`/products/${other.slug}`}
                  >
                    {garmentNoun(other).replace(/^./, (c) => c.toUpperCase())}
                    {isAvailable(other)
                      ? ` · ${formatMoney(other.price)}`
                      : " · coming soon"}{" "}
                    →
                  </Link>
                ))}
              </div>
            </div>
          )}
          <dl className="specs">
            {specs.map(([term, value]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="hint">
            Printed to order: allow roughly two to three weeks. Shipping:{" "}
            {COUNTRIES.map(
              (code) =>
                `${shortCountry(code)} from ${formatMoney(SHIPPING[code].amount)}`,
            ).join(", ")}
            . See <Link href="/shipping">shipping</Link> and{" "}
            <Link href="/returns">returns</Link>. Your order is handled by{" "}
            <Link href="/kit">the harness you can buy</Link>.
            {product.image.status !== "photo" &&
              ` ${garment ? "Garment" : "Item"} and print details are proposed until the first samples are approved.`}
          </p>
        </div>
      </div>
      <nav className="pager" aria-label="More designs">
        <Link href={`/products/${previous.slug}`} rel="prev">
          <span>← Previous</span>
          <b>{previous.name}</b>
        </Link>
        <Link href="/shop">All designs</Link>
        <Link href={`/products/${next.slug}`} rel="next">
          <span>Next →</span>
          <b>{next.name}</b>
        </Link>
      </nav>
      {related.length > 0 && (
        <section aria-labelledby="related-title">
          <div className="row-head">
            <h2 id="related-title">More {product.category.toLowerCase()}</h2>
            <Link href={`/shop/${categorySlug(product.category)}`}>
              See all {product.category.toLowerCase()} →
            </Link>
          </div>
          <div className="grid">
            {related.map((other) => (
              <ProductCard key={other.id} product={other} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
