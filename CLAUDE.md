# CLAUDE.md — working contract for AI agents on this repo

Read [`docs/ADR-001-travel-agent.md`](docs/ADR-001-travel-agent.md) **before
touching any code**. It holds every design decision (D1–D14), the core
principles (P-1…P-7), and the phased build plan (P0–P7). This file tells you
_how to work_; the ADR tells you _what to build and why_. If the two ever
disagree, the ADR wins and this file gets fixed.

## What we are building

An **AI travel concierge**: a conversational agent that plans trips and books
them. It is not read-only — it **acts**. That single fact drives the whole
design.

- **Reads**: search flights and hotels (mocked as APIs over seeded data); a
  read-only SQL tool for analytics over the user's own data (AST-validated,
  read-only role); later, RAG over destination guides and policies.
- **Writes**: typed, named tools (`add_itinerary_item`, `book`, `cancel`) — never
  model-generated SQL. Graded by risk: `safe` auto-executes; `confirm`
  (irreversible, spends money) pauses for human approval.

The build climbs from a walking skeleton to an enterprise system (durable jobs,
observability + evals, RAG, multi-agent), adding each professional tool only
when a real need forces it. See the ADR §4 table — the "trigger" column is the
whole point.

## How we work

- **One phase at a time**, in order (P0 → P7). A phase is done when its
  acceptance check (ADR §4) passes. Then stop and report; a human reviews before
  the next phase starts. Do not look ahead or build parts of a later phase.
- **A phase is a branch.** `main` stays stable and releasable. Each phase is
  developed on a branch cut from `main` — name it `phase/pN-slug`
  (e.g. `phase/p0-skeleton`, `phase/p1-agent-loop`). When the acceptance check
  passes and the work is reviewed, the branch merges to `main`. Never develop a
  phase directly on `main`.
- **Verify before you claim.** `bun run typecheck` and `bun test` must pass after
  every change (from the phase that introduces them). For anything user-facing,
  also run the real app and confirm the change in the browser — tests alone do
  not prove a UI works. Never say something works without having run it; show the
  command and its output.
- **Format before committing** (`bun run format`, from P0).
- **Never commit before the owner has reviewed.** Do the work, show it — the
  command output and the diff — and stop; do not add the files to the staged changes area.
  The human looks at the work first; commit and merge only on explicit approval.
- **Commits**: no `Co-Authored-By` trailer. Author is the repo owner.

## Current status

Read it from git, not from here — branches, open PRs, and merge history are the
source of truth. A status line maintained by hand only rots; this section stays
a pointer on purpose.

## Toolchain (in place from P0)

- **Bun**, not npm/node: `bun install`, `bun run <script>`, `bun test`.
- **Monorepo** with Bun workspaces: `apps/agent` (Hono), `apps/web` (Next.js),
  `packages/shared` (Zod contract). From P2: `packages/db` (Drizzle, server-only)
  and `packages/core` (domain use-cases), plus Turborepo for the task graph.
- Local infra via `docker compose up -d` — Postgres from P2, Redis from P4.
- Env: one `.env` in the repo **root** (copy `.env.example`), validated at
  startup by config, fails fast. Never commit `.env`. The agent reads the root
  `.env` via `--env-file=../../.env` in its scripts — Bun otherwise loads `.env`
  from a workspace script's own cwd, not the repo root. No per-app `.env`, no
  symlink.

## Conventions you must know

These are the ADR's principles restated as working rules. Breaking one is a
design error, not a style choice.

- **Framework-agnostic core; apps are thin shells** (P-2, D14). Two rules that
  are easy to conflate but are distinct. (1) _Framework-agnostic_ is the
  invariant: the agent loop, tools, and guardrails import **no** Hono, Next, or
  LangGraph — they are the agent service's own core, in `apps/agent/src/core`.
  (2) _Shared packages_ hold only logic more than one server runs: the domain
  use-cases in `packages/core` (over `packages/db`), consumed by the agent,
  Next's server, and a future `apps/api`. The agent loop stays **private** to
  `apps/agent` and moves to a package only when a second runner needs it (P4's
  off-thread worker). The Hono layer, Next, and a future `apps/api` are thin
  shells over these. One implementation of a rule, reused everywhere — never
  duplicated into an app.
- **No _agent_ logic in Next** (D4). Next must not reimplement the loop, tools,
  or prompts — for those it calls `apps/agent` over HTTP. But Next's server side
  (route handlers, server actions, RSC) **may** do plain data/business work via
  `packages/core` / `packages/db`. The rule forbids duplicating the agent, not
  giving Next a server.
- **The database is server-side, never the browser** (P-3). The browser never
  holds a connection string and never speaks SQL, and never imports
  `drizzle`/`pg` — it uses the **contract** in `packages/shared` only. All DB
  access goes through `packages/db`, imported by any server (the agent, Next's
  server, a future API). One Postgres, one `packages/db`; not owned by a single
  app (D9).
- **Reads and writes have different safety models** (P-5). Reads may be
  model-shaped and validated (read-only role + AST check). Writes are **typed
  tools only** — the model never emits `INSERT`/`UPDATE`/`DELETE`. Risky writes
  are `confirm` and pause for human approval; every mutation is audited and
  carries an idempotency key (D8).
- **Access control is never in the prompt** (P-4). It is enforced by query
  scoping and Postgres GRANTs. A prompt instruction about permissions is a
  request, not a boundary.
- **Multi-tenancy is designed in, activated late** (P-6). Every domain table has
  `tenant_id` from its first migration. One hardcoded tenant until auth (P3);
  then the value comes from the session, and nothing the client sends can
  influence it.
- **The LLM boundary is one file, three verbs** (D3): `embed`, `structured`,
  `stream`. No other module imports the provider SDK or names a model.
- **Config is validated at import time and fails fast** (D12).
- **Structured logs from day one** (D13): JSON on stderr, so stdout stays a clean
  stream. A tracing/eval platform arrives at P5, not before.
- **Architecturally-significant dependencies are recorded in the ADR (§5)
  first** — runtime, LLM SDK, persistence, orchestration, retrieval: the ones
  that encode a design decision, arriving at the phase that needs them, not
  earlier. Presentation/UI libraries in `apps/web` (component kit, styling,
  client data-fetching) are implementation details of the web app — chosen
  freely, not tracked in the ADR.
- **Tests encode intent; ground truth is computed, not guessed** (P-7). Where a
  number or an effect matters, derive the expectation independently (from the
  DB, from the mock API). An assertion a wrong answer could also satisfy is not a
  test.

## Reusing the prior project

Several patterns here are carried, proven, from a prior read-only agent: the
three-verb LLM boundary, hybrid retrieval with RRF (arrives at P6), the AST SQL
guardrail (the read-only SQL tool), fail-fast config, and ground-truth testing.
When a pattern is reused, reuse the _reasoning_, not just the code — this project
extends a read-only assistant into one that acts, and the write-safety model
(D8) is the genuinely new part.

## Reporting

After a phase: state what you implemented, show the acceptance check actually
passing (command + output), and list any deviation from the ADR with a one-line
reason. Never claim something works without having run it.
