/**
 * The launch list, kept as contacts on Resend and called over its REST API
 * with fetch, server-side only. The browser never talks to Resend.
 *
 * Resend contacts are global to the account and grouped into segments
 * (formerly "audiences"). RESEND_API_KEY and RESEND_SEGMENT_ID must both be
 * set; with either missing the sign-up route falls back to writing the
 * address to the server log. RESEND_AUDIENCE_ID is still read as an older
 * name for the segment id.
 */
import { setting } from "./setting";

type Env = Record<string, string | undefined>;

export type ResendConfig = { apiKey: string; segmentId: string };

export class ResendError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResendError";
  }
}

/** "shop": told when tee orders open. "kit": told when the kit is ready. Separate segments. */
export type SignupList = "shop" | "kit";

/** Null when the list is not connected. Throws when a value is plainly not Resend's. */
export function getResendConfig(
  env: Env = process.env,
  list: SignupList = "shop",
): ResendConfig | null {
  const apiKey = env.RESEND_API_KEY?.trim() ?? "";
  const segmentId =
    list === "kit"
      ? (setting(env, "RESEND_DIGITAL_SEGMENT_ID")?.trim() ?? "")
      : env.RESEND_SEGMENT_ID?.trim() || env.RESEND_AUDIENCE_ID?.trim() || "";
  if (!apiKey || !segmentId) return null;
  if (!/^re_[A-Za-z0-9_-]{8,}$/.test(apiKey))
    throw new ResendError("RESEND_API_KEY is not a Resend API key.");
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(segmentId))
    throw new ResendError(
      `${list === "kit" ? "RESEND_KIT_SEGMENT_ID" : "RESEND_SEGMENT_ID"} is not a Resend segment id.`,
    );
  return { apiKey, segmentId };
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Trims and lower-cases; null when it is not a plausible address. */
export function normaliseEmail(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const email = input.trim().toLowerCase();
  return email.length <= 254 && EMAIL_PATTERN.test(email) ? email : null;
}

const API = "https://api.resend.com";

async function call(
  path: string,
  body: unknown,
  config: ResendConfig,
  fetchImpl: typeof fetch,
): Promise<{ status: number; ok: boolean; fields: Record<string, unknown> }> {
  let response: Response;
  try {
    response = await fetchImpl(`${API}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        // Resend rejects requests without a User-Agent.
        "User-Agent": "unattended-store/1.0",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new ResendError("Could not reach Resend.");
  }
  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    // Judged on the status by the caller.
  }
  return {
    status: response.status,
    ok: response.ok,
    fields:
      parsed && typeof parsed === "object"
        ? (parsed as Record<string, unknown>)
        : {},
  };
}

/**
 * Adds one address to the list.
 *
 * 1. POST /contacts with the segment: creates the contact already in it.
 * 2. If Resend refuses that as a bad request (its documentation does not say
 *    what it answers for an address that already exists), POST
 *    /contacts/{email}/segments/{id} puts the existing contact in the segment.
 *
 * Resolves "added" or "exists". Anything else throws ResendError with a
 * message that is safe to log (no key, no address).
 */
export async function addContact(
  email: string,
  config: ResendConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<"added" | "exists"> {
  const created = await call(
    "/contacts",
    { email, unsubscribed: false, segments: [{ id: config.segmentId }] },
    config,
    fetchImpl,
  );
  if (created.ok && typeof created.fields.id === "string") return "added";
  const name =
    typeof created.fields.name === "string" &&
    /^[a-z_]{1,40}$/.test(created.fields.name)
      ? created.fields.name
      : "unknown";
  const refused = new ResendError(
    `Resend refused the contact (${created.status} ${name}).`,
  );
  // Key, permission, quota and server faults will not be cured by a second call.
  if (![400, 409, 422].includes(created.status)) throw refused;
  const joined = await call(
    `/contacts/${encodeURIComponent(email)}/segments/${config.segmentId}`,
    undefined,
    config,
    fetchImpl,
  );
  if (joined.ok) return "exists";
  throw refused;
}
