import Link from "next/link";
import {
  CATEGORIES,
  categorySlug,
  isAvailable,
  products,
  type Category,
} from "@/lib/catalog";
import ProductCard from "./ProductCard";

/** The demo shop: the small range on sale, with filter tabs only if there is more than one kind of thing. */
export default function ShopListing({ category }: { category?: Category }) {
  const shown = category
    ? products.filter((product) => product.category === category)
    : products;
  const available = shown.filter(isAvailable);
  const upcoming = shown.filter((product) => !isAvailable(product));
  const tabs: { label: string; href: string; count: number; on: boolean }[] = [
    { label: "All", href: "/shop", count: products.length, on: !category },
    ...CATEGORIES.map((name) => ({
      label: name,
      href: `/shop/${categorySlug(name)}`,
      count: products.filter((product) => product.category === name).length,
      on: name === category,
    })),
  ];
  return (
    <section className="shop" aria-labelledby="shop-title">
      <div className="collection-intro">
        <div>
          <p className="eyebrow">Small range. Printed to order.</p>
          <h1 id="shop-title">{category ?? "The live shop"}</h1>
        </div>
        <p>
          This shop is the working demonstration: every order placed here is
          handled by <Link href="/kit">the harness you can buy</Link>, and shows
          up in <Link href="/log">the shop log</Link>.
        </p>
      </div>
      {CATEGORIES.length > 1 && (
        <nav className="tabs" aria-label="Filter by kind">
          {tabs.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={tab.on ? "page" : undefined}
            >
              {tab.label} <span>{tab.count}</span>
            </Link>
          ))}
        </nav>
      )}
      {available.length > 0 && (
        <section className="drop-section" aria-labelledby="drop-title">
          <div className="row-head">
            <h2 id="drop-title">On sale</h2>
            <span className="count">
              {available.length} {available.length === 1 ? "design" : "designs"}
            </span>
          </div>
          <div className="grid collection-grid">
            {available.map((product, index) => (
              <ProductCard
                key={product.id}
                product={product}
                priority={index < 4}
              />
            ))}
          </div>
        </section>
      )}
      {upcoming.length > 0 && (
        <details
          className="design-archive"
          open={available.length === 0 ? true : undefined}
        >
          <summary>
            <span>
              <span className="eyebrow">Next in the queue</span>
              <strong>{upcoming.length} styles in development</strong>
            </span>
            <span className="archive-toggle" aria-hidden="true">
              +
            </span>
          </summary>
          <p className="hint">
            A look at what might come next. These designs are not on sale yet.
          </p>
          <div className="grid collection-grid">
            {upcoming.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
