# travel-agent

[![CI](https://github.com/DavideAvagnano/travel-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/DavideAvagnano/travel-agent/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

An AI travel concierge that plans trips and books them — built from a
deliberately simple start toward an enterprise-grade system, adding each
professional tool only when a real need forces it.

Unlike a read-only assistant, this agent **takes actions**: it assembles
itineraries, and it books and cancels reservations. That single fact — the
model can modify state — is what drives the whole architecture: typed and
risk-graded write tools, human-in-the-loop confirmation for irreversible
actions, audit logging, idempotency, and eventually durable, resumable runs.

**Status: P2 (persistence).** A hand-rolled agent loop plans a trip by calling
mock flight/hotel search tools and assembling an itinerary, and both the
itinerary and the conversation now survive an agent restart — Postgres, not
the browser, owns that state. Auth and real write safety (confirmation, audit,
idempotency) land at P3. The full rationale and the phased build plan (P0 → P7)
live in [`docs/ADR-001-travel-agent.md`](docs/ADR-001-travel-agent.md). Read it
before any code.

## Run it

Requires [Bun](https://bun.sh) ≥ 1.1, [Docker](https://docker.com) (for
Postgres), and an OpenAI API key.

```bash
bun install
cp .env.example .env        # fill in OPENAI_API_KEY
docker compose up -d        # Postgres on :5432
bun run db:migrate          # apply the committed migrations in packages/db/migrations
bun run dev:agent           # the agent service on :8787
bun run dev:web             # the Next UI on :3000, in another terminal
```

Open http://localhost:3000 and ask about a trip. Agent logs are structured JSON
on stderr; `LOG_LEVEL=silent` quiets them.

## The arc

```
P0  HTTP + streaming        skeleton: a turn streams from a separate agent service
P1  Agent loop + tools      hand-rolled tool-calling; search flights/hotels, plan
P2  Persistence             Postgres; tenant column from day one
P3  Auth + write safety     confirmation, audit, idempotency for real mutations
P4  Durable background jobs  long runs off the request thread, resumable
P5  Observability + evals    tracing + quality gates in CI
P6  RAG                      guides & policies, answered with citations
P7  Framework + multi-agent  adopt LangGraph when the hand-rolled loop earns it
```

Each phase is justified by a need the previous one created. Phases 4–7 are "when
needed," not an upfront commitment.

## Layout

```
apps/agent/     the brain: Hono shell + framework-agnostic core + tools
apps/web/       Next.js: presentation, server-persisted conversation
packages/shared Zod schemas = the client↔server contract
packages/db     Drizzle schema + typed queries — the only place with SQL
packages/core   domain use-cases (conversations, itineraries) over packages/db
```

## License

MIT
