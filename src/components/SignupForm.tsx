"use client";
import { useState } from "react";
import { SITE } from "@/lib/site";

export default function SignupForm({
  label = "Email me when it opens",
  list = "shop",
}: {
  label?: string;
  /** Which list the address joins: the shop opening, or the kit being ready. */
  list?: "shop" | "kit";
}) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "stored" | "logged">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setState("busy");
    setError(null);
    try {
      const response = await fetch("/api/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, list }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.ok)
        return setState(result.stored ? "stored" : "logged");
      setError(result.error ?? "That did not work. Try again in a minute.");
    } catch {
      setError("Could not reach the shop. Check your connection.");
    }
    setState("idle");
  }

  if (state === "stored")
    return (
      <p className="signup-done" role="status">
        You are on the list. One email when{" "}
        {list === "kit" ? "the kit is ready" : "the shop opens"}, then nothing
        unless you ask.
      </p>
    );
  if (state === "logged")
    return (
      <p className="signup-done" role="status">
        Noted, but the mailing list is not connected yet, so this may not reach
        us. To be sure, email <a href={`mailto:${SITE.email}`}>{SITE.email}</a>.
      </p>
    );
  return (
    <form className="signup" onSubmit={submit} noValidate>
      <label htmlFor={`signup-email-${list}`}>{label}</label>
      <div className="signup-row">
        <input
          id={`signup-email-${list}`}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-describedby={error ? `signup-error-${list}` : undefined}
        />
        <button type="submit" className="btn solid" disabled={state === "busy"}>
          {state === "busy" ? "Sending…" : "Tell me"}
        </button>
      </div>
      {error && (
        <p className="error" id={`signup-error-${list}`} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
