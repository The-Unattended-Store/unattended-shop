/**
 * Emails the shop sends to customers.
 *
 * Every one is a fixed template sent by plain code. No agent writes or sends
 * them. Each has its own switch, and every switch is OFF unless the owner
 * turns it on: with a switch off, nothing is sent and nothing is attempted.
 *
 *   KIT_DELIVERY_EMAIL=true   the licence link after a kit purchase
 *   ORDER_EMAIL=true          "we have your order", once a tee order is paid
 *   SHIPPING_EMAIL=true       "your order has shipped", with tracking
 *
 * Sending also needs RESEND_API_KEY and EMAIL_FROM (an address on a domain
 * verified in Resend).
 */
import { EMAIL_PATTERN } from "./resend";
import { setting } from "./setting";

type Env = Record<string, string | undefined>;
export type EmailKind = "kit-delivery" | "order-confirmation" | "shipping";
export type SendConfig = { apiKey: string; from: string };

/** Each customer email's own switch. Off unless it is exactly "true". */
export const emailSwitch = (kind: EmailKind, env: Env) =>
  kind === "kit-delivery"
    ? setting(env, "DIGITAL_DELIVERY_EMAIL")
    : env[kind === "shipping" ? "SHIPPING_EMAIL" : "ORDER_EMAIL"];

export class EmailError extends Error {
  constructor(
    message: string,
    /** What the email service answered, when it answered at all. */
    public status?: number,
  ) {
    super(message);
    this.name = "EmailError";
  }
}

/** Null unless sending is fully set up: a key, and a From address. */
function sendSetup(env: Env): SendConfig | null {
  const apiKey = env.RESEND_API_KEY?.trim() ?? "";
  const from = env.EMAIL_FROM?.trim() ?? "";
  if (!/^re_[A-Za-z0-9_-]{8,}$/.test(apiKey)) return null;
  const address = /<([^<>]+)>$/.exec(from)?.[1] ?? from;
  if (!EMAIL_PATTERN.test(address)) return null;
  return { apiKey, from };
}

/** Null unless this kind of email is switched on and sending is fully set up. */
export function getSendConfig(
  kind: EmailKind,
  env: Env = process.env,
): SendConfig | null {
  return emailSwitch(kind, env) === "true" ? sendSetup(env) : null;
}

/**
 * The dashboard's sign-in link. Unlike the customer emails it is on whenever
 * sending is set up, because it is how an address is shown to be real;
 * MEMBER_CONFIRM=off goes back to opening the dashboard without it.
 */
export const getMemberLinkConfig = (env: Env = process.env) =>
  env.MEMBER_CONFIRM?.trim() === "off" ? null : sendSetup(env);

export type Email = {
  to: string;
  subject: string;
  /** The plain version: what a text-only reader sees, and the fallback. */
  text: string;
  /** The designed version most readers see. */
  html: string;
};

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// The site's own colours and type, written inline because email readers
// ignore stylesheets.
const INK = "#e9e4d2";
const MUTED = "#8a968c";
const LINE = "#243029";
const SIGNAL = "#f08a4b";
const MONO =
  "ui-monospace,'SF Mono',Menlo,Consolas,'Liberation Mono',monospace";
const BODY = "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";

const para = (html: string) =>
  `<p style="margin:0 0 16px;font:15px/1.6 ${BODY};color:${INK}">${html}</p>`;
const label = (text: string) =>
  `<p style="margin:0 0 6px;font:11px/1.4 ${MONO};letter-spacing:.08em;text-transform:uppercase;color:${MUTED}">${escapeHtml(text)}</p>`;
const link = (href: string, text: string) =>
  `<a href="${escapeHtml(href)}" style="color:${SIGNAL}">${escapeHtml(text)}</a>`;
const button = (href: string, text: string) =>
  `<p style="margin:0 0 20px"><a href="${escapeHtml(href)}" style="display:inline-block;border:1px solid ${INK};padding:11px 16px;font:13px/1.2 ${MONO};color:${INK};text-decoration:none">${escapeHtml(text)}</a></p>`;

/**
 * The frame every email shares: the wordmark, a heading, the message, and a
 * footer. `shop` is the shop's name; the wordmark is that name in lower case.
 */
function frame(shop: string, heading: string, body: string): string {
  return [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${escapeHtml(heading)}</title></head>`,
    `<body style="margin:0;padding:0;background:#0b0f0c">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0f0c"><tr><td align="center" style="padding:28px 16px">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#121915;border:1px solid ${LINE}">`,
    `<tr><td style="padding:22px 28px;border-bottom:1px solid ${LINE};font:700 18px/1 ${MONO};color:${INK}">${escapeHtml(shop.toLowerCase())}<span style="color:${SIGNAL}">&#9608;</span></td></tr>`,
    `<tr><td style="padding:28px 28px 12px">`,
    `<h1 style="margin:0 0 18px;font:600 22px/1.3 ${BODY};color:${INK}">${escapeHtml(heading)}</h1>`,
    body,
    `</td></tr>`,
    `<tr><td style="padding:18px 28px;border-top:1px solid ${LINE};font:12px/1.6 ${MONO};color:${MUTED}">${escapeHtml(shop)} · run by agents, approved by a human<br>Reply to this email if you need a hand.</td></tr>`,
    `</table></td></tr></table></body></html>`,
  ].join("");
}

export const kitDeliveryEmail = (
  to: string,
  shop: string,
  link_: string,
): Email => ({
  to,
  subject: `Your ${shop} Kit: download link`,
  text: [
    `Thanks for buying the ${shop} Kit.`,
    "",
    "Your licence link:",
    link_,
    "",
    "Keep this email. The same link downloads the latest version whenever there is an update.",
    "",
    "If the link does not work, reply to this email.",
    "",
    shop,
  ].join("\n"),
  html: frame(
    shop,
    `Your ${shop} Kit is ready`,
    [
      para(`Thanks for buying the ${escapeHtml(shop)} Kit.`),
      button(link_, "Download the kit"),
      para(
        "Keep this email. The same link downloads the latest version whenever there is an update.",
      ),
      para(
        `If the button does not work, copy this address into your browser:<br><span style="font:12px/1.5 ${MONO};color:${MUTED};word-break:break-all">${escapeHtml(link_)}</span>`,
      ),
    ].join(""),
  ),
});

export const memberLinkEmail = (
  to: string,
  shop: string,
  link_: string,
  code: string,
): Email => ({
  to,
  // The code leads the subject so it can be read from a notification, and so
  // each new email starts its own thread instead of hiding under an old one.
  subject: `${code} is your ${shop} dashboard code`,
  text: [
    `Your code for the ${shop} dashboard: ${code}`,
    "Type it into the page where you entered your email.",
    "",
    "Or open this link, which opens the dashboard on the browser you use it in:",
    link_,
    "",
    "Both work for 30 minutes.",
    "",
    "Using either also adds this address to the kit waiting list: one email when the kit is ready, then nothing unless you ask.",
    "",
    "If you did not ask for this, ignore it and nothing happens.",
    "",
    shop,
  ].join("\n"),
  html: frame(
    shop,
    "Open the dashboard",
    [
      para(
        `Type this code into the page where you entered your email. It works for 30 minutes.`,
      ),
      `<p style="margin:0 0 20px;font:700 30px/1.2 ${MONO};letter-spacing:.2em;color:${SIGNAL}">${escapeHtml(code)}</p>`,
      para(
        `Or open the ${escapeHtml(shop)} dashboard on this device with the link:`,
      ),
      button(link_, "Open the dashboard"),
      para(
        "Using either also adds this address to the kit waiting list: one email when the kit is ready, then nothing unless you ask.",
      ),
      para("If you did not ask for this, ignore it and nothing happens."),
      para(
        `If the button does not work, copy this address into your browser:<br><span style="font:12px/1.5 ${MONO};color:${MUTED};word-break:break-all">${escapeHtml(link_)}</span>`,
      ),
    ].join(""),
  ),
});

export type OrderSummary = {
  reference: string;
  /** One line per thing bought, already worded: "Sample Three, XL × 1". */
  lines: string[];
  /** Amounts already formatted as money. */
  shipping: string;
  total: string;
  /** Full addresses of the shop's own pages. */
  shippingPage: string;
  returnsPage: string;
};

/**
 * "We have your order": sent once, when a tee order is paid. It confirms the
 * payment and says what happens next. It carries no address and no card
 * detail; Stripe holds those.
 */
export const orderEmail = (
  to: string,
  shop: string,
  order: OrderSummary,
): Email => ({
  to,
  subject: `Your ${shop} order ${order.reference}`,
  text: [
    "Thanks for your order. Your payment went through.",
    "",
    `Order reference: ${order.reference}`,
    "",
    ...order.lines,
    `Shipping: ${order.shipping}`,
    `Total paid: ${order.total}`,
    "",
    "What happens next: every item is printed for you. A person checks the order, then it goes to print and is posted to you. We email you again with tracking when it ships.",
    "",
    `Delivery times: ${order.shippingPage}`,
    `Returns and faults: ${order.returnsPage}`,
    "",
    "If anything looks wrong, reply to this email and quote the order reference.",
    "",
    shop,
  ].join("\n"),
  html: frame(
    shop,
    "Thanks, we have your order",
    [
      para("Your payment went through. Here is what you ordered."),
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;border:1px solid ${LINE}"><tr><td style="padding:14px 16px">${label("Order reference")}<p style="margin:0;font:700 20px/1.2 ${MONO};letter-spacing:.06em;color:${SIGNAL}">${escapeHtml(order.reference)}</p></td></tr></table>`,
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;font:15px/1.5 ${BODY};color:${INK}">`,
      ...order.lines.map(
        (line) =>
          `<tr><td colspan="2" style="padding:9px 0;border-bottom:1px solid ${LINE}">${escapeHtml(line)}</td></tr>`,
      ),
      `<tr><td style="padding:9px 0;color:${MUTED}">Shipping</td><td align="right" style="padding:9px 0;color:${MUTED}">${escapeHtml(order.shipping)}</td></tr>`,
      `<tr><td style="padding:9px 0;border-top:1px solid ${LINE};font-weight:600">Total paid</td><td align="right" style="padding:9px 0;border-top:1px solid ${LINE};font-weight:600">${escapeHtml(order.total)}</td></tr>`,
      `</table>`,
      label("What happens next"),
      `<ol style="margin:0 0 22px;padding-left:20px;font:15px/1.7 ${BODY};color:${INK}"><li>A person checks your order.</li><li>It is printed for you, then posted.</li><li>We email you a tracking link when it ships.</li></ol>`,
      para(
        `${link(order.shippingPage, "Delivery times")} &nbsp;·&nbsp; ${link(order.returnsPage, "Returns and faults")}`,
      ),
      para(
        "If anything looks wrong, reply to this email and quote your order reference.",
      ),
    ].join(""),
  ),
});

export const shippingEmail = (
  to: string,
  shop: string,
  tracking: {
    url: string | null;
    number: string | null;
    carrier: string | null;
  },
): Email => ({
  to,
  subject: `Your ${shop} order has shipped`,
  text: [
    "Your order has left the printer.",
    "",
    tracking.url
      ? `Track it here: ${tracking.url}`
      : "Tracking was not provided for this parcel.",
    tracking.number
      ? `Tracking number: ${tracking.number}${tracking.carrier ? ` (${tracking.carrier})` : ""}`
      : "",
    "",
    "If anything is wrong when it arrives, reply to this email.",
    "",
    shop,
  ]
    .filter((line, index, lines) => line !== "" || lines[index - 1] !== "")
    .join("\n"),
  html: frame(
    shop,
    "Your order has shipped",
    [
      para("Your order has left the printer and is on its way."),
      tracking.url
        ? button(tracking.url, "Track your parcel")
        : para("Tracking was not provided for this parcel."),
      tracking.number
        ? `${label("Tracking number")}<p style="margin:0 0 20px;font:15px/1.4 ${MONO};color:${INK}">${escapeHtml(tracking.number)}${tracking.carrier ? ` <span style="color:${MUTED}">(${escapeHtml(tracking.carrier)})</span>` : ""}</p>`
        : "",
      para("If anything is wrong when it arrives, reply to this email."),
    ].join(""),
  ),
});

/**
 * Sends one email through Resend. The idempotency key means a repeated call
 * for the same event (Stripe and Printful both retry) sends nothing twice.
 */
export async function sendEmail(
  email: Email,
  idempotencyKey: string,
  config: SendConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (!EMAIL_PATTERN.test(email.to)) throw new EmailError("Not an address.");
  let response: Response;
  try {
    response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "User-Agent": "unattended-store/1.0",
        "Idempotency-Key": idempotencyKey.slice(0, 256),
      },
      body: JSON.stringify({
        from: config.from,
        to: [email.to],
        subject: email.subject,
        text: email.text,
        html: email.html,
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new EmailError("Could not reach the email service.");
  }
  if (!response.ok)
    throw new EmailError(
      `The email service refused (${response.status}).`,
      response.status,
    );
}
