import type { Metadata } from "next";
import Link from "next/link";
import Policy from "@/components/Policy";
import { pageByPath } from "@/lib/page-meta";
import { SITE } from "@/lib/site";

export const metadata: Metadata = pageByPath("/returns");

export default function Returns() {
  return (
    <Policy title="Returns and refunds" updated="18 November 2026" settled>
      <h2>If it is faulty or not what you ordered</h2>
      <p>
        If your order arrives faulty, damaged, misprinted or wrong, email{" "}
        <a href={`mailto:${SITE.email}`}>{SITE.email}</a> with a photo. We will
        replace it or refund you, your choice. You do not pay to put it right.
      </p>
      <p>
        This is on top of your legal rights, not instead of them. In New
        Zealand, the Consumer Guarantees Act says goods must be of acceptable
        quality and match their description. In Australia, the Australian
        Consumer Law gives you similar guarantees. Nothing on this page limits
        those rights.
      </p>
      <h2>If you changed your mind or it does not fit</h2>
      <p>
        Every tee is printed for the person who ordered it, and our printer
        takes nothing back. So we cannot offer a refund or an exchange because
        you changed your mind or chose the wrong size. Please check the
        measurements before you order, and ask if you are between sizes.
      </p>
      <p>
        If something has gone wrong that is not a fault and not your doing,
        email us anyway. A person reads every message.
      </p>
      <h2>Sizing</h2>
      <p>
        Garment measurements will be listed on each product page once the first
        sample is measured. If you are between sizes, ask before you order.
      </p>
      <h2>The kit</h2>
      <p>
        The kit is a download. If it is not what you expected, email us within
        14 days of buying it and we will refund you in full, no questions asked.
        A refund closes your download link.
      </p>
      <h2>How to tell us</h2>
      <p>
        Email <a href={`mailto:${SITE.email}`}>{SITE.email}</a> with the email
        address you ordered with, what is wrong, and a photo if it is a tee. You
        do not need to post anything back unless we ask.
      </p>
      <p>
        The tees these rules cover are in the <Link href="/shop">shop</Link>.
      </p>
    </Policy>
  );
}
