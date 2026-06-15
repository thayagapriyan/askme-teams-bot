# AskMe Teams Bot (A2A-native)

A Microsoft Teams bot that replies when you **@mention** it in a group, and forwards
your message to an **A2A-compliant agent** (e.g. your AWS Bedrock AgentCore agent
exposed over the A2A protocol).

Built on the modern **`@microsoft/teams.*`** SDK (Teams AI Library / M365 Agents SDK),
which has **A2A client/server support built in**.

| Iter | Goal | Backend | Status |
| ---- | ---- | ------- | ------ |
| 1 | See the bot trigger on @mention | ECHO | ✅ built |
| **2 (now)** | Forward to AWS Bedrock AgentCore over A2A | SigV4-signed JSON-RPC | ✅ **verified** |
| 3 | (optional) expose THIS bot as an A2A server too | `A2APlugin` agent card | later |

The AgentCore call is **verified working** — `npx ts-node src/smokeTest.ts "What is 47 times 89?"`
returns the agent's real answer.

## How the protocol fits together

```
   Teams ──(Bot Framework Activity Protocol — Microsoft's, unavoidable)──► THIS BOT
                                                                              │
                            A2A JSON-RPC (message/send) + AWS SigV4 signature
                                                                              │
                                                                              ▼
                            POST .../runtimes/<arn>/invocations?qualifier=DEFAULT
                                                                              │
                                                                              ▼
                            AWS Bedrock AgentCore (A2A server, SigV4 inbound auth)
```

- **Teams → this bot** always uses Microsoft's **Activity Protocol** (a public HTTPS
  messaging endpoint). Teams itself does *not* speak A2A — this bot is the bridge.
- **This bot → AgentCore** sends **A2A JSON-RPC** (`message/send`) to the AgentCore
  invocation URL, **SigV4-signed** (service `bedrock-agentcore`) using your AWS
  credentials. AgentCore requires AWS auth, so we sign each request rather than using
  the plain `A2AClient` (which can't sign).

### Auth modes (provider auto-selected in `src/index.ts`)

| Env set | Provider | When |
| ------- | -------- | ---- |
| `AGENTCORE_INVOKE_URL` + OAuth creds | `agentCoreOAuth.ts` | runtime configured for OAuth |
| `AGENTCORE_INVOKE_URL` only | `agentCoreA2A.ts` (SigV4) | runtime configured for SigV4 ← **current** |
| `A2A_CARD_URL` | plain `A2AClient` | non-AWS A2A agent |
| none | echo | iteration 1 |

---

## Run it locally

### 1. Install

```bash
npm install
```

### 2. Configure

```bash
cp .env.example .env
```

Edit `.env`:

```
CLIENT_ID=<your app id>
CLIENT_SECRET=<your client secret>

# Backend = AWS Bedrock AgentCore over A2A (SigV4). Uses your AWS credentials
# (default chain: AWS profile / IAM role / env). No extra OAuth needed.
AGENTCORE_INVOKE_URL=https://bedrock-agentcore.us-east-1.amazonaws.com/runtimes/<escaped-arn>/invocations?qualifier=DEFAULT
AWS_REGION=us-east-1
```

> **Notes:**
> - This SDK reads `CLIENT_ID` / `CLIENT_SECRET` (not `MICROSOFT_APP_ID`).
> - Leave `AGENTCORE_INVOKE_URL` blank to run ECHO mode (no backend).
> - The AgentCore call needs AWS creds resolvable via the default chain — verify with
>   `aws sts get-caller-identity`.

**Test the AgentCore connection without Teams** (recommended first):

```bash
npx ts-node src/smokeTest.ts "What is 47 times 89?"
# → ✅ Agent replied: 47 times 89 is 4,183.
```

### 3. Start

```bash
npm run dev
```

You should see:

```
✅ Teams bot listening on http://localhost:3978
   Mode: AgentCore A2A (SigV4, us-east-1)
```

(With no backend env set, Mode shows `ECHO (no backend)`.)

### 4. Expose with ngrok

```bash
ngrok http 3978
```

Copy the HTTPS URL, e.g. `https://ab12cd34.ngrok-free.app`.

### 5. Register the messaging endpoint

In your **Azure Bot** resource (free tier; same App ID as your registration), set the
**Messaging endpoint** to:

```
https://<your-ngrok-subdomain>.ngrok-free.app/api/messages
```

Add the **Microsoft Teams** channel. (The endpoint path `/api/messages` is the SDK default.)

### 6. Sideload into Teams

1. In `appManifest/manifest.json`, replace both `${{MICROSOFT_APP_ID}}` with your App ID.
2. Zip the **contents** of `appManifest/` (manifest.json + color.png + outline.png at the
   zip root).
3. Teams → **Apps → Manage your apps → Upload a custom app** → pick the zip.
4. Add the bot to a group/team.

### 7. Test 🎉

In the group:

```
@AskMe Bot hello there
```

- **ECHO mode** → `✅ I got your message: hello there`
- **AgentCore mode** → the supervisor agent's real answer.

---

## Project layout

```
src/
  index.ts          # @microsoft/teams.apps App: @mention filter, picks backend provider
  replyProvider.ts  # echo + plain-A2A (A2AClient) providers
  agentCoreA2A.ts   # SigV4-signed A2A call to AgentCore  ← current backend
  agentCoreOAuth.ts # OAuth-bearer A2A call (for the OAuth-configured agent)
  a2aShared.ts      # shared JSON-RPC body builder + response text extractor
  smokeTest.ts      # call the backend directly, no Teams
appManifest/
  manifest.json     # Teams app manifest (sideload) + color.png / outline.png
docs/
  HLD.md            # high-level design
  IDEA.md           # original idea
```

## Switching agents / auth modes

- **Different SigV4 agent**: change `AGENTCORE_INVOKE_URL` in `.env`. No code change.
- **OAuth-configured agent**: also set `AGENTCORE_OAUTH_TOKEN_URL`,
  `AGENTCORE_OAUTH_CLIENT_ID`, `AGENTCORE_OAUTH_CLIENT_SECRET`, `AGENTCORE_OAUTH_SCOPE`;
  `index.ts` auto-switches to the OAuth provider.
- **Non-AWS A2A agent**: set `A2A_CARD_URL` to its agent-card URL.

## Troubleshooting

- **`missing Authorization header (responding 401)` in logs** for a hand-made request is
  *correct* — the SDK validates Bot Framework JWTs. Real Teams traffic passes.
- **No reply in Teams**: confirm `npm run dev` is up, ngrok is running, and the Bot
  resource's messaging endpoint matches the **current** ngrok URL.
- **AgentCore `403 Authorization method mismatch`**: the runtime expects the *other* auth
  method — use the SigV4 URL for a SigV4 agent, or set OAuth vars for an OAuth agent.
- **AgentCore credential errors**: run `aws sts get-caller-identity` to confirm the default
  chain resolves, and that the identity has `bedrock-agentcore:InvokeAgentRuntime`.
- **`@microsoft/teams.*` is newer/experimental** — pin the versions in `package.json` if a
  later release changes APIs.
