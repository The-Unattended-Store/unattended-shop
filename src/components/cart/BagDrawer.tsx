"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  COUNTRIES,
  CURRENCY,
  formatMoney,
  getProduct,
  lineKey,
  SHIPPING,
} from "@/lib/catalog";
import {
  calculateTotals,
  MAX_LINE_QUANTITY,
  type CartTotals,
  type Country,
} from "@/lib/commerce";
import { useCart } from "./CartProvider";
import { productImageSrc } from "@/lib/product-presentation";

type Receipt = { reference: string; totals: CartTotals; message: string };

/**
 * The bag, as a native <dialog>: the browser handles focus trapping, Escape
 * and the backdrop. Totals shown here are a preview; the server recalculates
 * everything from the catalogue before any checkout starts.
 */
export default function BagDrawer() {
  const cart = useCart();
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (cart.open && !dialog.open) dialog.showModal();
    if (!cart.open && dialog.open) dialog.close();
  }, [cart.open]);

  const close = () => {
    cart.setOpen(false);
    setError(null);
    if (receipt) setReceipt(null);
  };

  const totals = calculateTotals(cart.lines, cart.country);
  const rule = SHIPPING[cart.country];
  const toFree = rule.freeAbove - totals.subtotal;

  async function checkout() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines: cart.lines, country: cart.country }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error ?? "Checkout is unavailable. Your bag is saved.");
      } else if (result.mode === "stripe" && result.checkoutUrl) {
        window.location.assign(result.checkoutUrl);
        return; // stay busy while the browser leaves for the payment page
      } else if (result.mode === "demo") {
        setReceipt(result as Receipt);
        cart.clear();
      } else {
        setError("Checkout gave an unexpected reply. Your bag is saved.");
      }
    } catch {
      setError(
        "Could not reach checkout. Check your connection and try again.",
      );
    }
    setBusy(false);
  }

  return (
    <dialog
      ref={ref}
      className="bag"
      aria-labelledby="bag-title"
      onClose={close}
      onClick={(event) => {
        if (event.target === ref.current) close();
      }}
    >
      <div className="bag-inner">
        <div className="bag-head">
          <p id="bag-title" className="heading-label">
            {receipt ? "Demo receipt" : "Your bag"}
          </p>
          <button type="button" className="link" onClick={close}>
            Close [esc]
          </button>
        </div>

        {receipt ? (
          <div className="receipt" role="status">
            <p className="receipt-ref">{receipt.reference}</p>
            <p>{receipt.message}</p>
            <dl className="totals">
              <div>
                <dt>Subtotal</dt>
                <dd>{formatMoney(receipt.totals.subtotal)}</dd>
              </div>
              <div>
                <dt>Shipping</dt>
                <dd>
                  {receipt.totals.shipping
                    ? formatMoney(receipt.totals.shipping)
                    : "Free"}
                </dd>
              </div>
              <div className="grand">
                <dt>Would have paid</dt>
                <dd>
                  {formatMoney(receipt.totals.total)} {CURRENCY}
                </dd>
              </div>
            </dl>
            <button type="button" className="btn" onClick={close}>
              Back to the shop
            </button>
          </div>
        ) : cart.lines.length === 0 ? (
          <div className="bag-empty">
            <p>Nothing in here yet.</p>
            <button type="button" className="btn" onClick={close}>
              Browse the shop
            </button>
          </div>
        ) : (
          <>
            <ul className="bag-lines">
              {cart.lines.map((line) => {
                const product = getProduct(line.productId)!;
                const key = lineKey(line);
                return (
                  <li key={key}>
                    <span className="thumb">
                      <Image
                        src={productImageSrc(product)}
                        alt=""
                        fill
                        sizes="72px"
                        unoptimized={product.image.src.endsWith(".svg")}
                      />
                    </span>
                    <div className="bag-line-main">
                      <b>{product.name}</b>
                      <span>
                        {product.color}
                        {product.sizes.length > 1 ? ` · ${line.size}` : ""}
                      </span>
                      <div className="qty">
                        <button
                          type="button"
                          aria-label={`One fewer ${product.name}`}
                          onClick={() =>
                            cart.setQuantity(key, line.quantity - 1)
                          }
                        >
                          −
                        </button>
                        <span aria-live="polite">{line.quantity}</span>
                        <button
                          type="button"
                          aria-label={`One more ${product.name}`}
                          disabled={line.quantity >= MAX_LINE_QUANTITY}
                          onClick={() =>
                            cart.setQuantity(key, line.quantity + 1)
                          }
                        >
                          +
                        </button>
                        <button
                          type="button"
                          className="link"
                          onClick={() => cart.remove(key)}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                    <span className="price">
                      {formatMoney(product.price * line.quantity)}
                    </span>
                  </li>
                );
              })}
            </ul>

            <label className="field">
              <span>Deliver to</span>
              <select
                value={cart.country}
                onChange={(event) =>
                  cart.setCountry(event.target.value as Country)
                }
              >
                {COUNTRIES.map((code) => (
                  <option key={code} value={code}>
                    {SHIPPING[code].label}
                  </option>
                ))}
              </select>
            </label>

            <dl className="totals">
              <div>
                <dt>Subtotal</dt>
                <dd>{formatMoney(totals.subtotal)}</dd>
              </div>
              <div>
                <dt>Shipping</dt>
                <dd>
                  {totals.shipping ? formatMoney(totals.shipping) : "Free"}
                </dd>
              </div>
              <div className="grand">
                <dt>Total</dt>
                <dd>
                  {formatMoney(totals.total)} {CURRENCY}
                </dd>
              </div>
            </dl>
            {toFree > 0 && (
              <p className="hint">
                {formatMoney(toFree)} more for free shipping to {rule.label}.
              </p>
            )}

            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button
              type="button"
              className="btn solid"
              disabled={busy}
              onClick={checkout}
            >
              {busy
                ? "Working…"
                : cart.mode === "demo"
                  ? "Run demo checkout"
                  : "Checkout"}
            </button>
            <p className="hint">
              {cart.mode === "demo"
                ? "The shop is not open yet. This runs a demo: no payment is taken and nothing is ordered."
                : "You pay on Stripe's secure page. We never see your card details. Prices are in New Zealand dollars."}
            </p>
          </>
        )}
      </div>
    </dialog>
  );
}
