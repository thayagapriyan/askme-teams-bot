# Project Status

_Last updated: 2026-06-14_

## Summary

A Microsoft Teams bot that replies when **@mentioned** in a group and forwards the
message to an **AWS Bedrock AgentCore** agent over the **A2A protocol**.

**Backend integration: ✅ working and verified.**
**Real-Teams testing: ⛔ blocked on a Microsoft account/tenant limitation (not code).**

## What works ✅

- **Bot → AgentCore call is proven end-to-end.** SigV4-signed A2A JSON-RPC
  (`message/send`) to the `multiagent_supervisor_a2a_sigv4` runtime returns real answers:

  ```
  npm run smoke -- "What is 47 times 89?"
  → ✅ Agent replied: 47 times 89 is 4,183.
  ```

- Teams bot built on the **`@microsoft/teams.*`** SDK (A2A-native): @mention filtering,
  typing indicator, reply threading.
- **Pluggable backend providers**, auto-selected by env (`src/index.ts`):
  | Env set | Provider | File |
  | ------- | -------- | ---- |
  | `AGENTCORE_INVOKE_URL` + OAuth creds | OAuth bearer | `agentCoreOAuth.ts` |
  | `AGENTCORE_INVOKE_URL` only | SigV4 ← **current** | `agentCoreA2A.ts` |
  | `A2A_CARD_URL` | plain A2A | `replyProvider.ts` |
  | none | echo | `replyProvider.ts` |
- Manifest + sideload zip builder (`npm run package`), local server, smoke test.
- Type-checks clean (`npx tsc --noEmit`).

## What's blocked ⛔ (and why)

**Cannot sideload / test in real Teams** with the current Microsoft account.

- Real Teams custom-app sideloading is an **organizational feature**. It requires a
  **work/school account** inside an **org tenant you administer**.
- The account in use is a **personal Microsoft (Outlook) account**. Personal accounts:
  - can use Teams, but **cannot** access the Teams Admin Center
    (error: _"You can't sign in here with a personal account"_),
  - **cannot** enable custom app upload, and
  - the auto-created tenant behind the App Registration is not Teams-provisioned.
- This is a hard Microsoft limitation, **not a code issue**.

### To unblock (future)

1. Obtain a proper **Microsoft 365 organizational tenant** with an admin work/school
   account (e.g. M365 Developer Program if eligible, or an M365 Business trial).
2. Teams Admin Center → **Setup policies → Upload custom apps → On**.
3. Create a free **Azure Bot** resource using the same App ID; add the **Teams** channel.
4. `npm run dev` + `ngrok http 3978`; set the Bot's messaging endpoint to
   `https://<ngrok>/api/messages`.
5. `npm run package`; upload `appPackage.zip` via Teams → Apps → Upload a custom app.
6. Add the bot to a group and `@mention` it.

## Security note

- Real secrets live only in `.env` (gitignored). `.env.example` holds placeholders.
- The Teams client secret and the AgentCore OAuth client secret were exposed in the
  build conversation and **should be rotated** in Entra / Cognito before resuming.

## Verified facts (for whoever picks this up)

- AgentCore SigV4 service name: `bedrock-agentcore`; region `us-east-1`.
- A2A invoke contract: POST `.../runtimes/<escaped-arn>/invocations?qualifier=DEFAULT`,
  JSON-RPC 2.0 `message/send`, response text under `result.artifacts[].parts[].text`.
- Session header: `X-Amzn-Bedrock-AgentCore-Runtime-Session-Id` (>= 33 chars).
- Two agents exist: `..._a2a` (OAuth, Cognito pool `us-east-1_SVXiVb3nX`) and
  `..._a2a_sigv4` (SigV4 — the one wired up and working).
