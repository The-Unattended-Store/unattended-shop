"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Buys the kit on its own: no bag, no shipping. The server decides the price
 * and whether the kit is on sale; this button only asks.
 */
export default function BuyKit({
  demo,
  label = "Buy the kit",
}: {
  demo: boolean;
  /** The button's words when real payment is on. */
  label?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function buy() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kit: true }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.mode === "stripe" && result.checkoutUrl) {
        window.location.assign(result.checkoutUrl);
        return;
      }
      if (response.ok && result.mode === "demo" && result.next) {
        router.push(result.next);
        return;
      }
      setError(result.error ?? "That did not work. Try again in a minute.");
    } catch {
      setError("Could not reach the shop. Check your connection.");
    }
    setBusy(false);
  }

  return (
    <div className="buy-kit">
      <button type="button" className="btn solid" disabled={busy} onClick={buy}>
        {busy ? "Working…" : demo ? "Run demo purchase" : label}
      </button>
      <p className="hint">
        {demo
          ? "Demo mode: no payment is taken and the download is a placeholder file."
          : "You pay on Stripe's secure page. We never see your card details. Price is in New Zealand dollars."}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
