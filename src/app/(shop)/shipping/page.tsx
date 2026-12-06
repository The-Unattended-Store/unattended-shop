import type { Metadata } from "next";
import Link from "next/link";
import Policy from "@/components/Policy";
import { COUNTRIES, formatMoney, SHIPPING, shippingRate } from "@/lib/catalog";
import { pageByPath } from "@/lib/page-meta";
import { SITE } from "@/lib/site";

export const metadata: Metadata = pageByPath("/shipping");

export default function Shipping() {
  return (
    <Policy title="Shipping" updated="18 November 2026" settled>
      <p>
        Every tee is printed to order. When you pay, your order goes to our
        printer, Printful, who print it and post it to you directly. Nothing is
        held in stock and nothing is posted from New Zealand. We ship to New
        Zealand and Australia only.
      </p>
      <p>
        The kit is a download. It has no shipping: you get a licence link the
        moment you pay.
      </p>
      <h2>What it costs</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Where</th>
            <th scope="col">Shipping</th>
            <th scope="col">Free when you spend</th>
          </tr>
        </thead>
        <tbody>
          {COUNTRIES.map((code) => (
            <tr key={code}>
              <th scope="row">{SHIPPING[code].label}</th>
              <td>{shippingRate(code)}</td>
              <td>{formatMoney(SHIPPING[code].freeAbove)} or more</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        All prices on this site, including shipping to Australia, are in New
        Zealand dollars. Your bank converts the amount if your card is in
        another currency. Shipping is set to cover what the printer charges us
        to post your order.
      </p>
      <p>
        These rates are for the <Link href="/shop">tees in the shop</Link>.
      </p>
      <h2>How long it takes</h2>
      <ul>
        <li>
          A person checks each order before it is printed, usually within a
          working day.
        </li>
        <li>
          Allow roughly two to three weeks from payment to delivery: a few days
          to print, then the post. Australia is usually a few days longer than
          New Zealand.
        </li>
      </ul>
      <p>
        These are estimates, not promises. We email you to confirm your order
        when you pay, and again with a tracking link when your parcel is posted.
      </p>
      <h2>Parcels from overseas</h2>
      <p>
        Your parcel may be printed and posted from outside your country. Orders
        of this size do not normally attract duty or tax at the border. If a
        charge is ever applied at the border, tell us and we will sort it out
        with you.
      </p>
      <h2>If something goes wrong</h2>
      <p>
        If your parcel has not arrived within four weeks, or it arrives damaged
        or misprinted, email <a href={`mailto:${SITE.email}`}>{SITE.email}</a>{" "}
        with a photo if you have one. We will track it down, and replace or
        refund it if it is lost or faulty.
      </p>
      <p>
        Please check your address at checkout. Once an order has gone to print,
        the address cannot be changed. If a parcel comes back because the
        address was wrong, we will ask you to cover the cost of sending it
        again.
      </p>
    </Policy>
  );
}
