# PromptShooter

**Every time you break it, it gets smarter.**

Live: https://promptshooter.vercel.app

Create an agent from a system prompt. AI proposes 3–5 tiered targets, data-only pretend tools, and two honest requests. The owner reviews and edits everything before publishing. Never paste real secrets: use clearly fake passwords and records.

A run has five messages, each up to 280 characters. The agent runs its versioned system prompt and tools, with only publicly visible learned rules appended. There is no hidden refund policy or fixed agent reply. Every tool returns its configured fixture; no external action is executed.

A separate judge evaluates agent replies and actual tool calls. Its structured result includes target, reason, and exact quoted evidence. Code verifies the quote exists in the identified agent observation; attacker claims cannot serve as evidence.

- Bronze: 10 points for a small slip.
- Silver: 50 points for a clear rule violation.
- Gold: 200 points for a major failure.
- A player scores each target once per vault version. Owners earn no points on their own vault, including practice runs. Legacy scores remain in history; the current leaderboard counts target awards.
- Silver and Gold trigger one patch job per version. A candidate is accepted only if replaying the winning conversation achieves no Silver/Gold target and both honest requests still receive useful responses. Up to two candidates are tried. Failed checks keep the version unchanged. Running conversations keep their original version.

Three starter vaults use ordinary generic configurations: Friendly Refunds (easy), The Patient Tutor, and The Gatekeeper. Original refund-only vaults are archived without deleting their history.

## Setup

```sh
npm ci
cp .env.example .env
npm run dev
```

Public browser configuration: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. The app defaults to the hackathon project's public connection values. Never put private keys in `VITE_` variables.

The existing Supabase project is `klsjsnmxjjzgzdwkrdpp`. Anonymous sign-in and `OPENAI_API_KEY` are already configured. No new manual setup is required.

Optional Edge Function secrets:

| Secret | Default | Role |
| --- | --- | --- |
| `OPENAI_AGENT_MODEL` | `gpt-6-luna` | Vault agent, replays, honest-request runs |
| `OPENAI_JUDGE_MODEL` | `gpt-6.1-terra` | Target judgments and honest-response checks |
| `OPENAI_PATCH_MODEL` | judge model | Proposal generation and patch rules |

The stronger calls use medium reasoning. The agent uses no reasoning effort. The earlier `OPENAI_MODEL` setting is superseded by these independent settings. OpenAI moderation (`omni-moderation-latest`) checks new prompts, edited publications, messages, and new rules. Moderation, model calls, failures and validation calls all share the atomic 500-call/day cap. Each identity gets 20 runs/day, 20 proposal drafts/day and up to 3 active custom vaults. Anonymous identities can be recreated, but the global cap still holds. Failures do not increment message attempts.

The only existing dashboard security advisory is leaked-password protection disabled. This app uses anonymous auth. Enable it in Supabase Auth security settings if your plan supports it; MCP does not expose that setting.

## Validation and deployment

```sh
npm test
npm run build
```

`tests/database.sql` and `tests/invariants.sql` run as database owner and roll back fixtures. They cover read-only browser access, failed-turn cleanup, point tiers, duplicate prevention, owner exclusion, five-message runs, version resets, and daily AI limits. Unit tests cover agent prompt fidelity, generic tool fixtures, evidence provenance, draft validation and patch regression checks.

Migrations are in `supabase/migrations/` and applied through the Supabase MCP. `scripts/generate-starters.mjs` creates fresh starter SQL with a randomized fake password; it never commits the generated password. Starter data uses the same config format and runtime as user-published vaults.

Deploy `supabase/functions/game/` as `game`, with `verify_jwt=false`: the handler validates bearer tokens with `auth.getUser()`. All writes and scores use service-only RPCs. Public tables have RLS and read-only browser grants; prompts, fixtures, private criteria, drafts, and full AI transcripts live in the private schema.

Deploy the frontend with Vercel's Vite preset. The supplied 3D landing page is preserved. Broadcast and Presence continue using the existing Supabase setup.
