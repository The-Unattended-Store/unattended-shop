import Anthropic from "@anthropic-ai/sdk";
import { lookupOrders } from "../../harness/tools/order-lookup";
import { chatSystemPrompt, escalation } from "./chat-facts";
import { readReference, sameReference, showReference } from "./order-ref";
import { normaliseEmail } from "./resend";
import { SITE } from "./site";

/**
 * The site chat: a narrow assistant on the shop's pages.
 *
 * It answers from a fixed set of facts and can check one order's status. It
 * has exactly one tool, and that tool's rule (the reference and the email
 * must both match) is enforced here in code, never by the model. It cannot
 * refund, change, cancel or send anything, because nothing here can.
 *
 * Off unless SITE_CHAT=on and a key is set. Every limit is in this file.
 * Nothing a visitor writes is stored; the log line for a message is counts.
 */
type Env = Record<string, string | undefined>;

export type ChatConfig = {
  apiKey: string;
  model: string;
  /** Model calls allowed across all visitors in a day, per server instance. */
  dailyCap: number;
};

export const DEFAULT_CHAT_MODEL = "claude-haiku-5-5";

const whole = (value: string | undefined, fallback: number, max: number) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= max
    ? parsed
    : fallback;
};

/** The chat's settings, or null when it is switched off or has no key. */
export function getChatConfig(env: Env = process.env): ChatConfig | null {
  if (env.SITE_CHAT !== "on") return null;
  const apiKey = env.ANTHROPIC_API_KEY?.trim() ?? "";
  if (!apiKey) return null;
  const model = env.SITE_CHAT_MODEL?.trim() ?? "";
  return {
    apiKey,
    model: /^[a-z0-9][a-z0-9.-]{2,63}$/.test(model)
      ? model
      : DEFAULT_CHAT_MODEL,
    dailyCap: whole(env.SITE_CHAT_DAILY_CAP, 300, 100_000),
  };
}

// --- limits ---

export const CHAT_LIMITS = {
  /** Characters in one visitor message. */
  messageLength: 500,
  /** Earlier messages sent along with a new one. Older ones are dropped. */
  history: 10,
  /** Characters in one earlier assistant message. */
  replyLength: 1500,
  perAddressPerMinute: 6,
  perAddressPerDay: 40,
  perVisitorPerDay: 30,
  /** Order look-ups that found nothing, per address per hour. */
  failedLookupsPerHour: 4,
  /** Order look-ups that found nothing, across everyone, per day. */
  failedLookupsPerDay: 60,
  /** Model calls for one visitor message: the answer, plus look-ups. */
  callsPerMessage: 3,
} as const;

type Window = { count: number; resetAt: number };

/** A counter per key over a fixed window, held in memory. */
function createCounter(windowMs: number) {
  const windows = new Map<string, Window>();
  const live = (key: string, now: number) => {
    const current = windows.get(key);
    return current && current.resetAt > now ? current : null;
  };
  return {
    count: (key: string, now: number) => live(key, now)?.count ?? 0,
    add(key: string, now: number) {
      const current = live(key, now);
      if (current) current.count += 1;
      else {
        if (windows.size >= 5000) windows.clear();
        windows.set(key, { count: 1, resetAt: now + windowMs });
      }
    },
    retryAfter: (key: string, now: number) =>
      Math.max(1, Math.ceil(((live(key, now)?.resetAt ?? now) - now) / 1000)),
  };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * The chat's counters. Held in memory, like the site's other rate limits: on
 * a host that runs several instances each keeps its own, so these slow abuse
 * down and cap an instance's spend; they are not an exact global total. The
 * hard ceiling on spend is the limit set on the API key itself.
 */
export function createChatLimits() {
  return {
    addressMinute: createCounter(MINUTE),
    addressDay: createCounter(DAY),
    visitorDay: createCounter(DAY),
    calls: createCounter(DAY),
    failedHour: createCounter(HOUR),
    failedDay: createCounter(DAY),
  };
}
export type ChatLimits = ReturnType<typeof createChatLimits>;
export const chatLimits = createChatLimits();

// --- order status ---

/** All a visitor is ever told about an order. No address, no amount, no payment detail. */
export type PublicOrder = {
  reference: string;
  what: "tees" | "kit";
  items: string;
  status:
    | "refunded"
    | "payment not completed"
    | "paid"
    | "paid, waiting for a person to check it before it is printed"
    | "with the printer"
    | "shipped"
    | "needs a person to look at it";
  /** The parcel's tracking link, once shipped. */
  tracking: string | null;
};

export type OrderAnswer =
  | { found: true; order: PublicOrder }
  | { found: false }
  | { unavailable: true };

const httpsUrl = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.toString()
      : null;
  } catch {
    return null;
  }
};

function publicStatus(order: {
  kind: "kit" | "tees";
  paid: boolean;
  refunded: boolean;
  printer?: string;
  tracking?: string | null;
}): PublicOrder["status"] {
  if (order.refunded) return "refunded";
  if (!order.paid) return "payment not completed";
  if (order.kind === "kit") return "paid";
  switch (order.printer) {
    case "fulfilled":
      return "shipped";
    case "partial":
      return httpsUrl(order.tracking) ? "shipped" : "with the printer";
    case "pending":
    case "inprocess":
      return "with the printer";
    case "draft":
    case "not at the printer":
      return "paid, waiting for a person to check it before it is printed";
    default:
      // failed, canceled, onhold, unknown: not something to guess about.
      return "needs a person to look at it";
  }
}

/**
 * One order's status, only when the reference and the checkout email both
 * match. The email decides which orders are fetched at all; the reference
 * picks one of them. A wrong reference and a wrong email look the same.
 */
export async function trackOrder(
  reference: unknown,
  email: unknown,
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<OrderAnswer> {
  const wanted = readReference(reference);
  const address = normaliseEmail(email);
  if (!wanted || !address) return { found: false };
  // Read-only keys if the host has them; otherwise the shop's own. Either
  // way this code only ever reads.
  const keys = {
    HARNESS_STRIPE_KEY: env.HARNESS_STRIPE_KEY?.trim() || env.STRIPE_SECRET_KEY,
    HARNESS_PRINTFUL_TOKEN:
      env.HARNESS_PRINTFUL_TOKEN?.trim() || env.PRINTFUL_API_TOKEN,
  };
  const orders = await lookupOrders(address, "UTC", keys, fetchImpl);
  if (!orders.available) return { unavailable: true };
  const order = orders.value.find((candidate) =>
    sameReference(candidate.reference, wanted),
  );
  if (!order) return { found: false };
  const status = publicStatus(order);
  return {
    found: true,
    order: {
      reference: showReference(order.reference),
      what: order.kind,
      items: order.items,
      status,
      tracking: status === "shipped" ? httpsUrl(order.tracking) : null,
    },
  };
}

// --- the conversation ---

export type ChatMessage = { role: "user" | "assistant"; content: string };

export class ChatInputError extends Error {}

/** Reads the conversation the browser sent. Throws on anything out of shape or over a limit. */
export function readMessages(input: unknown): ChatMessage[] {
  if (!Array.isArray(input) || !input.length || input.length > 40)
    throw new ChatInputError("Send a message.");
  const messages = input.map((entry): ChatMessage => {
    const item =
      entry && typeof entry === "object"
        ? (entry as Record<string, unknown>)
        : {};
    const content = typeof item.content === "string" ? item.content.trim() : "";
    if ((item.role !== "user" && item.role !== "assistant") || !content)
      throw new ChatInputError("Send a message.");
    if (
      content.length >
      (item.role === "user"
        ? CHAT_LIMITS.messageLength
        : CHAT_LIMITS.replyLength)
    )
      throw new ChatInputError(
        `Keep a message under ${CHAT_LIMITS.messageLength} characters.`,
      );
    return { role: item.role, content };
  });
  if (messages[messages.length - 1].role !== "user")
    throw new ChatInputError("Send a message.");
  // Keep the newest messages, starting from a visitor's message.
  const recent = messages.slice(-(CHAT_LIMITS.history + 1));
  while (recent[0].role !== "user") recent.shift();
  return recent;
}

const unavailableReply = () =>
  `Chat is unavailable right now. Email ${SITE.email} and a person will reply.`;

/**
 * A last check on what the model wrote, in code. A reply may name only the
 * shop's own email address, and may link only to the shop itself or to a
 * tracking link the look-up returned during this message. Anything else is
 * replaced with the contact line, so a visitor's text cannot turn the chat
 * into a way to hand out someone else's address or link.
 */
export function safeReply(text: string, allowedLinks: string[] = []): string {
  const reply = text.trim().slice(0, 1200);
  if (!reply) return escalation();
  const emails = reply.match(/[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+/g) ?? [];
  if (
    emails.some(
      (email) => email.replace(/[.!?]+$/, "").toLowerCase() !== SITE.email,
    )
  )
    return escalation();
  const links = reply.match(/\b(?:https?:\/\/|www\.)[^\s<>()"']+/gi) ?? [];
  for (const raw of links) {
    const link = raw.replace(/[.,!?;:]+$/, "");
    if (allowedLinks.includes(link)) continue;
    let host = "";
    try {
      host = new URL(link.startsWith("www.") ? `https://${link}` : link)
        .hostname;
    } catch {
      return escalation();
    }
    if (host !== SITE.domain && host !== `www.${SITE.domain}`)
      return escalation();
  }
  return reply;
}

export const ORDER_TOOL: Anthropic.Tool = {
  name: "order_status",
  description:
    "Look up the status of one order. Needs the order reference and the email address used at checkout, exactly as the visitor gave them. Returns the status only when both match the same order. It cannot change, cancel or refund anything.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["reference", "email"],
    properties: {
      reference: {
        type: "string",
        description:
          "The order reference: eight letters and numbers, often written in two groups with a hyphen.",
      },
      email: {
        type: "string",
        description: "The email address used at checkout.",
      },
    },
  },
};

export type CreateMessage = (
  params: Anthropic.MessageCreateParamsNonStreaming,
) => Promise<Anthropic.Message>;

const defaultCreate = (config: ChatConfig): CreateMessage => {
  const client = new Anthropic({
    apiKey: config.apiKey,
    maxRetries: 1,
    timeout: 20_000,
  });
  return (params) => client.messages.create(params);
};

export type ChatDeps = {
  config: ChatConfig;
  /** The caller's address, for the per-address limits. */
  address: string;
  /** An id the visitor's browser made up for this visit. Not trusted; one more limit. */
  visitor: string;
  limits?: ChatLimits;
  now?: number;
  create?: CreateMessage;
  track?: (reference: unknown, email: unknown) => Promise<OrderAnswer>;
  log?: (line: string) => void;
};

export type ChatOutcome =
  "answered" | "limited" | "capped" | "refused" | "failed";

export type ChatResult = {
  reply: string;
  outcome: ChatOutcome;
  /** True when the widget should stop offering chat for now. */
  unavailable: boolean;
  retryAfterSeconds?: number;
};

/** Answers one visitor message. Never throws for a model or look-up failure; it says chat is unavailable. */
export async function runChat(
  messages: ChatMessage[],
  deps: ChatDeps,
): Promise<ChatResult> {
  const limits = deps.limits ?? chatLimits;
  const now = deps.now ?? Date.now();
  const create = deps.create ?? defaultCreate(deps.config);
  const track =
    deps.track ?? ((reference, email) => trackOrder(reference, email));
  const stats = { calls: 0, lookups: 0, found: 0 };
  const finish = (
    outcome: ChatOutcome,
    reply: string,
    extra: Partial<ChatResult> = {},
  ): ChatResult => {
    // Counts only. Nothing the visitor wrote, and nothing about an order.
    (deps.log ?? console.log)(
      `[chat] ${JSON.stringify({ outcome, ...stats })}`,
    );
    return { reply, outcome, unavailable: false, ...extra };
  };

  // --- per-visitor and per-address limits ---
  const address = `a:${deps.address}`;
  const visitor = `v:${deps.visitor}`;
  const over = [
    [limits.addressMinute, address, CHAT_LIMITS.perAddressPerMinute],
    [limits.addressDay, address, CHAT_LIMITS.perAddressPerDay],
    [limits.visitorDay, visitor, CHAT_LIMITS.perVisitorPerDay],
  ] as const;
  for (const [counter, key, limit] of over)
    if (counter.count(key, now) >= limit)
      return finish(
        "limited",
        `That is a lot of messages. Try again later, or email ${SITE.email}.`,
        { retryAfterSeconds: counter.retryAfter(key, now) },
      );
  for (const [counter, key] of over) counter.add(key, now);

  const conversation: Anthropic.MessageParam[] = messages.map((message) => ({
    role: message.role,
    content: message.content,
  }));
  const trackingLinks: string[] = [];

  for (let call = 0; call < CHAT_LIMITS.callsPerMessage; call += 1) {
    // --- the daily cap on model calls ---
    if (limits.calls.count("all", now) >= deps.config.dailyCap)
      return finish("capped", unavailableReply(), { unavailable: true });
    limits.calls.add("all", now);
    stats.calls += 1;

    let response: Anthropic.Message;
    try {
      response = await create({
        model: deps.config.model,
        max_tokens: 2000,
        output_config: { effort: "low" },
        system: [
          {
            type: "text",
            text: chatSystemPrompt(),
            cache_control: { type: "ephemeral" },
          },
        ],
        tools: [ORDER_TOOL],
        messages: conversation,
      });
    } catch (error) {
      // A full quota or a bad key means chat is down for everyone; say so once.
      const down =
        error instanceof Anthropic.AuthenticationError ||
        error instanceof Anthropic.PermissionDeniedError ||
        error instanceof Anthropic.RateLimitError;
      return finish("failed", unavailableReply(), { unavailable: down });
    }

    if (response.stop_reason === "refusal")
      return finish("refused", escalation());

    const calls = response.content.filter(
      (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
    );
    if (response.stop_reason !== "tool_use" || !calls.length) {
      const text = response.content
        .filter((block): block is Anthropic.TextBlock => block.type === "text")
        .map((block) => block.text)
        .join("\n");
      return finish("answered", safeReply(text, trackingLinks));
    }

    conversation.push({ role: "assistant", content: response.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const use of calls) {
      const reply = (value: unknown, isError = false) => {
        results.push({
          type: "tool_result",
          tool_use_id: use.id,
          content: JSON.stringify(value),
          ...(isError ? { is_error: true } : {}),
        });
      };
      if (use.name !== ORDER_TOOL.name) {
        reply({ error: "There is no such tool." }, true);
        continue;
      }
      // Guessing references is slowed per address and capped for everyone.
      if (
        limits.failedHour.count(address, now) >=
          CHAT_LIMITS.failedLookupsPerHour ||
        limits.failedDay.count("all", now) >= CHAT_LIMITS.failedLookupsPerDay
      ) {
        reply({
          blocked: true,
          tell_the_visitor: `Too many look-ups that found nothing. Email ${SITE.email} with the order reference.`,
        });
        continue;
      }
      const input =
        use.input && typeof use.input === "object"
          ? (use.input as Record<string, unknown>)
          : {};
      stats.lookups += 1;
      let answer: OrderAnswer;
      try {
        answer = await track(input.reference, input.email);
      } catch {
        answer = { unavailable: true };
      }
      if ("unavailable" in answer) {
        reply({
          unavailable: true,
          tell_the_visitor: `Order status cannot be checked right now. Email ${SITE.email} with the order reference.`,
        });
      } else if (!answer.found) {
        limits.failedHour.add(address, now);
        limits.failedDay.add("all", now);
        reply({
          found: false,
          tell_the_visitor:
            "No order matches that reference and email address together.",
        });
      } else {
        stats.found += 1;
        if (answer.order.tracking) trackingLinks.push(answer.order.tracking);
        reply({ found: true, order: answer.order });
      }
    }
    conversation.push({ role: "user", content: results });
  }
  // Still asking for look-ups after the last allowed call.
  return finish("answered", escalation());
}
