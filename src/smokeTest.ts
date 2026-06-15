import 'dotenv/config';
import { ReplyProvider } from './replyProvider';
import { createAgentCoreA2AProvider } from './agentCoreA2A';
import { createAgentCoreOAuthProvider } from './agentCoreOAuth';

/**
 * Standalone smoke test: send one message straight to the AgentCore backend,
 * bypassing Teams. Uses the same provider selection as index.ts.
 *   npx ts-node src/smokeTest.ts "your prompt here"
 */
(async () => {
  const invokeUrl = process.env.AGENTCORE_INVOKE_URL?.trim();
  const region = process.env.AWS_REGION?.trim() || 'us-east-1';
  if (!invokeUrl) {
    console.error('AGENTCORE_INVOKE_URL is not set in .env');
    process.exit(1);
  }

  const tokenUrl = process.env.AGENTCORE_OAUTH_TOKEN_URL?.trim();
  const clientId = process.env.AGENTCORE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.AGENTCORE_OAUTH_CLIENT_SECRET?.trim();
  const scope = process.env.AGENTCORE_OAUTH_SCOPE?.trim();

  let provider: ReplyProvider;
  let mode: string;
  if (tokenUrl && clientId && clientSecret) {
    provider = createAgentCoreOAuthProvider({ invokeUrl, tokenUrl, clientId, clientSecret, scope });
    mode = 'OAuth bearer';
  } else {
    provider = createAgentCoreA2AProvider({ invokeUrl, region });
    mode = `SigV4 (${region})`;
  }

  const prompt = process.argv.slice(2).join(' ') || 'Hello, what can you do?';
  console.log(`→ Sending to AgentCore [${mode}]:`, JSON.stringify(prompt));
  try {
    const reply = await provider({
      text: prompt,
      conversationId: 'smoke-test-conversation',
      userName: 'tester',
    });
    console.log('\n✅ Agent replied:\n');
    console.log(reply);
  } catch (err) {
    console.error('\n❌ Call failed:\n', err);
    process.exit(1);
  }
})();
