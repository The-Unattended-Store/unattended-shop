import { createHmac, timingSafeEqual } from "node:crypto";
import { setting, settingName } from "./setting";

/**
 * Licence links for the kit.
 *
 * A licence key is the Stripe session reference plus a signature made with a
 * secret only the server holds (KIT_LICENCE_SECRET). Nothing is stored: the
 * same payment always produces the same key, and the download route can check
 * a key with no database.
 *
 * Demo keys are signed with a fixed, public value. That is deliberate: a demo
 * key only ever fetches the placeholder file, so there is nothing to protect,
 * and the demo works with no secret configured. A demo key can never fetch
 * the real kit because the payload says it is a demo and the signature covers
 * the payload.
 */
type Env = Record<string, string | undefined>;

export type Licence = {
  /** Stripe Checkout Session id, or a DEMO- reference. */
  session: string;
  sku: string;
  demo: boolean;
};

export class LicenceConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LicenceConfigurationError";
  }
}

const DEMO_SECRET = "unattended-demo-licence-not-a-secret";
const MAX_KEY_LENGTH = 600;

/** True when real licence keys can be made and checked. */
export const licenceReady = (env: Env = process.env) =>
  (setting(env, "DIGITAL_LICENCE_SECRET")?.trim().length ?? 0) >= 32;

function secretFor(demo: boolean, env: Env): string {
  if (demo) return DEMO_SECRET;
  const secret = setting(env, "DIGITAL_LICENCE_SECRET")?.trim() ?? "";
  if (secret.length < 32)
    throw new LicenceConfigurationError(
      `${settingName("DIGITAL_LICENCE_SECRET")} is missing or shorter than 32 characters.`,
    );
  return secret;
}

const sign = (payload: string, secret: string) =>
  createHmac("sha256", secret).update(payload, "utf8").digest();

/** Makes the key for a paid (or demo) session. The same input always gives the same key. */
export function mintLicence(licence: Licence, env: Env = process.env): string {
  if (!/^[A-Za-z0-9_-]{6,255}$/.test(licence.session))
    throw new Error("Not a session reference.");
  const payload = Buffer.from(
    JSON.stringify({
      v: 1,
      s: licence.session,
      k: licence.sku,
      ...(licence.demo ? { d: true } : {}),
    }),
    "utf8",
  ).toString("base64url");
  const signature = sign(payload, secretFor(licence.demo, env)).toString(
    "base64url",
  );
  return `${payload}.${signature}`;
}

/**
 * Checks a key and returns what it is for, or null when it is not one of
 * ours. Never throws on bad input. A real key cannot be checked without
 * KIT_LICENCE_SECRET, in which case it is treated as not valid.
 */
export function readLicence(
  key: unknown,
  env: Env = process.env,
): Licence | null {
  if (typeof key !== "string" || key.length > MAX_KEY_LENGTH) return null;
  const parts = key.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [payload, signature] = parts;
  let fields: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    );
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return null;
    fields = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  if (
    fields.v !== 1 ||
    typeof fields.s !== "string" ||
    typeof fields.k !== "string" ||
    (fields.d !== undefined && fields.d !== true)
  )
    return null;
  const demo = fields.d === true;
  let secret: string;
  try {
    secret = secretFor(demo, env);
  } catch {
    return null;
  }
  const expected = sign(payload, secret);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return null;
  return { session: fields.s, sku: fields.k, demo };
}

export const downloadPath = (key: string) =>
  `/kit/download?key=${encodeURIComponent(key)}`;
