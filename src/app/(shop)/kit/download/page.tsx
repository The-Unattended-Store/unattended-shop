import type { Metadata } from "next";
import Link from "next/link";
import { KIT } from "@/lib/kit";
import { readLicence } from "@/lib/licence";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Download the kit",
  description:
    "The licence link for a kit purchase. The file is checked against the payment before it is sent.",
  path: "/kit/download",
  robots: { index: false, follow: false },
});
export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * The page a licence link opens. It only checks that the key is one of ours;
 * the download itself is checked against Stripe every time (see
 * /api/kit/download).
 */
export default async function KitDownload({ searchParams }: Props) {
  const raw = (await searchParams).key;
  const key = Array.isArray(raw) ? raw[0] : raw;
  const licence = readLicence(key);
  const contact = <a href={`mailto:${SITE.email}`}>{SITE.email}</a>;

  if (!key || !licence || licence.sku !== KIT.id)
    return (
      <div className="policy">
        <h1>This download link is not valid.</h1>
        <p>
          Check that the whole link was copied. If you bought the kit and cannot
          find your link, email {contact} from the address you paid with.
        </p>
      </div>
    );

  return (
    <div className="policy">
      {licence.demo && (
        <p className="draft" role="note">
          Demo link. This downloads a placeholder file, not the kit.
        </p>
      )}
      <h1>{licence.demo ? "Demo download" : KIT.name}</h1>
      <p>
        {licence.demo
          ? "A small zip with one text file in it, so you can see the delivery work end to end."
          : "Your payment is checked each time you download. The same link always gets the latest version."}
      </p>
      <p>
        {/* A plain link, not next/link: this is a file, not a page. */}
        <a
          className="btn solid"
          href={`/api/kit/download?key=${encodeURIComponent(key)}`}
          download
        >
          Download
        </a>
      </p>
      <p>
        <Link href="/kit">About the kit</Link>
      </p>
    </div>
  );
}
