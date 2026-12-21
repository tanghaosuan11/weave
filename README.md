[简体中文](README.zh-CN.md) | English

# Weave

**Think together. Build understanding. Preserve knowledge.**

A human–AI collaborative workspace for organizing knowledge, evidence, and decisions around questions.

Weave connects questions, lines of thought, evidence, and judgments so people and AI can study, discuss, revise, and accumulate knowledge around the same problem over time.

> Current stage: local-first, single-user V1. The server-side SQLite database is the single source of truth; AI proposes changes through Proposals that users review before applying. Multi-user real-time collaboration and a general-purpose Agent Runtime are not implemented yet.

## Why Weave

Traditional AI chat leaves valuable thinking scattered in conversation logs. Conventional knowledge tools can store information, but they do not necessarily express the reasoning relationships between pieces of information, nor do they naturally support a process in which humans and AI advance a question together.

Weave is built around five goals:

- **Start from questions:** organize research around real questions, not isolated notes.
- **Make thinking visible:** connect questions, claims, facts, evidence, hypotheses, counterarguments, and conclusions.
- **Let AI participate in reasoning:** AI can join discussions, surface gaps, challenge assumptions, and generate reviewable change proposals.
- **Make changes reviewable:** AI can propose knowledge changes, but cannot alter knowledge state directly; changes need sources, rationale, and user confirmation.
- **Let knowledge evolve:** preserve sources, discussion history, change history, and judgments so existing conclusions can be revisited when conditions change.

Weave is not a chat-log manager, nor a tool that automatically turns AI answers into cards. AI answers are not knowledge by default; knowledge needs structure, relationships, provenance, and human judgment.

## How a Question Evolves in Weave

Consider the research question **"How will global rate hikes affect different countries?"**

1. **Question** — Define the question, scope, and sub-questions that need answers on the board.
2. **Research** — Gather materials on interest rates, inflation, exchange rates, capital flows, and fiscal burden; distinguish facts, evidence, hypotheses, and claims to verify.
3. **Reasoning** — Connect objects with explicit semantic relations: supports, contradicts, causes, depends on, related to, or part-of; add counterarguments and evidence gaps.
4. **Discussion** — Discuss with AI around the question or selected objects, constrain context scope, and preserve alternative branches and lines of reasoning.
5. **Decision** — Organize options, criteria, scenarios, and evidence; run structured analysis and let the human decide whether to accept, revise, or defer the result.
6. **Revisit** — When new data arrives, return to the original question, check whether assumptions still hold, and reconsider existing conclusions.

This is not a one-off AI response, but a working context that can evolve over time and be revisited and revised.

## Core Capabilities

### Knowledge Canvas

Organize knowledge with structured cards and explicit semantic relations instead of isolated pages.

- Knowledge types for questions, claims, facts, evidence, hypotheses, counterarguments, conclusions, and more.
- Semantic relations for support, contradiction, causation, dependency, relatedness, and part–whole structure.
- The same knowledge object can be reused across boards, with independent position and layout on each board.
- Sections, free-form canvas layout, relation focus, reading layout, and tidy layout.
- Card bodies support Markdown, math formulas, syntax highlighting, Mermaid diagrams, and attachments.

### Collaborative Discussion

Hold ongoing discussions with AI around questions, objects, and selected scope instead of dumping all context into a single prompt.

- Scoped discussions, pinned context, and traceable context snapshots.
- Multi-turn conversation, summaries, discussion outcome capture, branching discussions, backtracking, and conclusion markers.
- Explore and compare branches before deciding which path to pursue.
- Results from a discussion can be kept as Outcomes or promoted into knowledge objects through Proposals.

### Human-reviewed AI Proposals

AI can participate in research and suggest changes, but changes to knowledge state require review.

- AI can only generate Proposals: cards, relations, sections, and annotations to create or update, together with dependencies and sources.
- Users can select, adjust, reject, or apply operations as a whole; stale Proposals are detected before applying.
- Conflicts or missing dependencies do not result in partial writes.
- Operation sources, generation records, and review context are preserved so a piece of knowledge can be traced back.

### Decision & Revisit

Weave helps people judge what is not yet settled, not just manage what is already known.

- Decision Frames define the decision question, options, criteria, scenarios, and evidence.
- Every analysis run is stored, keeping model-generated output distinct from the version accepted by the user.
- Users explicitly commit their current judgment as a traceable Outcome.
- Re-entry / Revisit lets users re-examine conclusions when conditions change.
- Answer Audit checks the provenance of each claim in an AI answer and records corrections.

### Provenance, History & Audit

- Knowledge objects, relations, and annotations retain sources, generation metadata, and modification history viewable in Trace views.
- Domain writes go through the server-side CommandBus, using transactions and Revision checks for consistency.
- Persistent history stores before/after entity snapshots to support undo/redo, rather than keeping transient history only in front-end components.
- Conflict-safe undo/redo, Decision/Outcome coverage, HistoryState, a read-only history panel with operation summaries, global shortcuts, and edit-session coalescing are implemented; an append-only audit event log preserves provenance-critical actions independently of history pruning and is viewable in the history panel's Audit log tab; explicit multi-command grouping and history compression remain future work.

## Design Principles

- **AI proposes, humans decide.** Model output is untrusted; any AI suggestion that changes knowledge state needs human review and confirmation.
- **All domain writes go through the CommandBus.** Neither UI nor AI services write persisted knowledge directly; revisions and transactions underpin concurrency control.
- **Knowledge is not chat history.** Conversation is process; knowledge is structured sediment from that process. Provenance explains where content came from.
- **Local-first, single source of truth.** The local Node.js server owns the SQLite database; the browser keeps only transient UI state.
- **Agent Runtime is replaceable.** Weave owns its questions, context, knowledge, review, and decision systems; future external execution environments are extensions, not the product itself.

## Architecture Overview

```text
apps/web      React 19 + React Flow + Zustand + CodeMirror + Tailwind
              │  HTTP JSON / AI SSE
apps/server   Node.js + Hono + OpenAI-compatible Provider
              │  SQLite (better-sqlite3 + Drizzle ORM) + Query Services
packages/core Domain models, Zod contracts, CommandBus, Proposal/Decision/Context/Provenance logic
```

Core write path:

```text
UI action / AI Proposal
        ↓
CommandBus (transaction, Revision checks, domain rules)
        ↓
MutationRecorder (before / after snapshots) → SQLite History
        ↓
Queries and front-end state refresh
```

## Quick Start

Requirements: Node.js 20.12+ (22 LTS recommended) and pnpm (version pinned in `package.json` under `packageManager`).

```bash
pnpm install
cp apps/server/.env.example apps/server/.env
# Edit apps/server/.env and configure an OpenAI-compatible Provider for AI features
pnpm dev
```

Then open:

- Web: <http://127.0.0.1:5173>
- Health check: <http://127.0.0.1:8787/health>
- Default database: `apps/server/data/weave.sqlite` (override with `WEAVE_DB_PATH`)

The canvas, knowledge editing, import/export, and other local features work without an API key; AI requests require a configured provider.

OpenAI-compatible provider example:

```bash
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
```

OpenCode Go example:

```bash
OPENCODE_API_KEY=...
OPENAI_BASE_URL=https://opencode.ai/inference/go/openai/v1
OPENAI_MODEL=deepseek-v4.1-flash
```

Common scripts:

```bash
pnpm dev          # start web and server together
pnpm typecheck    # type-check all workspaces
pnpm test         # run all workspace tests
pnpm build        # build all workspaces
```

## Current Status

| Layer | Content |
|---|---|
| Current capabilities | Knowledge canvas, semantic relations, discussions and branching, Proposal review, Decision analysis, Outcomes, Provenance Trace, Revisit, Answer Audit, snapshot-based undo/redo |
| Current infrastructure | Local Node.js server, SQLite persistence, OpenAI-compatible Provider, single-user local workspace |
| Not yet implemented | Accounts and permissions, multi-user real-time collaboration, external project environments and domain tools, replaceable Agent Runtime (e.g. Pi) integration, independent long-term execution audit retention |

## Development Conventions

- Domain writes must go through the CommandBus and Zod contracts; do not modify tables directly from UI, routes, or AI services.
- Pass `expectedRevision` when updating existing entities; return `REVISION_CONFLICT` on conflicts rather than overwriting silently.
- Keep `packages/core` infrastructure-agnostic: no React, React Flow, Node API, or Provider SDK types.
- Update both Chinese and English i18n messages when adding user-visible copy.
- Prefer extracting complex interactions into pure functions with tests; cover SQLite transactions, queries, and migrations with integration tests.
