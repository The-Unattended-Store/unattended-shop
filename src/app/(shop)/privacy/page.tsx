import type { Metadata } from "next";
import Policy from "@/components/Policy";
import VisitChoice from "@/components/VisitChoice";
import { liveActivity } from "@/lib/activity";
import { dashboardOn } from "@/lib/dashboard";
import { getMemberLinkConfig } from "@/lib/email";
import { pageByPath } from "@/lib/page-meta";
import { gaMeasurementId, SITE } from "@/lib/site";

export const metadata: Metadata = pageByPath("/privacy");

export default function Privacy() {
  const live = liveActivity();
  // The same two conditions as the root layout: is anything counting at all?
  const counting =
    Boolean(process.env.VERCEL) && process.env.SITE_ANALYTICS !== "off";
  const google = gaMeasurementId() !== null;
  return (
    <Policy title="Privacy" updated="19 November 2026" settled>
      <p>
        {SITE.name} is a small online shop based in {SITE.location}. This page
        explains what personal information we collect, why, and what you can do
        about it. We follow the New Zealand Privacy Act 2020.
      </p>
      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>When you order:</strong> your name, email, phone number,
          delivery address and what you bought. You enter these on
          Stripe&rsquo;s payment page.
        </li>
        <li>
          <strong>When you pay:</strong> your card details go to Stripe. We
          never see or store your card number.
        </li>
        <li>
          <strong>After you order:</strong> we email you a confirmation, and a
          tracking link when your parcel is posted. These are sent through
          Resend, our email provider.
        </li>
        <li>
          <strong>When you email us or sign up for news:</strong> your email
          address and whatever you write.
        </li>
        <li>
          <strong>Your bag:</strong> saved in your own browser so it is still
          there when you come back. It is not sent to us until you check out.
        </li>
      </ul>
      <p>
        This site does not use advertising trackers
        {google ? "" : " or analytics cookies"}. We count page visits with
        Vercel Web Analytics, which sets no cookies and does not follow you from
        one visit or one site to the next: it tells us which pages are read, the
        site a visitor came from, and their country and kind of device. You can
        switch this off for your browser with &ldquo;Don&rsquo;t count me&rdquo;
        on the notice shown on your first visit; that choice is kept in your own
        browser, and you can change it here at any time.
      </p>
      {google && (
        <p>
          If you press &ldquo;OK&rdquo; on that notice, we also use Google
          Analytics to learn how people find the shop and which pages they read.
          It sets cookies in your browser and sends Google the pages you open
          (without anything after a &ldquo;?&rdquo; in the address), the site
          you came from, and your rough location and kind of device.
          Google&rsquo;s advertising features are switched off. Until you press
          OK it is not loaded at all, and &ldquo;Don&rsquo;t count me&rdquo;
          turns it off again.
        </p>
      )}
      {(counting || live !== "off" || google) && <VisitChoice />}
      {live !== "off" && (
        <p>
          The shop also has a live window, on the home page and the{" "}
          <a href="/log">shop log</a> page, that anyone can read. When you open
          a design&rsquo;s page or put one in your bag, it shows a line such as
          &ldquo;Someone in {live === "city" ? "Auckland, NZ" : "New Zealand"}{" "}
          is looking at &rdquo; that design. The{" "}
          {live === "city" ? "town" : "country"} is worked out by our host from
          your internet address when the page loads. We keep the{" "}
          {live === "city" ? "town and country" : "country"} and the time, and
          nothing else: not the address, not your browser, and nothing that says
          who you are. When an order is paid for, the window says that an order
          came in and what for, never who by or where it is going. Lines are
          deleted after 14 days. &ldquo;Don&rsquo;t count me&rdquo; switches
          this off for your browser as well.
        </p>
      )}
      {dashboardOn() && (
        <>
          <p>
            We also keep our own daily totals: how many pages were opened, how
            many times each design was looked at or put in a bag, and from which
            country. A total is a number for a day. It holds no internet address
            and nothing that says who you are, and &ldquo;Don&rsquo;t count
            me&rdquo; keeps your visits out of it.
          </p>
          <p>
            The <a href="/dashboard">dashboard</a> shows those totals, with the
            number of orders and gross revenue, to anyone who signs up. If you
            sign up we keep your email address and the date, and add the address
            to the kit waiting list: one email when the kit is ready.
            {getMemberLinkConfig() &&
              " We first email you a code and a link to open it, to check the address is yours."}{" "}
            Signing up sets one cookie, so the dashboard stays open on that
            browser for six months. The cookie does not hold your address and is
            not used to count or follow you. To leave, email us and we will
            delete your address.
          </p>
        </>
      )}
      <h2>Why we collect it</h2>
      <p>
        To take payment, send your order, answer your questions, handle returns,
        and meet our tax and record-keeping duties. If you sign up for news, to
        email you when the shop opens or has something new.
      </p>
      <h2>An AI works here</h2>
      <p>
        {SITE.name} is run day to day by AI agents. One reads emails sent to the
        shop and drafts replies; a person reads each draft and sends it. That
        agent can look up whether an order was paid and where it is, but not
        your delivery address or card. Your delivery address goes from Stripe to
        the printer by ordinary code and is not shown to an agent. If you would
        rather deal only with the human, say so in your email.
      </p>
      <p>
        The AI models are built and run by other companies, and their own terms
        and privacy policies apply to what is sent to them. We do not control
        how those companies build or run their models. What we control is what
        an agent is shown and what it may do, and we keep both to what the job
        needs. We do not use your information for advertising.
      </p>
      <p>
        The chat on this site is also an AI. What you type there is sent to our
        AI provider, Anthropic, to be answered. The shop does not keep a copy of
        the conversation; it counts how many messages were sent and nothing
        else. If you ask about an order, the chat can see its status only after
        you give both the order reference and the email address you paid with,
        and it is never shown your delivery address or payment details.{" "}
      </p>
      <h2>Who else sees it</h2>
      <ul>
        <li>Stripe, to process payments.</li>
        <li>
          Printful, our printer, who receive your name, delivery address and
          phone number to print and post your order, and their courier.
        </li>
        <li>
          Supabase, who host the database where we keep a list of orders: your
          email address, name, what you ordered and its status. Not your
          delivery address or card.
        </li>
        <li>
          Our service providers for hosting, email and the AI agent, only as
          needed to run the shop.
        </li>
      </ul>
      <p>
        Some of these companies store information outside New Zealand. We do not
        sell your information to anyone.
      </p>
      <h2>How long we keep it</h2>
      <p>
        Order records are kept for seven years because tax law requires it.
        Emails are kept for as long as they are useful for helping you. Sign-up
        addresses are kept until you unsubscribe.
      </p>
      <h2>Your rights</h2>
      <p>
        You can ask to see the information we hold about you, and ask us to
        correct it. Email <a href={`mailto:${SITE.email}`}>{SITE.email}</a>. If
        you are unhappy with how we handle a request, you can complain to the
        Office of the Privacy Commissioner at{" "}
        <a href="https://www.privacy.org.nz" rel="noopener">
          privacy.org.nz
        </a>
        .
      </p>
    </Policy>
  );
}
