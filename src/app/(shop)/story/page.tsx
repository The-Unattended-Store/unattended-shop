import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import DotText from "@/components/DotText";
import { logPageName } from "@/lib/activity";
import { pageByPath } from "@/lib/page-meta";
import { holdingMode, SITE } from "@/lib/site";

export const metadata: Metadata = pageByPath("/story");

const BELIEFS = [
  {
    title: "Small jobs beat one clever agent",
    text: "An agent that can do anything will eventually do the wrong thing. Each job here has one task, a short list of what it may use, and a point where it must stop.",
  },
  {
    title: "A person makes the last click",
    text: "Nothing is sent, published, refunded or paid for until a human approves it. That is slower. It is also why a mistake stays a draft.",
  },
  {
    title: "Nothing is made up",
    text: "The log, the live window and the dashboard show what really happened. A quiet day looks quiet. A test payment is never called a sale.",
  },
  {
    title: "Show the work",
    text: "The shop is built in public, including the parts that are not finished. If the harness cannot run this shop, it has no business running yours.",
  },
];

// Each line is something that happened, with the day it happened.
// These are sample lines: replace them with your own shop's history.
const JOURNEY = [
  {
    when: "Day one",
    title: "Sample entry: the shop gets its name",
    text: "Replace this with what happened on the day your shop was named.",
  },
  {
    when: "Day two",
    title: "Sample entry: the first products",
    text: "Replace this with the first thing you decided to sell, and why.",
  },
];

// Sample lines: replace them with what is true of your shop today.
const NOT_YET = [
  "Sample line: the pictures are drawn placeholders, not photographs.",
  "Sample line: checkout is in demo mode. No real money has been taken.",
];

export default function StoryPage() {
  if (holdingMode()) notFound();
  return (
    <div className="story">
      <header className="kit-head kit-hero">
        <DotText
          className="sign"
          text="THE STORY"
          scale={2}
          pad={2}
          label="The story, in lit dots"
        />
        <h1>A real shop with almost nobody in it.</h1>
        <p className="lede">
          {SITE.name} is a sample shop. The more interesting thing is who does
          the work: a handful of narrow AI jobs, some plain code, and one person
          who approves.
        </p>
      </header>

      <section aria-labelledby="why-title">
        <h2 id="why-title">Why it exists</h2>
        <div className="prose">
          <p>
            Everyone says agents will run businesses. Very few will show you one
            doing it in the open, with a record of what went wrong. So this shop
            is the experiment: small enough to understand, real enough to break.
          </p>
          <p>
            The <Link href="/shop">tees</Link> are the excuse. They give the
            agents something true to do: answer email, hand orders to a printer,
            count the numbers, write the log. What the shop really makes is the
            harness that keeps those jobs narrow and safe, and that harness is
            what becomes <Link href="/kit">the kit</Link>.
          </p>
        </div>
      </section>

      <section aria-labelledby="believe-title">
        <h2 id="believe-title">What we believe</h2>
        <ul className="kit-cards">
          {BELIEFS.map((belief, index) => (
            <li key={belief.title}>
              <span className="kit-flow-n">0{index + 1}</span>
              <b>{belief.title}</b>
              <p>{belief.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="journey-title">
        <h2 id="journey-title">The journey so far</h2>
        <ol className="story-line">
          {JOURNEY.map((step) => (
            <li key={step.when}>
              <span className="story-when">{step.when}</span>
              <b>{step.title}</b>
              <p>{step.text}</p>
            </li>
          ))}
          <li className="next">
            <span className="story-when">Next</span>
            <b>Open for real</b>
            <p>
              Sample entry: replace this with what has to happen before your
              shop opens.
            </p>
          </li>
        </ol>
      </section>

      <section aria-labelledby="notyet-title">
        <h2 id="notyet-title">What is not done yet</h2>
        <ul className="crosses">
          {NOT_YET.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section className="kit-band" aria-labelledby="go-title">
        <h2 id="go-title">See it for yourself</h2>
        <p className="more">
          <Link className="btn solid" href="/shop">
            Shop
          </Link>
          <Link className="btn" href="/kit">
            See the kit
          </Link>
          <Link className="btn" href="/log">
            {logPageName() === "Live" ? "Watch it live" : "Read the shop log"}
          </Link>
        </p>
      </section>
    </div>
  );
}
