"use client";

import { useEffect, useState } from "react";
import { readChoice, saveChoice, type Choice } from "@/lib/visit-choice";

/**
 * Shows whether this browser's visits are counted, and lets the visitor
 * change their mind either way. The first-visit notice asks once; this is
 * where the answer can be seen and undone afterwards.
 */
export default function VisitChoice() {
  // "unread" until the browser's saved answer has been read.
  const [choice, setChoice] = useState<string | null>("unread");
  useEffect(() => setChoice(readChoice()), []);
  if (choice === "unread") return null;
  const off = choice === "off";
  const next: Choice = off ? "ok" : "off";
  return (
    <p className="visit-choice">
      <span>
        This browser: <b>{off ? "not counted" : "counted"}</b>.
      </span>
      <button
        type="button"
        onClick={() => {
          saveChoice(next);
          setChoice(next);
        }}
      >
        {off ? "Count me" : "Don’t count me"}
      </button>
    </p>
  );
}
