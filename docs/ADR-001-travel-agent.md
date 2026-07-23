# ADR-001 — A travel-planning agent, built to grow into an enterprise system

Status: accepted · Supersedes: none · Date: 2026-07-20 · Revised: 2026-07-23

This document records every design decision and the phased build plan. It is the
single source of truth for _what to build and why_. The companion
[`CLAUDE.md`](../CLAUDE.md) covers _how to work_.

**Revision 2026-07-21 — topology.** The first draft treated `apps/agent` as the
whole backend and the sole owner of the database. That conflated two different
things: the _agent_ (the LLM loop and its tools) and _plain application data
work_ (CRUD/queries the UI needs, no model involved). This revision separates
them: the agent is only the agent, and data + business logic live in shared,
server-only packages (`packages/db`, `packages/core`) any server may consume —
including Next's own server. The invariant that never moved: the browser never
touches the database. Affected: P-2, P-3, D1, D4, D9, and D14 (new).

**Revision 2026-07-22 — the turn is structured; three clarifications.** Reviewing
the P1/P2 implementation surfaced that a conversation turn was persisted as flat
text, dropping the tool calls and results — which breaks multi-turn context (a
follow-up turn cannot see the previous turn's tool output) and leaves D8's
confirmation flow with nothing to pause on. This revision makes the **structured
turn** — an ordered list of parts — a first-class decision from P2 (D5, D11),
separate from P4's resumable-run _machinery_. It also (a) refines P-2 to separate
_framework-agnostic_ (the invariant) from _living in a shared package_ (only for
logic more than one server runs) — the agent loop is `apps/agent`'s private core,
not a package; (b) restates D4's "thin shell" as an enforceable constraint rather
than a line count; (c) makes the LLM boundary injectable so the hand-rolled loop
is testable (D3, D6); and (d) narrows §5 to architecturally-significant
dependencies. Affected: P-2, D3, D4, D5, D6, D11, §5, §8.

**Revision 2026-07-23 — consolidation before P3.** A review of the merged P2 +
enhancements work found three things worth settling before write safety lands,
none of them a change of direction. (a) A turn is persisted **atomically** — the
question and its answer, or neither (D11): writing the user's message up front
left an unanswered turn in history whenever a turn did not finish, which the
next request would replay and a retry would duplicate. (b) The history the loop
feeds the model and the history reconstructed from storage are now **identical
by construction** (D6) — they differed in two ways, so a conversation changed
shape after a reload. (c) The unit of money is fixed **before** P3 stores
amounts it must charge and audit exactly once (**D15**, new). Affected: D6, D11,
D15 (new), §8.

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
- **P-2 · Framework-agnostic core; services are thin shells.** Two rules that are
  easy to conflate but are distinct. _Framework-agnostic_ is the invariant: the
  agent loop, the tools, the guardrails, and the domain use-cases are pure
  TypeScript that imports no Hono, Next, or (later) LangGraph. _Living in a shared
  package_ is narrower — it applies only to logic more than one server runs: the
  domain use-cases (from P2) live in `packages/core` (over `packages/db`) because
  the agent, Next's server, and a future `apps/api` all call them. The agent loop
  is not shared — only the agent service runs it — so it stays framework-agnostic
  **but private**, in `apps/agent/src/core`; it moves to a package only when a
  second runner needs it (P4's off-thread worker). The web framework, the agent's
  HTTP layer, and eventually the orchestration framework are thin shells at the
  edge. This keeps those choices cheap to reverse, and lets one implementation of
  a rule serve every consumer — never duplicated, never diverging.
- **P-3 · The database is server-side, never the browser.** The browser never
  holds a connection string and never speaks SQL. All DB access goes through the
  shared `packages/db` layer, imported only by server-side code — the agent,
  Next's server, any future API — never by client code. The client shares the
  _contract_ (Zod schemas), never the database. This is the invariant; _which_
  server process connects is not (see D1, D4).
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
├── apps/                          # thin shells over the packages
│   ├── agent/          # the agent service (Hono): LLM loop, tools, streaming
│   └── web/            # Next.js: presentation + its own server for data work
├── packages/
│   ├── shared/         # Zod schemas = the agent HTTP contract
│   ├── db/             # Drizzle schema + typed queries — server-only (from P2)
│   └── core/           # framework-agnostic domain use-cases (from P2)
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

**Apps are shells; packages hold the logic.** `packages/db` and `packages/core`
are the server-side libraries every app composes — the agent's tools, Next's
server, and a future `apps/api` all call the same code. `db` is the only place
with credentials and SQL (P-3); `core` holds the domain use-cases (D14). Both are
created at P2, when they first hold real logic — before that they would be empty
ceremony (P-1). Turborepo joins at P2 as well, when `db` gains a real build step
(migration generation) and a cross-package task graph make its caching worth it;
until then Bun's `--filter` is enough.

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
a config change. The boundary is also **injectable**: the agent loop can be
handed a fake implementation, so its control flow is testable offline without a
live model (D6, P-7). This is proven practice carried over verbatim from the
prior project.

### D4 — Web framework: Hono for the agent, Next.js for the web, kept apart

**`apps/agent` uses Hono.** It is built on web-standard `Request`/`Response`, so
the AI SDK's streaming responses drop in with no glue — which matters because
streaming model output is the service's whole job. Per P-2, the agent _core_
(loop, tools, guardrails) does not import Hono. The **constraint** on the HTTP
layer is that it only translates HTTP to core calls — no orchestration, no
persistence, no stream framing inside a handler; anything heavier belongs in the
core. (A line count is a symptom, not the rule: a handler that has grown a
persistence step or a token-framing state machine has already broken this, and
the fix is to move that logic into the core, not to trim the handler.) Replacing
Hono (e.g. with Fastify for its mature plugin ecosystem) is then an afternoon.

**`apps/web` uses Next.js**, for its server side (route handlers, server actions,
RSC) and portfolio value. The **standing constraint is precise**: no _agent_
logic in Next — it must not reimplement the loop, the tools, or the prompts; for
those it calls `apps/agent` over HTTP. But Next's server _may_ do plain data and
business operations directly, through `packages/core` and `packages/db` — never
inline, so the same logic is reused by the agent and any future client. The rule
forbids duplicating the agent, not giving Next a server.

### D5 — The client↔server contract: shared Zod schemas + the AI SDK stream

Request/response payloads are Zod schemas in `packages/shared`: validated on the
server, inferred as types on the client. A message is **structured**, not flat
text: a turn is an ordered list of parts — `text`, `tool-call`, `tool-result` —
and that one shape is what travels on the wire _and_ what is persisted (D11), so
tool activity is representable, replayable on restore, and visible to the next
turn. `/chat` accepts only a non-empty **user** turn; the server owns every
assistant and tool part it appends. Token streaming uses the AI SDK's streaming
protocol — its client hooks consume a stream from any URL, including a separate
Hono service (with CORS). This gives near-complete type safety without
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

Because the loop is hand-rolled and load-bearing, it must be **testable without a
live model**: the LLM boundary (D3) is injected, so a fake model drives the loop
and its sequencing, tool-error handling, and budget behaviour are checked as
ground truth (P-7), not only in production. A tool failure — an unknown tool,
invalid arguments, or a `run()` that throws — is surfaced uniformly as a
`tool-result` carrying an error, never an aborted turn.

The loop's step budget is the analogue of a retry cap: it bounds cost and stops
runaway cycles.

**One history, two ways of arriving at it.** The messages the loop feeds the
model must be exactly what gets reconstructed from the stored parts (D11) on a
later turn. This is an invariant, not an implementation detail: if the two
diverge, a conversation changes shape the moment it is reloaded, and the model
answers a subtly different question after a refresh than it would have before —
the exact failure the structured turn was introduced to prevent. The loop is
therefore written to match the restore path (its own streamed text is kept in
history; tool calls are emitted one message at a time, because interleaved parts
are the only order storage can preserve), and a test asserts the equality
directly rather than against a hand-written expectation.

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

### D9 — Data: one Postgres, in `packages/db`, shared by every server

Postgres, accessed with Drizzle (TS-first, lightweight — the same "no magic"
stance as speaking to Elasticsearch over `fetch` in the prior project). It lives
in `packages/db`: the single source of truth for schema and typed queries, and
the only place with credentials and SQL. Every server-side consumer imports it —
the agent's tools, Next's server, a future `apps/api`; the browser never does
(P-3). Not owned by any one app.

One logical database, with schemas separating app concerns (sessions,
conversations, audit) from domain data (itineraries, bookings); split into
separate databases only at a real scaling or security boundary — not
anticipated, one database is right for this scale. Every domain row carries
`tenant_id` from the first migration (P-6); one hardcoded tenant until D10
activates auth. `packages/db` is created at P2, when persistence lands.

### D10 — Identity and permissions: real field, late population

`AgentContext` carries `permissions` and `tenantId` from P0. Until auth exists
they are hardcoded; from P3 they are derived server-side from an authenticated
session and are never influenced by anything the client sends. Access control is
enforced by query scoping and GRANTs (P-4), so activating real identity changes
_who fills the fields_, not the enforcement.

### D11 — State: a structured turn from P2; storage evolves behind a stable interface

Two axes the first draft conflated.

**What a turn _is_ (the data model) is structured from P2.** A turn is an ordered
list of parts — `text`, `tool-call`, `tool-result` (D5) — persisted as that
shape, never flattened to text. This is not a P4 concern: a follow-up turn must
see the previous turn's tool results ("plan an itinerary", then "book the second
flight"), and D8's `confirm` tools must persist a pending call to pause on — both
are P2/P3 correctness, and both are impossible if a turn is stored as prose.
Flattening the turn to text was a first-draft mistake this revision corrects.

**A turn is also persisted atomically**: the user's message and the assistant's
reply are written together, or not at all. Persisting the question up front is
the obvious implementation and the wrong one — every turn that fails to finish
(a client disconnect, a provider error) leaves an unanswered question that the
next request replays to the model, and that a retrying client appends a second
time. The pause a `confirm` tool introduces at P3 (D8) is not an exception to
this: a paused turn is persisted as the unit it is, pending call included, and
resuming appends to it.

**How state _lives_ (storage/runtime) evolves behind a stable interface.** The
conversation store sits behind an interface from P0 (in-memory `Map`), becomes
Postgres-backed at P2, and the run is promoted to a first-class **persisted,
resumable** entity at P4 — precisely the concept LangGraph's checkpointing
formalises at P7. Here the interface is stable and only the implementation
changes; the structured-turn shape above is the same across all three, so the
P4 run entity _extends_ the turn model, it does not replace it.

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

### D14 — Business logic in packages; apps are thin shells; the multi-client path

Domain use-cases — `createBooking`, `cancelBooking`, `listItineraries` — live in
`packages/core`, composed over `packages/db`. Every consumer is a thin shell that
calls core: the agent's write tools, Next's server actions, and — when a second
network client (mobile, desktop) appears — a dedicated `apps/api` (a Hono shell
over core, exactly as `apps/agent` is a shell over its own).

This is why a booking cannot be implemented one way by the agent and another by
the web: there is one implementation. It is the same single-source discipline the
prior project used for metric definitions, where two implementations of one
formula silently disagreed (37.25% vs 61.29%); here that class of bug has no room
to occur.

`core` and `db` are created at P2/P3, when they first hold real logic — before
that they would be empty ceremony (P-1). `apps/api` is deferred until a non-web
client needs the API over the network; cheap then, because the logic is already
in core. The distinction that makes this work: **`core` gives logic reuse, not a
network API** — server actions cannot be called by a mobile app, so `apps/api`
(not Next) is the eventual multi-client seam.

### D15 — Money: one unit, integer minor units, named at every use site

Every monetary amount in the system is an **integer number of euro cents**, and
every field carrying one says so in its name (`priceCents`, `totalCents`,
`total_cents`). There is no second unit anywhere: not in the seed data, not in a
tool's arguments, not in a database column. Amounts are formatted for humans
only at the edge (`formatEur` in `packages/shared`), and a tool that returns an
amount to the model returns both — the cents to compute with, and the formatted
string to quote — so the model never converts a price itself.

**Why integers.** Floating-point cannot represent 0.1 exactly, so a total summed
in euros drifts from its own line items. A plan whose items do not add up to its
total is not a rounding curiosity; it is the kind of defect that reaches a user
as a wrong number and is discovered in support, not in CI.

**Why now, ahead of the phase that needs it.** This looks like a violation of
P-1, and is deliberately not one: P-1 defers _machinery_, not _conventions_. P3
is where a booking must charge exactly once under retry and where every mutation
records its amount in an audit log (D8). Fixing the unit while the only stored
amounts are seed-derived itineraries costs a rename and one migration; fixing it
after there are payments and an immutable audit trail means reinterpreting
records that are supposed to be the evidence of what happened.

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
| **P2** | Persistence + shared packages      | build an itinerary, restart the server, it is still there; a multi-turn conversation persists           | more than one user ⇒ isolation                        |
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

**P2 — Persistence + shared packages.** Introduce `packages/db` (Drizzle schema +
typed queries, D9) and `packages/core` (the first domain use-cases, D14). Tables
for itineraries, items, bookings, conversations, messages — all with `tenant_id`,
one hardcoded tenant. The state interface (D11) gets its Postgres implementation.
This is also where **Turborepo** earns its place and CI is set up: `db` adds a
real build step (migration generation) and a cross-package task graph, so `turbo`
wraps typecheck/build/test/generate with caching. _Acceptance: state survives a
restart; a multi-turn conversation persists._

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
drizzle-orm, drizzle-kit, pg         # persistence, in packages/db (P2)
pgsql-ast-parser                     # the read-only SQL tool guardrail (P1/P3)
```

Added at their phase, not before: `turbo` (P2, task graph + caching once `db` has
a build step), `bullmq` + `ioredis` (P4), an OTel/LangSmith SDK (P5),
`@langchain/langgraph` (P7). Dev: `typescript`, `@types/*`, `prettier`.

This section tracks only **architecturally-significant** dependencies — the ones
that encode a decision (runtime, LLM SDK, persistence, orchestration, retrieval)
and that arrive at the phase that needs them. **Presentation and UI libraries in
`apps/web` are out of scope here**: the component kit, styling, and client
data-fetching are implementation details of the web app, chosen and changed
freely without an ADR entry. A significant addition on the backend/architectural
side is still recorded here first.

---

## 6. Consequences

**Positive.** Every layer is replaceable behind an interface — LLM provider
(D3), web framework (D4, P-2), persistence (D9/D11), orchestration (P7). The
system is explainable at every stage because complexity is never present before
its justification. The write-safety model (D8) is the spine that makes the whole
enterprise arc coherent rather than decorative.

**Negative / accepted.** The hand-rolled loop will be rewritten onto LangGraph
at P7 — deliberate: we pay to build it twice in exchange for understanding what
the framework does. Next.js demands ongoing discipline (D4): its server may do
data work, but _agent_ logic and business rules must stay in the packages, not
leak into route handlers. The read-only SQL tool inherits the prior project's
denylist, which is a mitigation, not a boundary — the read-only role is the real
defense.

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

---

## 8. Parking lot — improvements identified, not scheduled

Surface issues noticed during the P2 review, recorded here so they are not lost
— but, per **P-1**, none of them are scheduled. Nothing here gets built until its
own trigger fires; this section is memory, not a commitment. Each entry names
the gap, why it waits, and the trigger that would activate it. Unlike §4, these
are not bound to a phase number — most would land opportunistically alongside
whichever phase happens to produce their trigger.

### Web client (`apps/web`)

Most of this section fired during the `ft/enhancements` web work (2026-07) and is
now **resolved** — kept here as history, not as TODO.

- **Hand-rolled streaming parser.** _Resolved:_ the client uses the AI SDK's
  `useChat` + `DefaultChatTransport` (`hooks/use-travel-chat.ts`), which consumes
  the UI-message stream and owns abort/retry — no raw `ReadableStream` reader.
- **No server-state library.** _Resolved:_ conversation restore-on-load runs
  through TanStack Query (`@tanstack/react-query`), not a raw `useEffect` +
  `fetch`.
- **List rendering.** _Partly:_ messages render through shadcn's `MessageScroller`
  with batched streaming. Truly stable wire ids are folded into the
  structured-turn revision (D5/D11), so a restored turn keys on its real id
  instead of an array index.
- **Chat UI is hand-rolled markup.** _Resolved:_ the chat surface is built from
  shadcn's Base-UI chat blocks (bubble, marker, message, message-scroller, empty,
  input-group), not inline `div`s.

### Agent service (`apps/agent`)

- **Route handlers inline in `createServer()`.** Fine at three routes.
  _Trigger:_ route count grows past a handful, or a handler stops fitting on
  one screen — split into per-resource modules (`http/conversations.ts`,
  `http/chat.ts`), keep `createServer` as a thin composition root.
- **`build_itinerary` mutates without an idempotency key or an audit entry.**
  D8 requires both of _every_ mutation, but the machinery arrives with the
  first `confirm` write, so today two identical calls create two identical
  itineraries. _Trigger:_ P3, when D8's audit table and idempotency keys are
  designed — the open question there is whether they cover every mutation or
  only the risky ones. They should cover every mutation: an audit log that
  records some writes is not a record of what happened.
- **No request-size limits or usage caps.** Nothing bounds an oversized
  message body or unbounded per-tenant/per-user request volume — real cost
  exposure once the agent calls a paid model against uncontrolled input.
  _Trigger:_ the agent is reachable by traffic beyond the developer's own
  testing (naturally coincides with P3's tenancy/auth landing) — add
  body-size limits and a usage/rate cap per tenant.
- **Mid-stream disconnect isn't handled.** _Resolved:_ `/chat` passes the
  request's `AbortSignal` into the loop, which stops before spending another
  model call, and the abandoned turn is not written to history at all (D11's
  atomic turn). Kept here as history, not as TODO.
