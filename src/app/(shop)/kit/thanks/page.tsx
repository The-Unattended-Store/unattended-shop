import type { Metadata } from "next";
import Link from "next/link";
import { resolveThanks } from "@/lib/delivery";
import { downloadPath } from "@/lib/licence";
import { pageMetadata } from "@/lib/seo";
import { SITE, siteUrl } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Your kit",
  description:
    "The page after a kit payment, shown only once the payment is confirmed. A test payment is not a sale.",
  path: "/kit/thanks",
  robots: { index: false, follow: false },
});
export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * Where a buyer lands after paying. The server asks Stripe whether the
 * session is paid before showing anything; the address alone proves nothing.
 */
export default async function KitThanks({ searchParams }: Props) {
  const result = await resolveThanks(await searchParams);
  const contact = <a href={`mailto:${SITE.email}`}>{SITE.email}</a>;

  if (result.state === "ready") {
    const path = downloadPath(result.key);
    return (
      <div className="policy">
        {result.demo && (
          <p className="draft" role="note">
            Demo purchase. No payment was taken. The file below is a
            placeholder, not the kit.
          </p>
        )}
        <h1>
          {result.demo ? "Demo complete." : "Paid."} Nobody had to do anything.
        </h1>
        <p>
          This is your licence link. Keep it: the same link downloads the latest
          version whenever the kit is updated.
        </p>
        <p className="licence">
          <code>{`${siteUrl()}${path}`}</code>
        </p>
        <p>
          <Link className="btn solid" href={path}>
            Go to your download
          </Link>
        </p>
        {!result.demo && (
          <p>
            Stripe is emailing your receipt. Save this page or the link above
            before you close the tab. Lost it? Email {contact} from the address
            you paid with.
          </p>
        )}
      </div>
    );
  }

  if (result.state === "unpaid")
    return (
      <div className="policy">
        <h1>Payment not confirmed yet.</h1>
        <p>
          Stripe has not told us this payment is complete. If you have just
          paid, wait a few seconds and reload this page. Nothing has been lost.
        </p>
        <p>Still stuck? Email {contact}.</p>
      </div>
    );

  if (result.state === "unavailable")
    return (
      <div className="policy">
        <h1>We could not check your payment just now.</h1>
        <p>
          Your payment is safe. Reload this page in a minute and your licence
          link will be here. If it is not, email {contact}.
        </p>
      </div>
    );

  return (
    <div className="policy">
      <h1>Nothing to show here.</h1>
      <p>
        This page shows a licence link straight after a purchase. If you bought
        the kit and lost your link, email {contact}.
      </p>
      <Link className="btn" href="/kit">
        About the kit
      </Link>
    </div>
  );
}
