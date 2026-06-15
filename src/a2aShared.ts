import { randomUUID } from 'crypto';

/** Build the A2A JSON-RPC 2.0 "message/send" request body for a text prompt. */
export function buildA2ARequestBody(text: string): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id: randomUUID(),
    method: 'message/send',
    params: {
      message: {
        role: 'user',
        parts: [{ kind: 'text', text }],
        messageId: randomUUID(),
        kind: 'message',
      },
    },
  });
}

/** AgentCore session id must be >= 33 chars. Derive a stable id per Teams thread. */
export function toSessionId(conversationId: string): string {
  const base = `teams-${conversationId}`.replace(/[^A-Za-z0-9_-]/g, '-');
  return base.length >= 33 ? base : (base + '-' + randomUUID()).slice(0, 80);
}

/**
 * Parse an AgentCore A2A response body (JSON or SSE) and extract the agent's
 * text. Returns undefined if no text could be found.
 */
export function parseA2AResponseText(rawText: string): string | undefined {
  let json: unknown;
  try {
    json = JSON.parse(rawText);
  } catch {
    json = parseSse(rawText);
  }
  return extractText(json);
}

/** Collect "data: {json}" lines from an SSE body into the last JSON object. */
function parseSse(raw: string): unknown {
  const datas = raw
    .split(/\r?\n/)
    .filter((l) => l.startsWith('data:'))
    .map((l) => l.slice(5).trim())
    .filter(Boolean);
  for (let i = datas.length - 1; i >= 0; i--) {
    try {
      return JSON.parse(datas[i]);
    } catch {
      /* keep looking */
    }
  }
  return undefined;
}

/** Pull plain text out of a JSON-RPC A2A response (result / message / task). */
function extractText(json: unknown): string | undefined {
  const collect = (parts: any[]): string =>
    (parts ?? [])
      .filter((p) => p?.kind === 'text' && typeof p.text === 'string')
      .map((p) => p.text)
      .join('')
      .trim();

  const r: any = json;
  const result = r?.result ?? r; // unwrap JSON-RPC envelope if present

  if (Array.isArray(result?.artifacts)) {
    const t = result.artifacts.flatMap((a: any) => collect(a?.parts)).join('').trim();
    if (t) return t;
  }
  if (Array.isArray(result?.parts)) {
    const t = collect(result.parts);
    if (t) return t;
  }
  const statusParts = result?.status?.message?.parts;
  if (Array.isArray(statusParts)) {
    const t = collect(statusParts);
    if (t) return t;
  }
  if (r?.error?.message) return `Agent error: ${r.error.message}`;

  return undefined;
}
