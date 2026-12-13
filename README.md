# Weave

Human–AI thinking workspace (V1).

**Data plane:** Node.js + **SQLite** via **Drizzle ORM** + `better-sqlite3`  
**UI:** React + React Flow (browser talks to the server over HTTP/SSE)  
**Domain writes:** CommandBus on the server (transactional history / undo)

## Why Drizzle (not Prisma)

| | Drizzle | Prisma |
|---|---|---|
| Fit for CommandBus / custom transactions | Explicit SQL + thin layer | Heavier client, nested-write opinions |
| SQLite | First-class with better-sqlite3 | Supported but less flexible |
| JSON-ish domain payloads (Proposal / History) | Easy text/JSON columns | Possible but awkward |
| Bundle / ops | Lightweight | Heavier codegen |

## Structure

- `packages/core` — domain, Zod contracts, CommandBus + handlers
- `apps/server` — SQLite + Drizzle, Command/Query HTTP API, OpenAI-compatible SSE
- `apps/web` — React canvas / editor / discussion (no IndexedDB)

## Setup

```bash
pnpm install
cp apps/server/.env.example apps/server/.env
# set OPENAI_API_KEY, or OPENCODE_API_KEY + OpenCode Go base URL/model
pnpm dev
```

`apps/server/.env` is loaded automatically by the server. It is gitignored — never commit real keys.

## AI provider

Weave calls any OpenAI-compatible `chat/completions` endpoint. The server accepts
either `OPENAI_API_KEY` or `OPENCODE_API_KEY`.

OpenCode Go example (`apps/server/.env`):

```bash
OPENCODE_API_KEY=...
OPENAI_BASE_URL=https://opencode.ai/inference/go/openai/v1
OPENAI_MODEL=deepseek-v4.1-flash
```

For OpenCode Go the server sends a stable `x-opencode-session` per discussion or
extraction request and identifies itself as `weave/0.1`.

- Web: http://127.0.0.1:5173
- Server: http://127.0.0.1:8787/health
- DB file default: `apps/server/data/weave.sqlite` (`WEAVE_DB_PATH` to override)

Vite proxies `/api` to the server.

## Scripts

- `pnpm dev` — web + server
- `pnpm test` / `pnpm typecheck`
