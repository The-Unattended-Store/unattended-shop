/**
 * The visitor's answer to "may this visit be counted?", and the one thing the
 * browser tells the live window. Browser-only helpers with nothing imported.
 */

/** Where this browser keeps the visitor's answer. Nothing is sent anywhere. */
export const CHOICE_KEY = "visit-count";
export type Choice = "ok" | "off";

export function readChoice(): string | null {
  try {
    return window.localStorage.getItem(CHOICE_KEY);
  } catch {
    // Storage can be blocked. Then there is no saved answer.
    return null;
  }
}

let googleTag: string | null = null;

/** Called by the page once Google Analytics has been loaded with this id. */
export const markGoogleTag = (id: string) => {
  googleTag = id;
};

export function saveChoice(choice: Choice) {
  // Google's own off switch: once set, the loaded tag sends nothing more.
  if (googleTag && typeof window !== "undefined")
    (window as unknown as Record<string, unknown>)[`ga-disable-${googleTag}`] =
      choice === "off";
  try {
    window.localStorage.setItem(CHOICE_KEY, choice);
  } catch {
    // The answer still holds for this page; it just is not remembered.
  }
}

/** Google Analytics runs only for a visitor who said OK in so many words. */
export const googleAllowed = (choice: string | null) => choice === "ok";

let liveWindow = false;

/** Called once by the page when the shop's live window is switched on. */
export const openLiveWindow = () => {
  liveWindow = true;
};

/** Whether this browser would report an event at all. */
export const wouldTell = (live: boolean, choice: string | null) =>
  live && choice !== "off";

/**
 * Tells the shop that a page or a design's page was opened, or that a design
 * went into the bag. Sends the kind and the design and nothing else, and
 * nothing at all once the visitor has said "Don't count me". A failure is
 * silent: the window is never a reason for the shop to misbehave.
 */
export function tellLive(kind: "view" | "bag" | "page", design?: string) {
  if (typeof window === "undefined" || !wouldTell(liveWindow, readChoice()))
    return;
  try {
    void fetch("/api/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(design ? { kind, subject: design } : { kind }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Nothing to do.
  }
}
