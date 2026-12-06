import type { Metadata } from "next";
import Link from "next/link";
import Hero from "@/components/Hero";
import HoldingPage from "@/components/HoldingPage";
import ProductCard from "@/components/ProductCard";
import ShopFrame from "@/components/ShopFrame";
import { products } from "@/lib/catalog";
import { pageByPath } from "@/lib/page-meta";
import { holdingMode, SITE, siteUrl } from "@/lib/site";

export const metadata: Metadata = pageByPath("/");

const organisation = {
  "@context": "https://schema.org",
  "@type": "OnlineStore",
  name: SITE.name,
  url: siteUrl(),
  email: SITE.email,
  description: SITE.description,
};

/** The sample homepage: the sign and the shop log, the range, and how the shop is run. */
export default function Home() {
  if (holdingMode()) return <HoldingPage />;
  return (
    <ShopFrame>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(organisation).replace(/</g, "\\u003c"),
        }}
      />
      <Hero />

      <section id="shop" aria-labelledby="shop-title">
        <div className="row-head">
          <h2 id="shop-title">The shop</h2>
          <Link href="/shop">See everything →</Link>
        </div>
        <div className="grid">
          {products.map((product, index) => (
            <ProductCard
              key={product.id}
              product={product}
              priority={index < 2}
            />
          ))}
        </div>
        <p className="more">
          <span>
            {products.length} sample products. Every order is handled by the
            harness, and shows up in the log.
          </span>
        </p>
      </section>

      <section id="how" aria-labelledby="how-title">
        <h2 id="how-title">How it runs</h2>
        <div className="prose">
          <p>
            {SITE.name} is a real shop with almost nobody in it. Agents sort the
            email, write the log, count the numbers and propose changes. Plain
            code delivers what is bought.
          </p>
          <p>
            One human approves. Nothing is sent, published, refunded or paid for
            until that person makes the last click. The log says so each time it
            had to ask.
          </p>
        </div>
        <p className="more">
          <Link className="btn" href="/kit#jobs-title">
            See the jobs
          </Link>
        </p>
      </section>
    </ShopFrame>
  );
}
