# ADR-001 — A travel-planning agent, built to grow into an enterprise system

Status: accepted · Supersedes: none · Date: 2026-07-20

This document records every design decision and the phased build plan. It is the
single source of truth for _what to build and why_. A companion `CLAUDE.md` (to
be written) will cover _how to work_.

---

## 1. Context and problem

We are building an **AI travel concierge**: a conversational agent that plans
trips and books them. It answers questions from a knowledge base (destination
guides, cancellation policies), reads live options (flights, hotels), and — the
part that makes it more than a chatbot — **takes actions that modify state**:
it assembles itineraries, and it books and cancels reservations.

The goal is not a demo. It is to build, from a deliberately simple start, a
system that **grows toward enterprise-grade** — durable background jobs,
observability and evaluation, retrieval-augmented generation, and multi-agent
orchestration — where **each professional tool is adopted because a real need
forced it into existence**, never because it was on a checklist.

The guiding discipline, inherited from a prior project: _add a piece of
infrastructure only when the pain of not having it is real, not anticipated._
Every capability lives behind an interface from day one; the heavy
implementation arrives with a documented trigger.

### What makes this domain the right vehicle

- **RAG is natural**: guides and policies are unstructured text worth retrieving
  over, with citations.
- **Reads are varied**: structured queries over the user's own data, plus
  external option search (mocked as APIs).
- **Writes have graded stakes**: adding an itinerary item is cheap and
  reversible; booking a flight spends money and is not. This gradient is what
  motivates human-in-the-loop, audit logging, idempotency, and — later —
  durable, resumable runs. A read-only agent would never need any of it.

---

## 2. Core principles

These hold across every phase. A decision that violates one of them is wrong,
regardless of how convenient it is.

- **P-1 · Progressive complexity.** Start with a walking skeleton. Each phase
  adds exactly one capability, justified by a trigger the previous phase
  produced. No phase is built "to be ready for" a later one.
- **P-2 · The agent core is framework-agnostic.** The agent loop, the tools, and
  the guardrails are pure TypeScript that does not import Hono, Next, or (later)
  LangGraph. The web framework and, eventually, the orchestration framework are
  thin shells at the edge. This is what makes every one of those choices
  cheap to reverse.
- **P-3 · The database has one owner: the server.** The browser never holds a
  connection string and never speaks SQL. All data access funnels through the
  agent service, which is the only place credentials and guardrails live.
  The client shares the _contract_ (Zod schemas), never the database.
- **P-4 · Security is layered, and no layer is the prompt.** Access control is
  enforced in the data layer (row scoping, GRANTs, typed mutations), not by
  asking the model to behave. A prompt is a request, not a boundary.
- **P-5 · Reads and writes have different safety models.** Reads may be
  model-shaped and are validated (a read-only role, an AST check). Writes are
  never free-form SQL from the model — they are **typed, named tools** with
  validated arguments, and risky ones require human confirmation.
- **P-6 · Multi-tenancy is designed in, activated late.** Every domain row
  carries a `tenant_id` from the first migration. There is one hardcoded tenant
  until auth exists; turning on real isolation is then a change of who populates
  the value, not a schema migration.
- **P-7 · Tests encode intent, and ground truth is computed, not guessed.**
  Where a number or an effect matters, the expectation is derived independently
  (from the database, from the mock API), never asserted as a string a wrong
  answer could also satisfy.

---

## 3. Decisions

### D1 — Runtime and repository: Bun + a monorepo of separate packages

Bun for the whole workspace. A single git repository with Bun workspaces:

```
travel-agent/
├── apps/
│   ├── agent/          # the brain: Hono shell + framework-agnostic core
│   └── web/            # Next.js: presentation + BFF only
├── packages/
│   └── shared/         # Zod schemas = the client↔server contract
├── docker-compose.yml  # Postgres, Redis (from the phases that need them)
└── docs/
```

**Why a monorepo, not two repos.** "Separate" is a matter of processes and
deploys, not of git. One repo means the contract in `packages/shared` is
imported directly by both sides and type-checked across the boundary — no
publishing, no version drift between a client and a server that must agree.
Split into separate repositories only if separate teams ever own the two apps.

**Why the split still matters.** `apps/agent` and `apps/web` are independent
processes with independent lifecycles. The agent must be able to run long tasks,
scale, and restart without the web app. Coupling them is the mistake this layout
exists to prevent (see D4).

### D2 — Language: TypeScript everywhere

One language across client, server, and contract. The payoff is shared,
compile-checked types: the shape of an itinerary is declared once and cannot
disagree between the two sides. The alternative (a Python agent server) buys a
richer agent ecosystem and stronger industry signal, at the cost of two
languages and a generated, drift-prone contract. For a small team that values a
single source of truth, shared types win.

### D3 — The LLM boundary: three verbs, one file

All model contact goes through one module exposing `embed`, `structured` (typed
output against a Zod schema), and `stream`. No other file imports the provider
SDK or names a model. Swapping providers, or using different models per task, is
a config change. This is proven practice carried over verbatim from the prior
project.

### D4 — Web framework: Hono for the agent, Next.js for the web, kept apart

**`apps/agent` uses Hono.** It is built on web-standard `Request`/`Response`, so
the AI SDK's streaming responses drop in with no glue — which matters because
streaming model output is the service's whole job. Per P-2, the agent _core_
(loop, tools, guardrails) does not import Hono; the Hono layer is ~30 lines that
translate HTTP to core calls. Replacing it (e.g. with Fastify for its mature
plugin ecosystem) is an afternoon.

**`apps/web` uses Next.js**, for its BFF/SSR capabilities and portfolio value.
This carries a **standing constraint**: no agent logic in Next route handlers.
Next is presentation and a thin backend-for-frontend; the agent lives in
`apps/agent`. Violating this re-creates the coupling D1 exists to prevent.

### D5 — The client↔server contract: shared Zod schemas + the AI SDK stream

Request/response payloads are Zod schemas in `packages/shared`: validated on the
server, inferred as types on the client. Token streaming uses the AI SDK's
streaming protocol — its client hooks consume a stream from any URL, including a
separate Hono service (with CORS). This gives near-complete type safety without
tRPC, whose weak spot is exactly the streaming this product is built around.
tRPC is deferred; adopt it only if a large non-streaming RPC surface appears.

### D6 — The agent: a hand-rolled tool-calling loop

The core is the standard agent loop, written by hand on the AI SDK, not a
framework:

```
loop until the model stops requesting tools, or a step budget is hit:
  1. model receives: goal + history + available tool schemas
  2. model requests a tool call (or a final answer)
  3. the tool is executed (or paused for confirmation — see D8)
  4. the result is appended to the run state
  5. go to 1
```

**Why by hand.** The loop is ~50 lines and every part is visible. A framework
(LangGraph) earns its place only when control flow needs cycles, checkpointing,
and human-in-the-loop persistence beyond what a plain loop expresses — which is
true at P7 and not before. Building the loop by hand first is also what makes
the eventual framework adoption defensible: we replace working machinery with a
framework and demonstrate it does the same thing better, rather than starting
inside an abstraction we cannot explain.

The loop's step budget is the analogue of a retry cap: it bounds cost and stops
runaway cycles.

### D7 — Tools: typed, validated, risk-graded

A tool is a named function with a Zod schema for its arguments and a declared
kind:

```ts
type Tool = {
  name: string;
  args: z.ZodType; // validated before execution
  kind: "read" | "write";
  risk: "safe" | "confirm"; // "confirm" ⇒ human approval before execution
  run: (args, ctx) => Promise<ToolResult>;
};
```

- **Read tools** (`search_flights`, `search_hotels`, `get_itinerary`) are safe
  and auto-execute.
- **A read-only SQL tool** answers analytical questions over the user's own data
  ("how much have I spent on flights this year"). It reuses the prior project's
  guardrail wholesale: model-generated SQL, parsed to an AST, single `SELECT`
  only, table whitelist, executed as a read-only role. This is the one place a
  read is model-shaped rather than a fixed tool, and it is safe because of the
  guardrail, not the prompt.
- **Write tools** (`add_itinerary_item`, `book`, `cancel`) are **never
  model-generated SQL.** They are typed mutations executed through a repository
  layer. `add_itinerary_item` is `safe`; `book` and `cancel` are `confirm`.

### D8 — Write safety: confirmation, audit, idempotency

The moment the agent can modify data, the read-only GRANT that protected
everything in the prior project no longer applies. The replacement, layered:

- **Human-in-the-loop for `confirm` tools.** The loop pauses before executing a
  risky mutation, surfaces the proposed action and its arguments to the client,
  and resumes only on explicit approval. At P3 this pause is in-process; at P4
  it becomes durable (a run can wait hours for approval).
- **An append-only audit log.** Every mutation records who, what, when, and the
  arguments — independent of the domain tables.
- **Idempotency keys.** Each mutation carries a key so a retry (a reconnect, a
  resumed job) cannot double-book or double-charge.
- **A write role scoped to the app's own tables**, through the repository layer.
  The model never emits an `INSERT`/`UPDATE`/`DELETE`.

### D9 — Data model: server-owned Postgres, tenant from day one

Postgres, accessed with Drizzle (TS-first, lightweight — the same "no magic"
stance as speaking to Elasticsearch over `fetch` in the prior project). Owned
exclusively by `apps/agent` (P-3). One logical database with schemas separating
app concerns (sessions, conversations, audit) from domain data (itineraries,
bookings); split into separate databases only at a real scaling or security
boundary.

Every domain row carries `tenant_id` from the first migration (P-6). A single
hardcoded tenant until D10 activates auth.

### D10 — Identity and permissions: real field, late population

`AgentContext` carries `permissions` and `tenantId` from P0. Until auth exists
they are hardcoded; from P3 they are derived server-side from an authenticated
session and are never influenced by anything the client sends. Access control is
enforced by query scoping and GRANTs (P-4), so activating real identity changes
_who fills the fields_, not the enforcement.

### D11 — State: in-memory behind an interface, then persisted, then a run entity

Conversation and run state sit behind an interface from P0 (in-memory `Map`),
become Postgres-backed at P2, and are promoted to a first-class **persisted,
resumable run** at P4 — which is precisely the concept LangGraph's checkpointing
formalises at P7. The interface is stable across all three; only the
implementation changes.

### D12 — Config: `.env` + Zod, validated at startup, fails fast

Every environment variable validated at import time with a readable multi-line
error. Any module that transitively imports config cannot run before validation
passes. Carried over verbatim; it is the right default for anything with a
config.

### D13 — Observability: structured logs from day one, platform later

Structured JSON logs on stderr from P0 — input, chosen tools, latency, errors —
so stdout stays a clean stream. A tracing/eval platform (OpenTelemetry or
LangSmith) is adopted at P5, when a multi-step run has enough nested calls that
reading logs is no longer enough. The logs are free; the platform waits for the
need.

---

## 4. The build plan

Each phase is verifiable on its own and reviewed by a human before the next
begins. The **trigger** column is the point of the whole document: it names the
real need the _next_ phase exists to satisfy. Phases 4–7 are "when it is needed,"
not a commitment to build them all immediately.

| #      | Phase                              | Done when…                                                                                              | Trigger it creates                                    |
| ------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| **P0** | Walking skeleton: HTTP + streaming | you type in the Next UI and tokens stream back from the separate Hono agent service                     | answers need real capabilities                        |
| **P1** | The agent loop + first tools       | "plan 3 days in Rome under €600" makes the agent call search tools in sequence and assemble a result    | results must survive a refresh                        |
| **P2** | Persistence + data model           | build an itinerary, restart the server, it is still there; a multi-turn conversation persists           | more than one user ⇒ isolation                        |
| **P3** | Auth + tenancy + write safety      | user A cannot see B's data; "book it" pauses for confirmation and charges once even if retried; audited | some runs outlast an HTTP request                     |
| **P4** | Durable background jobs            | start a "plan + book a week" run, close the browser, reopen, see progress; a confirmation resumes later | you are debugging nested calls blind; answers regress |
| **P5** | Observability + evals in CI        | a full trace of a multi-step run is inspectable; evals run in CI and fail on a regression               | questions need answering over unstructured guides     |
| **P6** | RAG                                | "what's X's cancellation policy?" is answered from the corpus with citations, permission-filtered       | one prompt is doing too many jobs                     |
| **P7** | Framework + multi-agent            | a complex request routes through specialised agents; the graph checkpoints and resumes                  | (the roadmap's enterprise ceiling)                    |

### Non-negotiable order

Skeleton before anything (the contract and the stream are the foundation).
Persistence before auth (there must be data to isolate). The write-safety model
lands _with_ the first risky write, never after. Observability before RAG and
multi-agent, so new surface is added with the ability to see into it — not
blind.

### Phase detail (acceptance is the contract)

**P0 — Walking skeleton.** Monorepo, `packages/shared` with the first Zod
schemas, `apps/agent` (Hono, one endpoint, one streamed LLM call, fail-fast
config, structured logs), `apps/web` (Next chat UI consuming the stream). No DB,
no tools, no auth, no framework. _Acceptance: a message in the browser, tokens
streaming from the separate service._

**P1 — Agent loop + tools.** The hand-rolled loop (D6). Tools (D7): mock
`search_flights` / `search_hotels` over seeded data, a safe `build_itinerary`.
Risk levels defined even though everything is `safe` here. _Acceptance: a
multi-step plan visible in the logs; the itinerary assembled from tool results._

**P2 — Persistence.** Postgres + Drizzle (D9). Tables for itineraries, items,
bookings, conversations, messages — all with `tenant_id`, one hardcoded tenant.
The state interface (D11) gets its Postgres implementation. Repository layer for
future mutations. _Acceptance: state survives a restart; conversation persists._

**P3 — Auth + tenancy + write safety.** Sessions; `tenantId`/`permissions`
derived from them (D10). Every query scoped. The graded write tools go live
(D8): `book`/`cancel` are `confirm`, the loop pauses for approval, mutations run
through the repository with idempotency keys and an audit entry. _Acceptance:
cross-tenant isolation holds; a booking confirms once under retry; every
mutation is audited._

**P4 — Durable background jobs.** A queue (BullMQ) + worker; long runs execute
off the request thread as persisted, resumable entities; the client subscribes
for progress; confirmations survive across the pause. _Acceptance: a long run
survives a browser close; a confirmation approved minutes later resumes
correctly._

**P5 — Observability + evals.** Tracing spans per tool and per LLM call, token
and cost capture, an eval suite (input → expected outcome, ground truth computed
per P-7) wired into CI as a quality gate. _Acceptance: a multi-step run is fully
traceable; a regression fails CI._

**P6 — RAG.** A corpus of destination guides and policies; hybrid retrieval
(BM25 ∥ kNN → RRF, ported from the prior project) exposed as a `search_guides`
tool; retrieval permission-filtered. _Acceptance: a policy question answered from
the corpus with citations._

**P7 — Framework + multi-agent.** Adopt LangGraph: the hand-rolled loop becomes a
checkpointed graph (replacing P4's bespoke run-state), interrupts replace the
bespoke pause/resume, and specialised agents (researcher, planner, booking
agent) are coordinated by an orchestrator. _Acceptance: a complex request routes
through several agents; the graph checkpoints and resumes; behaviour matches the
hand-rolled version it replaced — proof the framework earned its place._

---

## 5. Dependencies

Start (P0–P3):

```
hono, ai, @ai-sdk/openai, zod        # agent core + LLM
next, react, @ai-sdk/react           # web
drizzle-orm, pg                      # persistence (P2)
pgsql-ast-parser                     # the read-only SQL tool guardrail (P1/P3)
```

Added at their phase, not before: `bullmq` + `ioredis` (P4), an OTel/LangSmith
SDK (P5), `@langchain/langgraph` (P7). Dev: `typescript`, `@types/*`,
`prettier`. Every addition beyond this list is recorded here first.

---

## 6. Consequences

**Positive.** Every layer is replaceable behind an interface — LLM provider
(D3), web framework (D4, P-2), persistence (D9/D11), orchestration (P7). The
system is explainable at every stage because complexity is never present before
its justification. The write-safety model (D8) is the spine that makes the whole
enterprise arc coherent rather than decorative.

**Negative / accepted.** The hand-rolled loop will be rewritten onto LangGraph
at P7 — deliberate: we pay to build it twice in exchange for understanding what
the framework does. Next.js demands ongoing discipline (D4) to keep agent logic
out of it. The read-only SQL tool inherits the prior project's denylist, which
is a mitigation, not a boundary — the read-only role is the real defense.

**Non-goals (for now).** Real payment processing (bookings are mocked). A native
mobile client. Fine-tuning. Cloud deployment — local/Docker until a phase needs
otherwise. Multi-region, HA, and horizontal scale beyond what a stateless agent
service trivially allows.

---

## 7. References

- The prior project (a router → FAQ/RAG → read-only SQL agent) established the
  patterns reused here: the three-verb LLM boundary, hybrid retrieval with RRF,
  the AST SQL guardrail, fail-fast config, single-source domain definitions, and
  ground-truth-based testing. This project extends them from a read-only assistant
  to one that acts.
