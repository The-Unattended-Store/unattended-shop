import type { Metadata } from "next";
import Link from "next/link";
import ClearBag from "@/components/ClearBag";
import { getSendConfig } from "@/lib/email";
import { orderReference, showReference } from "@/lib/order-ref";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";
import { isSessionId } from "@/lib/stripe";

const NOINDEX = { index: false, follow: false } as const;

export const metadata: Metadata = pageMetadata({
  title: "Order received",
  description:
    "Your order has been received. A demo or test payment is not a sale, and this page is not indexed.",
  path: "/checkout/success",
  robots: NOINDEX,
});

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function CheckoutSuccess({ searchParams }: Props) {
  const session = (await searchParams).session_id;
  // Shown so the customer has something to quote. It proves nothing by itself.
  const reference = isSessionId(session)
    ? showReference(orderReference(session))
    : null;
  const emailed = getSendConfig("order-confirmation") !== null;
  return (
    <div className="policy">
      <ClearBag />
      <h1>Order received. Nobody had to type it in.</h1>
      <p>
        Thanks.{" "}
        {emailed
          ? "A confirmation is on its way to your email."
          : "Stripe is emailing your receipt now."}{" "}
        Your order has gone to our printer by code, as a draft. A human confirms
        it, then it is printed to order and posted to you. Allow roughly two to
        three weeks.
      </p>
      {reference && (
        <p>
          Your order reference is <strong>{reference}</strong>. Keep it: you
          will need it, with the email address you paid with, to ask about this
          order.
        </p>
      )}
      <p>
        This order is being handled by the harness that runs this shop. It is
        the same one you can buy: <Link href="/kit">see the kit</Link>, or watch
        it work in <Link href="/log">the shop log</Link>.
      </p>
      <p>
        Anything wrong? Email <a href={`mailto:${SITE.email}`}>{SITE.email}</a>{" "}
        and quote the email address you paid with.
      </p>
      <Link className="btn" href="/">
        Back to the shop
      </Link>
    </div>
  );
}
