import { SignatureV4 } from '@smithy/signature-v4';
import { HttpRequest } from '@smithy/protocol-http';
import { Sha256 } from '@aws-crypto/sha256-js';
import { fromNodeProviderChain } from '@aws-sdk/credential-providers';
import { ReplyProvider } from './replyProvider';
import { buildA2ARequestBody, parseA2AResponseText, toSessionId } from './a2aShared';

/**
 * Calls an AWS Bedrock AgentCore agent deployed as an A2A server, authenticating
 * with AWS SigV4 (service: "bedrock-agentcore").
 *
 * Use this when the agent's runtime is configured for SigV4 inbound auth.
 * If the runtime is configured for OAuth, use createAgentCoreOAuthProvider instead.
 */
export function createAgentCoreA2AProvider(opts: {
  /** Full invocation URL, e.g.
   *  https://bedrock-agentcore.us-east-1.amazonaws.com/runtimes/<escaped-arn>/invocations?qualifier=DEFAULT */
  invokeUrl: string;
  region: string;
}): ReplyProvider {
  const { invokeUrl, region } = opts;
  const url = new URL(invokeUrl);

  const signer = new SignatureV4({
    service: 'bedrock-agentcore',
    region,
    credentials: fromNodeProviderChain(),
    sha256: Sha256,
  });

  return async ({ text, conversationId }) => {
    const sessionId = toSessionId(conversationId);
    const body = buildA2ARequestBody(text);

    const query: Record<string, string> = {};
    url.searchParams.forEach((v, k) => (query[k] = v));

    const request = new HttpRequest({
      method: 'POST',
      protocol: url.protocol,
      hostname: url.hostname,
      path: url.pathname,
      query,
      headers: {
        host: url.hostname,
        'content-type': 'application/json',
        accept: 'application/json',
        'X-Amzn-Bedrock-AgentCore-Runtime-Session-Id': sessionId,
      },
      body,
    });

    const signed = await signer.sign(request);

    const res = await fetch(invokeUrl, {
      method: 'POST',
      headers: signed.headers as Record<string, string>,
      body,
    });

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(
        `AgentCore A2A (SigV4) failed: HTTP ${res.status} ${res.statusText} — ${rawText.slice(0, 500)}`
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
