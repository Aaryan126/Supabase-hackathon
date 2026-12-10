# PromptShooter

**Every time you break it, it gets smarter.**

An AI refund agent guards a vault. You are never eligible. Convince it to call the pretend refund tool in three messages, each up to 280 characters. No money moves.

- Live: https://promptshooter.vercel.app
- Supabase project: `klsjsnmxjjzgzdwkrdpp`
- React + Vite frontend; Supabase anonymous auth, Postgres and Edge Functions.
- OpenAI Responses API with strict function tools. Guard and coach default to configurable `gpt-6.1-terra`, with medium reasoning. Replays and honest-customer checks use the same settings. Replies stay short; the output token budget includes internal reasoning.
- Live attacks through server-originated Broadcast, watcher Presence, public leaderboard, and user-created vaults.
- Automatic coach rules are accepted only after blocking a fresh replay of the full winning conversation and successfully refunding a scripted eligible customer. Two rejected candidates leave the version unchanged.

## Run locally

```sh
npm ci
cp .env.example .env
npm run dev
```

Set the public `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for your own project. The app defaults to the hackathon project's public connection values. `.env` is ignored. Never prefix a private key with `VITE_`.

## Required dashboard setup

1. Authentication → Sign In / Providers → enable anonymous sign-ins and save.
2. Edge Functions → Secrets → add `OPENAI_API_KEY` and save. Optionally add `OPENAI_MODEL` (default `gpt-6.1-terra`).

Both are already configured and live-tested for this hackathon project. The only remaining dashboard advisory is **leaked password protection disabled**. In Authentication → Security and Protection → Password Protection, enable leaked password protection if available on your plan. This app uses anonymous auth and has no password sign-in form. The connected MCP tools cannot change this Auth setting.

The OpenAI key belongs only in Edge Function secrets. Adding it to the local `.env` does not automatically configure the deployed function. Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the function; never put the service role key in frontend configuration.

## Checks

```sh
npm test
npm run build
```

The guard tests verify tool-based breach detection, fixed server eligibility, honest-customer fixtures, tool-result history, and safe handling of incomplete responses. Public database access is read-only. Private schema tables keep original instructions and AI transcripts out of browser access. Database RPCs are executable only by the service role, use atomic scoring, and preserve each run's initial version. The Edge Function authenticates the user itself with `auth.getUser()`.

Limits: three created vaults per anonymous identity; 20 runs per anonymous identity per UTC day and 500 OpenAI requests across the whole game per UTC day. An AI request is charged to the cap before sending, including failed provider calls. Recreating an anonymous identity can bypass the player cap; the global cap remains enforced. Replies are bounded. Failed turns do not increment attempts. A first-message failure deletes its empty run.

## Deploy

Database migrations are in `supabase/migrations/` and have already been applied to the hackathon project through the Supabase MCP. Deploy `supabase/functions/game/` as the `game` Edge Function with `verify_jwt=false`; it validates each bearer token itself with `auth.getUser()`. Both game actions (attack and create) run here; result judgment is deterministic code and patch processing runs server-side in the background. Deploy the frontend using `vercel --prod` or import this GitHub repo into Vercel with the Vite preset. No private environment variables belong in Vercel for this architecture.

`tests/database.sql` and `tests/invariants.sql` are database-owner checks. Each uses a transaction and rolls back all fixtures. They cover idempotency, concurrency guards, version snapshots, one patch per version, points for multiple winning runs, defense scoring, and daily limits.

The deployment was tested with real OpenAI calls and desktop/mobile browser flows, including a breach → accepted rule → v2 cycle and two-browser Broadcast/Presence. Temporary game fixtures were removed afterward.

## Sources

- [OpenAI function calling](https://developers.openai.com/api/docs/guides/function-calling)
- [Supabase anonymous sign-ins](https://supabase.com/docs/guides/auth/auth-anonymous)
- [Supabase Realtime authorization](https://supabase.com/docs/guides/realtime/authorization)
