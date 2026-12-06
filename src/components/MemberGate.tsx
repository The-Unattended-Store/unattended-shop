"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * The sign-up in front of the dashboard: an email address, and the page
 * opens. It says plainly that the address also joins the kit waiting list.
 *
 * When the shop emails a link, it emails a six-digit code with it. The code
 * is typed in here, so the dashboard opens on this browser even when the
 * email is read on another device.
 */
export default function MemberGate({
  confirm = false,
  note,
}: {
  /** The shop emails a link, and the dashboard opens from that. */
  confirm?: boolean;
  /** Why the visitor is back here, when a link did not work. */
  note?: string;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  // What the shop handed back to send with the code. Sealed: it says nothing here.
  const [ticket, setTicket] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/member", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, website }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.ok) {
        if (result.sent) {
          setTicket(typeof result.ticket === "string" ? result.ticket : null);
          setCode("");
          setBusy(false);
          return setSent(true);
        }
        return router.refresh();
      }
      setError(result.error ?? "That did not work. Try again in a minute.");
    } catch {
      setError("Could not reach the shop. Check your connection.");
    }
    setBusy(false);
  }

  async function submitCode(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/member/code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, ticket }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.ok) return router.refresh();
      setError(result.error ?? "That did not work. Try again in a minute.");
    } catch {
      setError("Could not reach the shop. Check your connection.");
    }
    setBusy(false);
  }

  if (sent)
    return (
      <form className="signup member-gate" onSubmit={submitCode} noValidate>
        <h2>Check your inbox</h2>
        <p role="status">
          If that address can receive email, a 6-digit code and a link are on
          their way. Type the code here, or open the link on this device. Both
          work for 30 minutes.
        </p>
        {ticket && (
          <>
            <label htmlFor="member-code">6-digit code</label>
            <div className="signup-row">
              <input
                id="member-code"
                type="text"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={7}
                placeholder="000000"
                required
                value={code}
                onChange={(event) => setCode(event.target.value)}
                aria-describedby={error ? "member-error" : undefined}
              />
              <button type="submit" className="btn solid" disabled={busy}>
                {busy ? "Checking…" : "Open the dashboard"}
              </button>
            </div>
          </>
        )}
        {error && (
          <p className="error" id="member-error" role="alert">
            {error}
          </p>
        )}
        <p className="hint">
          Nothing after a few minutes? Look in spam, or{" "}
          <button
            type="button"
            className="linkish"
            onClick={() => {
              setSent(false);
              setError(null);
            }}
          >
            try again
          </button>
          .
        </p>
      </form>
    );

  return (
    <form className="signup member-gate" onSubmit={submit} noValidate>
      <h2>Members see the whole dashboard</h2>
      {note && (
        <p className="error" role="status">
          {note}
        </p>
      )}
      <p>
        It is free. Enter your email and{" "}
        {confirm
          ? "we email you a 6-digit code that opens it"
          : "it opens straight away"}
        . You also join the kit waiting list: one email when the kit is ready,
        then nothing unless you ask.
      </p>
      <label htmlFor="member-email">Your email</label>
      <div className="signup-row">
        <input
          id="member-email"
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-describedby={error ? "member-error" : undefined}
        />
        <button type="submit" className="btn solid" disabled={busy}>
          {busy
            ? "Sending…"
            : confirm
              ? "Email me the code"
              : "Open the dashboard"}
        </button>
      </div>
      {/* Hidden from people and from screen readers; only a script fills it in. */}
      <div className="member-extra" aria-hidden="true">
        <label htmlFor="member-website">Leave this empty</label>
        <input
          id="member-website"
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(event) => setWebsite(event.target.value)}
        />
      </div>
      {error && (
        <p className="error" id="member-error" role="alert">
          {error}
        </p>
      )}
      <p className="hint">
        This sets one cookie so the page stays open on this browser. It does not
        hold your address. <Link href="/privacy">Privacy</Link>
      </p>
    </form>
  );
}
