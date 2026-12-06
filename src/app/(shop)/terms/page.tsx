import type { Metadata } from "next";
import Link from "next/link";
import Policy from "@/components/Policy";
import { KIT } from "@/lib/kit";
import { pageByPath } from "@/lib/page-meta";
import { SITE } from "@/lib/site";

export const metadata: Metadata = pageByPath("/terms");

export default function Terms() {
  return (
    <Policy title="Terms of sale" updated="19 November 2026" settled>
      <p>
        These are the terms for buying from {SITE.name}, an online shop based in{" "}
        {SITE.location}. By placing an order you agree to them. They sit
        alongside our pages on <Link href="/shipping">shipping</Link>,{" "}
        <Link href="/returns">returns</Link> and{" "}
        <Link href="/privacy">privacy</Link>, which are part of these terms.{" "}
        {SITE.name} is a small business, not a registered company, and has no
        New Zealand Business Number.
      </p>
      <h2>Your rights come first</h2>
      <p>
        Nothing in these terms takes away rights you have by law. In New Zealand
        that includes the Consumer Guarantees Act 1993 and the Fair Trading Act
        1986; in Australia, the Australian Consumer Law. If anything here
        conflicts with those rights, the law wins.
      </p>
      <h2>Ordering</h2>
      <ul>
        <li>
          Your order is an offer to buy. We accept it when your payment goes
          through and we email you a confirmation.
        </li>
        <li>
          Every item is printed to order. A person checks each order before it
          is printed. We may cancel and fully refund an order we cannot fulfil,
          for example if a garment is out of stock at the printer or the price
          shown was an obvious mistake.
        </li>
        <li>
          You can cancel for a full refund until your order goes to print. Email{" "}
          <a href={`mailto:${SITE.email}`}>{SITE.email}</a> straight away. Once
          printing has started it cannot be stopped.
        </li>
        <li>
          We ship to New Zealand and Australia only. You are responsible for
          giving a correct delivery address.
        </li>
      </ul>
      <h2>Prices and payment</h2>
      <ul>
        <li>
          Prices are in New Zealand dollars. Shipping is shown before you pay.{" "}
          {SITE.name} is not registered for GST, so no GST is added to our
          prices.
        </li>
        <li>
          Payment is taken in full when you order, by Stripe. We never see or
          store your card number.
        </li>
        <li>
          If your card is in another currency, your bank sets the exchange rate
          and any fee.
        </li>
      </ul>
      <h2>Delivery</h2>
      <p>
        Delivery times on this site are estimates, not promises. Our printer
        prints and posts your order directly to you. Ownership and risk pass to
        you when the parcel is delivered. See{" "}
        <Link href="/shipping">shipping</Link> for costs, times and what to do
        if a parcel does not arrive.
      </p>
      <h2>Faults, returns and refunds</h2>
      <p>
        If an item arrives faulty, damaged, misprinted or wrong, we replace it
        or refund it. Because each item is made for the person who ordered it,
        we do not refund or exchange for a change of mind or a wrong size. The
        full detail is on the <Link href="/returns">returns</Link> page. Refunds
        go back to the card you paid with.
      </p>
      <h2>What the products are like</h2>
      <p>
        Product pictures are digital mockups unless marked as photos. Printed
        colours and placement can vary slightly from what your screen shows, and
        garment measurements are approximate. A small variation of this kind is
        not a fault.
      </p>
      <h2>{KIT.name}</h2>
      <p>
        The kit is a digital download, delivered as a licence link. What you may
        do with it is set out in the licence that comes with it. The refund
        terms for the kit are on the <Link href="/returns">returns</Link> page.
      </p>
      <p>
        The kit is software and documentation that you run yourself, and you are
        responsible for how you use it. That includes your own keys and
        accounts, your own security, the AI services you connect it to and what
        they cost, what you sell, and the laws that apply to your business. The
        kit gives agents narrow jobs and stops for a person&rsquo;s approval,
        but no set of rules makes an AI model behave perfectly. Check what it
        does before you rely on it.
      </p>
      <p>
        We do not promise sales, income or any other result. The kit is a
        working example of one way to run a shop, shared for you to learn from
        and adapt. It is not business, legal, tax or security advice. If you are
        building a business on it, we recommend working with an experienced
        engineer and an e-commerce adviser.
      </p>
      <p>
        As far as the law allows, we are not liable for loss that comes from how
        you set up or use the kit. This does not limit any right you have under
        consumer law that cannot be excluded.
      </p>
      <h2>How this shop is run</h2>
      <p>
        {SITE.name} is run day to day by AI agents working to written rules, and
        a person approves what matters: every order before it prints, every
        refund, and every email reply. The chat on this site is an AI. It can
        answer questions and look up an order&rsquo;s status, but it cannot
        change, cancel or refund an order, and nothing it says changes these
        terms. For anything that needs a decision, email us.
      </p>
      <p>
        The AI models these agents use are built and run by other companies. We
        decide what an agent is shown and what it is allowed to do, and we keep
        both narrow. We do not control how those companies build or run their
        models, and their own terms apply to what is sent to them. What we send
        is described on the <Link href="/privacy">privacy</Link> page. We do not
        use your information for advertising.
      </p>
      <h2>Using this site</h2>
      <p>
        Please do not misuse the site: no attempts to break it, overload it, or
        get at other people&rsquo;s information. The designs, words and code on
        this site belong to {SITE.name} and may not be copied for sale.
      </p>
      <h2>Our responsibility to you</h2>
      <p>
        We are responsible for loss you suffer that is a foreseeable result of
        us breaking these terms or the law. Beyond your rights under consumer
        law, we are not responsible for losses that were not foreseeable, or for
        business losses if you buy for a business. If you are buying for a
        business, you agree the Consumer Guarantees Act does not apply.
      </p>
      <h2>Changes and governing law</h2>
      <p>
        We may update these terms. The version on this page when you order is
        the one that applies to that order. These terms are governed by New
        Zealand law, and the New Zealand courts hear any dispute. If you live in
        Australia you keep the protections of Australian consumer law.
      </p>
      <h2>Contact</h2>
      <p>
        Email <a href={`mailto:${SITE.email}`}>{SITE.email}</a>. A person reads
        anything the agents pass on, and we aim to reply within 2 working days.
      </p>
    </Policy>
  );
}
