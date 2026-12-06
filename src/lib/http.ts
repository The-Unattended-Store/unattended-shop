/** Shared request guards for the JSON API routes. */
export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
    public headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

export const json = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });

/** Rejects requests that did not come from this site's own pages. */
export function assertSameOrigin(request: Request): void {
  const reject = () => {
    throw new RequestError("Open this from the shop itself.", 403);
  };
  if (request.headers.get("sec-fetch-site") === "cross-site") reject();
  const origin = request.headers.get("origin");
  if (!origin) return;
  const target = new URL(request.url);
  let expectedOrigin = target.origin;
  const host = request.headers.get("host");
  if (host && host !== target.host) {
    // Next dev normalises request.url to localhost even when the browser uses
    // 127.0.0.1. Permit only a matching loopback Host, protocol and port in dev;
    // never derive a public origin from untrusted forwarded headers.
    let incoming: URL;
    try {
      incoming = new URL(`${target.protocol}//${host}`);
    } catch {
      reject();
      return;
    }
    const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
    if (
      process.env.NODE_ENV !== "development" ||
      !loopback.has(target.hostname) ||
      !loopback.has(incoming.hostname) ||
      incoming.host !== host ||
      incoming.username ||
      incoming.password ||
      incoming.pathname !== "/" ||
      incoming.search ||
      incoming.hash ||
      incoming.port !== target.port
    )
      reject();
    expectedOrigin = incoming.origin;
  }
  if (origin !== expectedOrigin) reject();
}

/** The origin the customer is actually on, after assertSameOrigin has passed. */
export function requestOrigin(request: Request): string {
  return request.headers.get("origin") ?? new URL(request.url).origin;
}

/** Reads a size-capped JSON body. */
export async function readJsonBody(
  request: Request,
  limit: number,
): Promise<unknown> {
  if (
    !/^application\/json(?:\s*;|$)/i.test(
      request.headers.get("content-type") ?? "",
    )
  )
    throw new RequestError("Send the request as JSON.", 415);
  const text = await readTextBody(request, limit);
  try {
    return JSON.parse(text);
  } catch {
    throw new RequestError("The request contains invalid JSON.", 400);
  }
}

/** Reads a size-capped raw body. Webhook signatures are checked against this exact text. */
export async function readTextBody(
  request: Request,
  limit: number,
): Promise<string> {
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > limit)
    throw new RequestError("The request is too large.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError("The request is empty.", 400);
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new RequestError("The request is too large.", 413);
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new RequestError("The request is not valid UTF-8.", 400);
  }
}
