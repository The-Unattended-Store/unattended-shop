import { liveActivity } from "./activity";
import { getChatConfig } from "./chat";
import { dashboardOn } from "./dashboard";
import { getSendConfig } from "./email";
import { getKitFileConfig, kitSales } from "./kit";
import { setting } from "./setting";
import { licenceReady } from "./licence";
import { getResendConfig } from "./resend";
import { holdingMode, indexingAllowed } from "./site";
import { commerceMode, getStripeConfig } from "./stripe";
import { getSupabaseConfig } from "./supabase";

type Env = Record<string, string | undefined>;

export type HealthReport = {
  ok: true;
  /** demo: no payment taken. test: Stripe test mode. live: real money. misconfigured: a key is set but unusable. */
  mode: "demo" | "test" | "live" | "misconfigured";
  holding: boolean;
  indexing: boolean;
  kitSales: "waitlist" | "open";
  /** Whether each connection is set up. Never the values themselves. */
  connections: Record<string, boolean>;
  emails: {
    kitDelivery: boolean;
    orderConfirmation: boolean;
    shipping: boolean;
  };
};

const set = (env: Env, name: string, min = 1) =>
  (env[name]?.trim().length ?? 0) >= min;

export function healthReport(env: Env = process.env): HealthReport {
  let mode: HealthReport["mode"] = "demo";
  if (commerceMode(env) === "stripe") {
    try {
      mode = getStripeConfig(env).live ? "live" : "test";
    } catch {
      mode = "misconfigured";
    }
  }
  let waitlist = false;
  try {
    waitlist = getResendConfig(env) !== null;
  } catch {
    waitlist = false;
  }
  return {
    ok: true,
    mode,
    holding: holdingMode(env),
    indexing: indexingAllowed(env),
    kitSales: kitSales(env),
    connections: {
      stripeKey: set(env, "STRIPE_SECRET_KEY"),
      stripeWebhook: set(env, "STRIPE_WEBHOOK_SECRET"),
      licenceSecret: licenceReady(env),
      kitFile: getKitFileConfig(env) !== null,
      waitlist,
      kitWaitlist:
        set(env, "RESEND_API_KEY") &&
        Boolean(setting(env, "RESEND_DIGITAL_SEGMENT_ID")?.trim()),
      printful: set(env, "PRINTFUL_API_TOKEN"),
      printfulWebhook: set(env, "PRINTFUL_WEBHOOK_TOKEN", 24),
      sweep: set(env, "HARNESS_CRON_SECRET", 24),
      chat: getChatConfig(env) !== null,
      supabase: getSupabaseConfig(env) !== null,
      liveWindow: liveActivity(env) !== "off",
      dashboard: dashboardOn(env),
    },
    emails: {
      kitDelivery: getSendConfig("kit-delivery", env) !== null,
      orderConfirmation: getSendConfig("order-confirmation", env) !== null,
      shipping: getSendConfig("shipping", env) !== null,
    },
  };
}
