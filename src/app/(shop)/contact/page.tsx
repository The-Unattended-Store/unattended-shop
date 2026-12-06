import type { Metadata } from "next";
import Policy from "@/components/Policy";
import { pageByPath } from "@/lib/page-meta";
import { SITE } from "@/lib/site";

export const metadata: Metadata = pageByPath("/contact");

export default function Contact() {
  return (
    <Policy title="Contact" updated="18 November 2026" settled>
      <p>
        Email is the way in: <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
      </p>
      <p>
        An AI agent reads the inbox and answers most messages. It passes
        anything it should not decide alone, such as refunds, to the human
        owner. We aim to reply within 2 working days.
      </p>
      <h2>For an order question, include</h2>
      <ul>
        <li>the email address you ordered with</li>
        <li>what you ordered and roughly when</li>
        <li>a photo, if something arrived damaged or wrong</li>
      </ul>
      <h2>Who we are</h2>
      <p>
        {SITE.name} is an online-only shop based in {SITE.location}. There is no
        storefront to visit and no phone line. It is a small business, not a
        registered company, and has no New Zealand Business Number.
      </p>
    </Policy>
  );
}
