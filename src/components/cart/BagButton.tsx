"use client";
import { useCart } from "./CartProvider";

export default function BagButton() {
  const { count, ready, setOpen } = useCart();
  const shown = ready ? count : 0;
  return (
    <button
      type="button"
      className="bag-button"
      onClick={() => setOpen(true)}
      aria-label={`Open bag, ${shown} ${shown === 1 ? "item" : "items"}`}
    >
      Bag [{shown}]
    </button>
  );
}
