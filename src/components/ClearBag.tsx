"use client";
import { useEffect } from "react";
import { useCart } from "./cart/CartProvider";

/** Empties the saved bag once, after Stripe sends the customer back from a paid checkout. */
export default function ClearBag() {
  const { ready, clear } = useCart();
  useEffect(() => {
    if (ready) clear();
  }, [ready, clear]);
  return null;
}
