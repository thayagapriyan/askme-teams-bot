import { ReplyProvider } from './replyProvider';
import { buildA2ARequestBody, parseA2AResponseText, toSessionId } from './a2aShared';

/**
 * Calls an AWS Bedrock AgentCore agent deployed as an A2A server that is
 * configured for OAuth inbound auth.
 *
 * Flow:
 *   1. Get an access token from the OAuth token endpoint using the
 *      client-credentials grant (machine-to-machine).
 *   2. POST the A2A JSON-RPC request to the AgentCore invoke URL with
 *      Authorization: Bearer <token>.
 *
 * Tokens are cached in-process and refreshed shortly before they expire.
 */
export function createAgentCoreOAuthProvider(opts: {
  /** AgentCore invocation URL (POST target). */
  invokeUrl: string;
  /** OAuth token endpoint, e.g.
   *  https://<domain>.auth.us-east-1.amazoncognito.com/oauth2/token */
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  /** Optional space-separated scopes (Cognito M2M usually needs a custom scope). */
  scope?: string;
}): ReplyProvider {
  const { invokeUrl, tokenUrl, clientId, clientSecret, scope } = opts;

  let cached: { token: string; expiresAt: number } | null = null;

  async function getToken(): Promise<string> {
    const now = Date.now();
    if (cached && now < cached.expiresAt) return cached.token;

    const form = new URLSearchParams();
    form.set('grant_type', 'client_credentials');
    if (scope) form.set('scope', scope);

    // client_secret_basic: credentials in the Authorization header.
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

    const res = await fetch(tokenUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: `Basic ${basic}`,
        accept: 'application/json',
      },
      body: form.toString(),
    });

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(
        `OAuth token request failed: HTTP ${res.status} ${res.statusText} — ${rawText.slice(0, 500)}`
      );
    }

    const data = JSON.parse(rawText) as {
      access_token: string;
      expires_in?: number;
    };
    const ttlMs = (data.expires_in ?? 3600) * 1000;
    // Refresh 60s early to avoid using a token that expires mid-request.
    cached = { token: data.access_token, expiresAt: now + ttlMs - 60_000 };
    return cached.token;
  }

  return async ({ text, conversationId }) => {
    const token = await getToken();
    const sessionId = toSessionId(conversationId);
    const body = buildA2ARequestBody(text);

    const res = await fetch(invokeUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        authorization: `Bearer ${token}`,
        'X-Amzn-Bedrock-AgentCore-Runtime-Session-Id': sessionId,
      },
      body,
    });

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(
        `AgentCore A2A (OAuth) failed: HTTP ${res.status} ${res.statusText} — ${rawText.slice(0, 500)}`
      );
    }

    const reply = parseA2AResponseText(rawText);
    if (!reply) {
      console.warn('AgentCore A2A: no text in response:', rawText.slice(0, 500));
      return "The agent didn't return any text.";
    }
    return reply;
  };
}
