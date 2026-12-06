import type { Metadata } from "next";
import Link from "next/link";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Checkout cancelled",
  description:
    "Checkout was cancelled and nothing was charged. The bag is still saved if you want to come back.",
  path: "/checkout/cancelled",
  robots: { index: false, follow: false },
});

export default function CheckoutCancelled() {
  return (
    <div className="policy">
      <h1>Checkout cancelled. Nothing was charged.</h1>
      <p>Your bag is still saved if you change your mind.</p>
      <Link className="btn" href="/#shop">
        Back to the shop
      </Link>
    </div>
  );
}
