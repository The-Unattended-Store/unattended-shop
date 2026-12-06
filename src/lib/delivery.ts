/**
 * Purchase delivery for the kit. Plain code, no agent.
 *
 * Two questions are answered here, both by asking Stripe and never by
 * trusting the browser:
 *   - after checkout: is this session paid, and what is its licence key?
 *   - at download: is this key ours, and does the payment still stand?
 *
 * When Stripe cannot be reached the answer is "try again", never "yes".
 */
import { kitDeliveryEmail, sendEmail, getSendConfig } from "./email";
import { KIT } from "./kit";
import {
  downloadPath,
  LicenceConfigurationError,
  licenceReady,
  mintLicence,
  readLicence,
} from "./licence";
import { normaliseEmail } from "./resend";
import { SITE, siteUrl } from "./site";
import {
  commerceMode,
  CommerceConfigurationError,
  getKitPayment,
  getStripeConfig,
  isSessionId,
  record,
  StripeCheckoutError,
} from "./stripe";

type Env = Record<string, string | undefined>;

export type ThanksState =
  | { state: "ready"; key: string; demo: boolean }
  /** Stripe has the session but it is not paid (yet). */
  | { state: "unpaid" }
  /** Stripe or the licence secret is not available right now. Nothing is granted. */
  | { state: "unavailable" }
  | { state: "invalid" };

const one = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

/** Works out what the page after checkout should show. */
export async function resolveThanks(
  query: Record<string, string | string[] | undefined>,
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<ThanksState> {
  const key = one(query.key);
  if (key !== undefined) {
    const licence = readLicence(key, env);
    return licence && licence.sku === KIT.id
      ? { state: "ready", key, demo: licence.demo }
      : { state: "invalid" };
  }
  const sessionId = one(query.session_id);
  if (!isSessionId(sessionId) || commerceMode(env) !== "stripe")
    return { state: "invalid" };
  try {
    const payment = await getKitPayment(
      sessionId,
      getStripeConfig(env),
      fetchImpl,
    );
    if (!payment.kit || payment.refunded) return { state: "invalid" };
    if (!payment.paid) return { state: "unpaid" };
    return {
      state: "ready",
      key: mintLicence({ session: sessionId, sku: KIT.id, demo: false }, env),
      demo: false,
    };
  } catch (error) {
    if (
      error instanceof StripeCheckoutError ||
      error instanceof CommerceConfigurationError ||
      error instanceof LicenceConfigurationError
    )
      return { state: "unavailable" };
    throw error;
  }
}

export type DownloadDecision =
  | { ok: true; demo: boolean }
  | { ok: false; status: 403 | 503; message: string };

const REFUSED =
  "This download link is not valid. If you bought the kit, email us and we will sort it out.";
const TRY_AGAIN =
  "We could not check your payment just now. Your payment is safe. Try again in a minute.";

/** Decides whether a key may download, and which file. */
export async function authoriseDownload(
  key: unknown,
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<DownloadDecision> {
  const licence = readLicence(key, env);
  if (!licence || licence.sku !== KIT.id)
    return { ok: false, status: 403, message: REFUSED };
  if (licence.demo) return { ok: true, demo: true };
  // A real key is honoured only by a server that can ask Stripe about it.
  if (commerceMode(env) !== "stripe" || !isSessionId(licence.session))
    return { ok: false, status: 403, message: REFUSED };
  try {
    const payment = await getKitPayment(
      licence.session,
      getStripeConfig(env),
      fetchImpl,
    );
    if (!payment.kit || !payment.paid)
      return { ok: false, status: 403, message: REFUSED };
    if (payment.refunded)
      return {
        ok: false,
        status: 403,
        message: "This purchase was refunded, so the download has been closed.",
      };
    return { ok: true, demo: false };
  } catch (error) {
    if (
      error instanceof StripeCheckoutError ||
      error instanceof CommerceConfigurationError
    )
      return { ok: false, status: 503, message: TRY_AGAIN };
    throw error;
  }
}

export type KitDeliveryResult =
  /** The buyer gets the link on the page after checkout. No email is switched on. */
  | "link-on-page"
  | "emailed"
  /** Email is switched on but this session cannot be emailed (no address, or no licence secret). */
  | "not-emailed";

/**
 * Called by the Stripe webhook for a paid kit session. Sends the licence link
 * by email only when the owner has switched that on (KIT_DELIVERY_EMAIL).
 * Throws if the send fails, so Stripe retries; the retry cannot send twice.
 */
export async function deliverKit(
  session: Record<string, unknown>,
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<KitDeliveryResult> {
  const send = getSendConfig("kit-delivery", env);
  if (!send) return "link-on-page";
  const to = normaliseEmail(record(session.customer_details).email);
  if (!to || !isSessionId(session.id) || !licenceReady(env))
    return "not-emailed";
  const key = mintLicence(
    { session: session.id, sku: KIT.id, demo: false },
    env,
  );
  await sendEmail(
    kitDeliveryEmail(to, SITE.name, `${siteUrl(env)}${downloadPath(key)}`),
    `kit-delivery/${session.id}`,
    send,
    fetchImpl,
  );
  return "emailed";
}
