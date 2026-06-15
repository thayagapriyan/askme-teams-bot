import 'dotenv/config';
import http from 'http';
import express from 'express';
import { App, ExpressAdapter } from '@microsoft/teams.apps';
import {
  ReplyProvider,
  echoReplyProvider,
  createA2AReplyProvider,
} from './replyProvider';
import { createAgentCoreA2AProvider } from './agentCoreA2A';
import { createAgentCoreOAuthProvider } from './agentCoreOAuth';

// --- Pick the backend ---------------------------------------------------
// Priority:
//   1. AGENTCORE_INVOKE_URL + OAUTH creds -> OAuth-bearer A2A call to AgentCore
//   2. AGENTCORE_INVOKE_URL + AUTH=sigv4  -> SigV4-signed A2A call to AgentCore
//   3. A2A_CARD_URL set                   -> plain (unauth) A2A agent via card URL
//   4. none                               -> ECHO mode (just see the bot trigger)
const agentCoreUrl = process.env.AGENTCORE_INVOKE_URL?.trim();
const cardUrl = process.env.A2A_CARD_URL?.trim();
const awsRegion = process.env.AWS_REGION?.trim() || 'us-east-1';

const oauthTokenUrl = process.env.AGENTCORE_OAUTH_TOKEN_URL?.trim();
const oauthClientId = process.env.AGENTCORE_OAUTH_CLIENT_ID?.trim();
const oauthClientSecret = process.env.AGENTCORE_OAUTH_CLIENT_SECRET?.trim();
const oauthScope = process.env.AGENTCORE_OAUTH_SCOPE?.trim();

let backendLabel: string;
let replyProvider: ReplyProvider;
if (agentCoreUrl && oauthTokenUrl && oauthClientId && oauthClientSecret) {
  replyProvider = createAgentCoreOAuthProvider({
    invokeUrl: agentCoreUrl,
    tokenUrl: oauthTokenUrl,
    clientId: oauthClientId,
    clientSecret: oauthClientSecret,
    scope: oauthScope,
  });
  backendLabel = 'AgentCore A2A (OAuth bearer)';
} else if (agentCoreUrl) {
  replyProvider = createAgentCoreA2AProvider({ invokeUrl: agentCoreUrl, region: awsRegion });
  backendLabel = `AgentCore A2A (SigV4, ${awsRegion})`;
} else if (cardUrl) {
  replyProvider = createA2AReplyProvider(cardUrl);
  backendLabel = `A2A → ${cardUrl}`;
} else {
  replyProvider = echoReplyProvider;
  backendLabel = 'ECHO (no backend)';
}

// --- Teams app ----------------------------------------------------------
const expressApp = express();
const server = http.createServer(expressApp);
const adapter = new ExpressAdapter(server);

// Credentials come from CLIENT_ID / CLIENT_SECRET in the environment
// (read automatically by the SDK).
const app = new App({ httpServerAdapter: adapter });

app.on('message', async ({ send, activity }) => {
  const isGroup =
    activity.conversation?.isGroup === true ||
    activity.conversation?.conversationType === 'channel' ||
    activity.conversation?.conversationType === 'groupChat';

  const mentioned = botWasMentioned(activity);

  // In a group we only act when @mentioned. In 1:1 there is no mention.
  if (isGroup && !mentioned) return;

  const text = stripBotMention(activity).trim();
  if (!text) {
    await send("I'm here — mention me with a question and I'll respond.");
    return;
  }

  // Typing indicator while the backend works.
  await send({ type: 'typing' });

  const userName = activity.from?.name ?? 'there';

  let reply: string;
  try {
    reply = await replyProvider({
      text,
      conversationId: activity.conversation?.id ?? 'unknown',
      userName,
    });
  } catch (err) {
    console.error('replyProvider failed:', err);
    reply = 'Sorry — I hit an error reaching the agent. Please try again.';
  }

  await send(reply);
});

// --- Helpers ------------------------------------------------------------

/** True if this bot is among the @mentions on the activity. */
function botWasMentioned(activity: any): boolean {
  const botId = activity?.recipient?.id;
  const mentions = (activity?.entities ?? []).filter(
    (e: any) => e?.type === 'mention'
  );
  return mentions.some((m: any) => m?.mentioned?.id === botId);
}

/** Remove the bot's "<at>Name</at>" mention text from the message. */
function stripBotMention(activity: any): string {
  const botId = activity?.recipient?.id;
  let text: string = activity?.text ?? '';
  const mentions = (activity?.entities ?? []).filter(
    (e: any) => e?.type === 'mention' && e?.mentioned?.id === botId
  );
  for (const m of mentions) {
    if (m?.text) {
      // Remove the exact "<at>...</at>" span Teams included for this mention.
      text = text.split(m.text).join('');
    }
  }
  // Also strip any leftover <at>...</at> tags just in case.
  return text.replace(/<at>.*?<\/at>/g, '');
}

// --- Start --------------------------------------------------------------
const port = Number(process.env.PORT) || 3978;

(async () => {
  await app.initialize();
  server.listen(port, () => {
    console.log(`\n✅ Teams bot listening on http://localhost:${port}`);
    console.log(`   Mode: ${backendLabel}`);
    console.log(`   Expose publicly:  ngrok http ${port}`);
    console.log(
      `   Set the bot messaging endpoint to <ngrok-url>/api/messages\n`
    );
  });
})().catch((err) => {
  console.error('Failed to start bot:', err);
  process.exit(1);
});
