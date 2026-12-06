import {
  ChatInputError,
  getChatConfig,
  readMessages,
  runChat,
} from "@/lib/chat";
import { assertSameOrigin, json, readJsonBody, RequestError } from "@/lib/http";
import { clientKey } from "@/lib/ratelimit";
import { SITE } from "@/lib/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * One visitor message in, one reply out. The model is called from here only;
 * the browser never sees a key or talks to anyone but this site. Nothing the
 * visitor writes is stored.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const config = getChatConfig();
    // Switched off, or no key: there is no chat, and no hint of one.
    if (!config) return json({ error: "Not found." }, 404);
    assertSameOrigin(request);
    const body = await readJsonBody(request, 16_384);
    const fields =
      body && typeof body === "object" && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : {};
    const messages = readMessages(fields.messages);
    const visitor =
      typeof fields.visitor === "string" &&
      /^[A-Za-z0-9-]{8,64}$/.test(fields.visitor)
        ? fields.visitor
        : "none";
    const result = await runChat(messages, {
      config,
      address: clientKey(request.headers),
      visitor,
    });
    return json(
      { reply: result.reply, unavailable: result.unavailable },
      result.outcome === "limited" ? 429 : 200,
      result.retryAfterSeconds
        ? { "Retry-After": String(result.retryAfterSeconds) }
        : {},
    );
  } catch (error) {
    if (error instanceof RequestError)
      return json({ error: error.message }, error.status, error.headers);
    if (error instanceof ChatInputError)
      return json({ error: error.message }, 400);
    console.error("[chat] failed");
    return json(
      {
        reply: `Chat is unavailable right now. Email ${SITE.email} and a person will reply.`,
        unavailable: true,
      },
      200,
    );
  }
}
