"use client";
import { useEffect, useRef, useState } from "react";
import { SITE } from "@/lib/site";

type Line = { role: "user" | "assistant"; content: string };

const MAX = 500;
const visitorId = () => {
  try {
    const kept = sessionStorage.getItem("chat-visitor");
    if (kept) return kept;
    const made = crypto.randomUUID();
    sessionStorage.setItem("chat-visitor", made);
    return made;
  } catch {
    return "none";
  }
};

/** Splits a reply so the shop's own links and tracking links can be clicked. Nothing is rendered as HTML. */
function Reply({ text }: { text: string }) {
  const parts = text.split(/(https:\/\/[^\s<>()"']+[^\s<>()"'.,!?;:])/g);
  return (
    <>
      {parts.map((part, index) =>
        /^https:\/\//.test(part) ? (
          <a key={index} href={part} target="_blank" rel="noopener noreferrer">
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </>
  );
}

/**
 * The chat widget. Rendered only when the server says chat is on. The
 * conversation lives in this tab and is gone when it closes.
 */
export default function SiteChat() {
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [down, setDown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [lines, busy]);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy || down) return;
    const next: Line[] = [...lines, { role: "user", content: text }];
    setLines(next);
    setDraft("");
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next, visitor: visitorId() }),
      });
      const result = await response.json().catch(() => ({}));
      if (typeof result.reply === "string")
        setLines([...next, { role: "assistant", content: result.reply }]);
      else
        setError(
          result.error ?? `That did not work. Email ${SITE.email} instead.`,
        );
      if (result.unavailable) setDown(true);
    } catch {
      setError(`Could not reach the shop. Email ${SITE.email} instead.`);
    }
    setBusy(false);
  }

  if (!open)
    return (
      <button
        type="button"
        className="chat-open"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        Ask a question
      </button>
    );
  return (
    <section className="chat" role="dialog" aria-label={`${SITE.name} chat`}>
      <header className="chat-head">
        <h2>Ask the shop</h2>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close chat"
        >
          Close
        </button>
      </header>
      <p className="chat-note">
        This is an AI assistant, not a person. It answers questions about the
        shop and can check an order&rsquo;s status. It cannot change, cancel or
        refund an order: for that, email{" "}
        <a href={`mailto:${SITE.email}`}>{SITE.email}</a>. Messages are sent to
        our AI provider to be answered and are not kept by the shop.
      </p>
      <div className="chat-lines" aria-live="polite">
        {lines.map((line, index) => (
          <p key={index} className={`chat-line chat-${line.role}`}>
            <span className="chat-who">
              {line.role === "user" ? "You" : "Assistant"}
            </span>
            {line.role === "assistant" ? (
              <Reply text={line.content} />
            ) : (
              line.content
            )}
          </p>
        ))}
        {busy && <p className="chat-line chat-assistant">…</p>}
        {error && (
          <p className="chat-line chat-error" role="alert">
            {error}
          </p>
        )}
        <div ref={end} />
      </div>
      {down ? (
        <p className="chat-note">
          Chat is unavailable right now. Email{" "}
          <a href={`mailto:${SITE.email}`}>{SITE.email}</a>.
        </p>
      ) : (
        <form className="chat-form" onSubmit={send}>
          <label htmlFor="chat-input" className="sr-only">
            Your question
          </label>
          <textarea
            id="chat-input"
            ref={input}
            rows={2}
            maxLength={MAX}
            value={draft}
            placeholder="Sizes, delivery, returns, or an order"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) send(event);
            }}
          />
          <button
            type="submit"
            className="btn"
            disabled={busy || !draft.trim()}
          >
            Send
          </button>
        </form>
      )}
    </section>
  );
}
