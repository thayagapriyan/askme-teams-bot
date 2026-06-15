# High-Level Design — Teams Bot → A2A Agent (AWS Bedrock AgentCore)

## 1. Goal

A Microsoft Teams bot that, when **@mentioned** in a Teams group, forwards the user's
message to an **A2A-compliant agent** — specifically an **AWS Bedrock AgentCore** agent
exposed over the **A2A (Agent-to-Agent) protocol** — and replies into the same thread.

## 2. Decisions (locked)

| Concern             | Decision                                                              |
| ------------------- | -------------------------------------------------------------------- |
| Teams SDK           | `@microsoft/teams.*` (Teams AI Library) — A2A support built in        |
| Trigger             | Bot reacts only when **@mentioned** in a group                        |
| Identity            | Entra ID App Registration + free Azure Bot resource (registration)    |
| Backend protocol    | **A2A** via `@a2a-js/sdk` `A2AClient` (direct, no LLM orchestration)   |
| Backend agent       | AWS Bedrock AgentCore, **exposed as an A2A server** (serves agent card)|
| Latency pattern     | Simple inline `await` + typing indicator                              |
| Selection           | `A2A_CARD_URL` set → A2A mode; unset → ECHO mode (iteration 1)         |

## 3. Why two protocols (the key insight)

```
   Teams ──(Bot Framework Activity Protocol — Microsoft's, fixed)──► THIS BOT
                                                                        │  translator
                                       @a2a-js/sdk A2AClient (A2A JSON-RPC)
                                                                        │
                                                                        ▼
                                  Remote agent card: /a2a/.well-known/agent-card.json
                                                                        │
                                                                        ▼
                                  AWS Bedrock AgentCore (exposed over A2A)
```

- **Teams ↔ bot** = Microsoft's **Activity Protocol** over a public HTTPS messaging
  endpoint. Teams cannot natively be an A2A client; the bot bridges.
- **Bot ↔ agent** = **A2A**. `@microsoft/teams.a2a` / `@a2a-js/sdk` make the bot a
  first-class A2A client (and, optionally, an A2A server exposing its own card).

This replaces the earlier design that called AgentCore via the AWS SDK
(`InvokeAgentRuntime`). That path is still valid **only if** the agent is a plain
AgentCore Runtime with no A2A card; here the agent exposes A2A, so we speak A2A.

## 4. Flows

**Inbound (Teams → Bot):** Teams POSTs an Activity to `/api/messages` → the SDK's
`ExpressAdapter` validates the Bot Framework JWT → routes to `app.on('message')`.

**Outbound (Bot → Agent → Teams):** handler removes the bot @mention → builds an A2A
`message/send` (`{ messageId, role:'user', parts:[{kind:'text', text}], kind:'message' }`)
→ `A2AClient.fromCardUrl(A2A_CARD_URL).sendMessage(...)` → extracts text from the
Message/Task response → replies into the same Teams thread.

## 5. A2A client contract (verified against MS Learn + @a2a-js/sdk)

```ts
import { A2AClient } from '@a2a-js/sdk/client';

const client = await A2AClient.fromCardUrl(
  'https://<host>/a2a/.well-known/agent-card.json'
);
const response = await client.sendMessage({
  message: {
    messageId: randomUUID(),
    role: 'user',
    parts: [{ kind: 'text', text }],
    kind: 'message',
  },
});
// response may be a Message (parts[]) or Task (status.message / artifacts[])
```

Versions pinned: `@microsoft/teams.apps` & `@microsoft/teams.a2a` `2.0.x`,
`@a2a-js/sdk` `0.3.x`. The A2A SDK is pre-1.0 — response shapes are handled defensively.

## 6. Components

| Component            | Path                          | Purpose                                  |
| -------------------- | ----------------------------- | ---------------------------------------- |
| Teams App + handler  | `src/index.ts`                | `App`, @mention filter, picks backend    |
| Reply providers      | `src/replyProvider.ts`        | echo + A2A `A2AClient` provider          |
| Teams app manifest   | `appManifest/manifest.json`   | sideload into Teams                      |

## 7. Configuration

| Name            | Source                  | Used for                                  |
| --------------- | ----------------------- | ----------------------------------------- |
| `CLIENT_ID`     | Entra app reg           | Bot identity (SDK reads it)               |
| `CLIENT_SECRET` | Entra app secret        | Bot auth (store in a secret manager)      |
| `A2A_CARD_URL`  | AgentCore A2A endpoint  | Backend agent card; blank ⇒ ECHO mode     |
| `PORT`          | e.g. `3978`             | Local/host port                           |

## 8. Hosting

For development: run locally + **ngrok** tunnel; messaging endpoint set on a free
**Azure Bot** resource. For production, the bot is a small Node HTTP server and can run on
any HTTPS-reachable compute (AWS App Runner / ECS / Lambda+API Gateway / Azure App Service)
— the only hard requirement is a stable public `/api/messages` endpoint and outbound
network access to the A2A agent card.

## 9. Out of scope (v1)

- Reacting to **every** group message (needs RSC `ChannelMessage.Read.Group` + admin consent).
- Exposing **this** bot as an A2A server (`A2APlugin` agent card) — easy follow-on.
- LLM-orchestrated routing (`A2AClientPlugin` + `ChatPrompt`) — we use the direct client.
- Streaming partial agent output token-by-token into Teams.
- Per-user auth / passing bearer tokens through to the agent.
