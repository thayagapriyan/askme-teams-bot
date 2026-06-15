import { randomUUID } from 'crypto';
import { A2AClient } from '@a2a-js/sdk/client';

/**
 * A replyProvider takes the user's (mention-stripped) text and returns the
 * text to reply with in Teams. This is the single seam between the
 * Teams-facing bot and the backend agent.
 */
export type ReplyProvider = (input: {
  text: string;
  conversationId: string;
  userName: string;
}) => Promise<string>;

/**
 * Iteration 1 fallback: echo, so you can SEE the bot trigger on @mention
 * without any backend wired up. Used when A2A_CARD_URL is not set.
 */
export const echoReplyProvider: ReplyProvider = async ({ text, userName }) => {
  return `✅ I got your message, ${userName}:\n\n> ${text}`;
};

/**
 * A2A reply provider: forwards the user's text to a remote A2A server
 * (e.g. your AWS Bedrock AgentCore agent exposed over A2A) and returns its
 * text answer. Uses the direct A2AClient (no LLM/ChatPrompt orchestration) —
 * deterministic pass-through.
 *
 * @param cardUrl  The remote agent card, e.g.
 *                 https://<agentcore-host>/a2a/.well-known/agent-card.json
 */
export function createA2AReplyProvider(cardUrl: string): ReplyProvider {
  // Lazily create one client per process; reused across messages.
  let clientPromise: Promise<A2AClient> | null = null;
  const getClient = () => {
    if (!clientPromise) clientPromise = A2AClient.fromCardUrl(cardUrl);
    return clientPromise;
  };

  return async ({ text }) => {
    const client = await getClient();
    const response = await client.sendMessage({
      message: {
        messageId: randomUUID(),
        role: 'user',
        parts: [{ kind: 'text', text }],
        kind: 'message',
      },
    });

    return extractText(response) ?? "The agent didn't return any text.";
  };
}

/**
 * Pull plain text out of an A2A sendMessage result. The result may be a
 * Message (parts) or a Task (status/artifacts); we handle the common shapes
 * defensively since the A2A SDK is still pre-1.0.
 */
function extractText(response: unknown): string | undefined {
  const collectParts = (parts: any[]): string =>
    parts
      .filter((p) => p?.kind === 'text' && typeof p.text === 'string')
      .map((p) => p.text)
      .join('')
      .trim();

  const r: any = response;

  // Direct Message response: { kind: 'message', parts: [...] }
  if (Array.isArray(r?.parts)) {
    const t = collectParts(r.parts);
    if (t) return t;
  }

  // Task response: status message and/or artifacts carry the text.
  const statusParts = r?.status?.message?.parts;
  if (Array.isArray(statusParts)) {
    const t = collectParts(statusParts);
    if (t) return t;
  }

  if (Array.isArray(r?.artifacts)) {
    const t = r.artifacts
      .flatMap((a: any) => (Array.isArray(a?.parts) ? a.parts : []))
      .filter((p: any) => p?.kind === 'text')
      .map((p: any) => p.text)
      .join('')
      .trim();
    if (t) return t;
  }

  return undefined;
}
