/**
 * The order reference a customer is shown after paying and quotes back to us:
 * the last eight characters of the payment session's id. It is short enough to
 * read out and useless alone; anything that looks an order up by it also asks
 * for the email address used at checkout.
 */
export const orderReference = (sessionId: string): string =>
  sessionId.slice(-8);

/**
 * The reference as people see it: capitals, in two groups of four ("FUCA-OGI5").
 * Easier to read out and retype than the raw mixed-case form.
 */
export const showReference = (reference: string): string =>
  `${reference.slice(0, 4)}-${reference.slice(4)}`.toUpperCase();

/** What a person typed, as a reference to compare: no spaces, hyphens or "#", or null if it cannot be one. */
export function readReference(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const cleaned = input.replace(/[\s#\u2010-\u2015-]/g, "");
  return /^[A-Za-z0-9]{8}$/.test(cleaned) ? cleaned : null;
}

/** References are compared without regard to case: people retype them. */
export const sameReference = (a: string, b: string) =>
  a.toLowerCase() === b.toLowerCase();
