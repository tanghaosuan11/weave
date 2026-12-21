# Weave

**人与 AI 共同维护的可追溯思考工作空间**

Weave 不是聊天记录管理器，也不是“把 AI 回答自动变成卡片”的工具。它把问题、观点、事实、证据、假设、反方论证与结论放在一张可持续演进的画布上，通过明确的语义关系、结构化讨论、Decision 分析和可审查的 Proposal，让人和 AI 围绕真实问题一起推进思考。

> 当前阶段：本地优先、单用户 V1。服务端 SQLite 是唯一事实源，浏览器不保存 IndexedDB 数据副本；账号体系、多人实时协作和完整 Agent Runtime 尚未实现。

---

## 核心能力

### 知识画布

- 八种 `KnowledgeObject`：`note`、`question`、`claim`、`evidence`、`fact`、`hypothesis`、`counterargument`、`conclusion`。
- 六种显式语义关系：`supports`、`contradicts`、`causes`、`depends_on`、`related_to`、`part_of`。
- 对象独立于看板；`BoardPlacement` 记录同一对象在不同 Board 上的位置、尺寸与所属 Section。
- 卡片支持 Markdown / GFM、数学公式（KaTeX）、代码高亮、Mermaid 图表与附件。
- 支持关系视图、焦点/网络布局、阅读布局、整理布局、分支布局与 Section 折叠等画布操作。
- 快速捕获、卡片搜索、中英文界面、Workspace 导入/导出。

### 人机讨论与分支

- 围绕 Board 或选中对象发起 Discussion，支持 Pinned Context、范围过滤和权威上下文快照（`contextSnapshot`）。
- 多轮对话流式输出，回答可引用看板内容，并保存引用来源与上下文边界。
- 支持 Discussion Summary、Outcome 归纳与长期记忆；Outcome 可保留、编辑、归档或提升为知识卡片。
- 原生分支讨论：锚定卡片节点、回溯标记、结论标记、分支比较与按分支布局。

### Proposal：AI 提议，人审查

- AI **不直接写入知识层**。它只能生成 `AIProposalRecord`，包含待应用的操作列表、依赖关系、来源与 stale 校验基准。
- 用户可以审查、逐项接受或拒绝、调整依赖闭包后整体应用 Proposal。
- 应用前校验 `baseBoardRevision`、`baseObjectRevisions`、关系修订与 promotion 来源，过期提案返回 `PROPOSAL_STALE`。
- 从讨论引用、提取（Extract）、结晶（Crystallize）到 Proposal Apply 的路径都保留来源信息。

### Decision 与再审视

- 用 `DecisionFrame` 明确决策问题、Options、Criteria、Scenarios、Evidence 及相关卡片。
- 每次分析保存为独立的 Analysis Run，同时保留模型生成结果与用户接受的版本。
- 用户显式提交决策结果，生成 `DiscussionOutcome` 并写入 `Decision.currentDecision`。
- Re-entry / Revisit 支持在条件变化后重新检查已有结论；Answer Audit 可核对 AI 回答中每条主张的来源与修正历史。

### 可追溯性与历史

- 知识对象、关系、注解、Proposal 操作保留 `origin` / `sources` / `generatedBy` 等信息，可在对象、关系、注解的 Trace 视图中追溯来源与修改。
- 所有领域写入统一经过服务端 `CommandBus`：事务执行、Revision 校验、`MutationRecorder` 记录前后实体快照。
- 基于快照的持久化 History 支持撤销/重做；不是只存在于前端画布组件里的临时状态。

---

## 架构概览

```text
┌──────────────────────────── apps/web ────────────────────────────┐
│ React 19 + React Flow + Zustand + CodeMirror + Tailwind           │
│ 画布 / 知识编辑 / 讨论 / Proposal / Decision / Trace / Revisit    │
│ 只保存临时 UI 状态，通过 HTTP JSON 与 AI SSE 访问服务端            │
└────────────────────────────────┬──────────────────────────────────┘
                                 │ /api/v1/*
┌────────────────────────────────▼──────────────────────────────────┐
│ apps/server                                                       │
│ Hono HTTP API                                                     │
│   /api/v1/data/*  查询、命令、Undo/Redo、导入导出、附件             │
│   /api/v1/ai/*    上下文准备、对话、提取、总结、分析、审查           │
│ AI Orchestrator + OpenAI-compatible provider                      │
│ SQLite（better-sqlite3 + Drizzle ORM） + Query Services           │
└────────────────────────────────┬──────────────────────────────────┘
                                 │ workspace package
┌────────────────────────────────▼──────────────────────────────────┐
│ packages/core                                                     │
│ 领域模型、Zod 合约、CommandBus、MutationRecorder、命令处理器         │
│ Proposal / Decision / Context / Provenance / Review 应用逻辑        │
└───────────────────────────────────────────────────────────────────┘
```

### 关键设计约束

1. **服务端 SQLite 是唯一事实源。** 前端 Zustand 只保存临时 UI 状态；看板布局偏好如 viewport 可以单独保存，但不进入领域 History。
2. **领域写入只走 CommandBus。** UI 与 AI 都不能直接写数据库；每个命令在事务中执行，校验 `expectedRevision`，冲突返回 `REVISION_CONFLICT`。
3. **AI 提议与业务写入分离。** AI 输出不可信，只能生成 Proposal；用户确认后由 `apply_proposal` 一次命令写入知识层。
4. **Provenance 与 History 分开理解。** History 负责用户可撤销操作；来源、引用、生成与审核信息用于解释“内容从哪里来”。
5. **领域层与 UI/基础设施解耦。** `packages/core` 不依赖 React、React Flow、Node API 或具体 AI Provider；可在 Web 与 Server 之间共享类型与应用逻辑。

### 技术选型

| 层级 | 选择 | 说明 |
|---|---|---|
| 前端 | React 19、TypeScript、Vite、Tailwind CSS 4 | 现代 SPA，Vite 代理 `/api` 到服务端 |
| 画布 | `@xyflow/react`（React Flow） | 只负责渲染与交互，领域模型不依赖节点/边类型 |
| 界面状态 | Zustand | 仅保存选择、面板、预览、错误等临时状态 |
| 编辑器 | CodeMirror 6 + Markdown Live Preview | 知识卡片正文编辑 |
| 后端 | Node.js、Hono、Zod | 本地 HTTP 服务与 AI 编排 |
| 持久化 | SQLite、`better-sqlite3`、Drizzle ORM | 本地单文件数据库；JSON payload 列 + 索引字段，显式事务控制 |
| 测试 | Vitest | core / server / web 单元与 SQLite 集成测试 |

---

## 仓库结构

```text
weave/
├── apps/
│   ├── web/                         # React 前端
│   │   └── src/
│   │       ├── app/                 # AppShell、命令与错误展示
│   │       ├── components/ui/       # 基础 UI 组件
│   │       ├── features/
│   │       │   ├── canvas/          # React Flow 画布、节点、边、布局、路由
│   │       │   ├── knowledge/       # 卡片、编辑器、附件、Trace
│   │       │   ├── discussion/      # 讨论面板、分支、总结、Outcome
│   │       │   ├── proposal/        # Proposal 审查与比较
│   │       │   ├── decision/        # Decision Frame / Analysis / Outcome
│   │       │   ├── provenance/      # 来源与上下文追溯
│   │       │   ├── revisit/         # 条件变化后的再审视
│   │       │   ├── review/          # 思考评审
│   │       │   └── quick-capture/   # 快速捕获
│   │       ├── infrastructure/http/ # API Client
│   │       ├── state/               # Zustand UI 状态
│   │       └── i18n/                # 中 / 英文文案
│   └── server/                      # Node.js 服务
│       └── src/
│           ├── http/                # data / ai / attachment 路由
│           ├── ai/                  # 编排、Provider、上下文、审核、分析
│           ├── app/                 # CommandBus 装配
│           └── infrastructure/
│               ├── db/              # SQLite schema、迁移、事务执行器
│               ├── queries.ts       # 读模型查询
│               └── attachments.ts
├── packages/
│   └── core/                        # 共享领域与应用核心
│       └── src/
│           ├── domain/              # board / knowledge / relation / discussion / decision / proposal / history / attachment
│           ├── contracts/           # Zod 请求、命令、Proposal、Review 等合约
│           └── application/         # CommandBus、handlers、context、proposal、review、provenance 等
├── docs/                            # 本地设计笔记与验证记录（未纳入版本控制）
├── package.json
└── pnpm-workspace.yaml
```

---

## 快速开始

### 环境要求

- Node.js 20.12+（推荐 22 LTS；服务端使用 `process.loadEnvFile` 加载 `.env`）
- pnpm（使用 `package.json` 中 `packageManager` 指定的版本；可通过 `corepack enable` 管理）

### 安装与启动

```bash
pnpm install
cp apps/server/.env.example apps/server/.env
# 编辑 apps/server/.env，至少配置一个 LLM API Key 才能使用 AI 功能
pnpm dev
```

启动后：

- Web：<http://127.0.0.1:5173>
- Server 健康检查：<http://127.0.0.1:8787/health>
- 默认数据库：`apps/server/data/weave.sqlite`（可通过 `WEAVE_DB_PATH` 覆盖）

`apps/server/.env` 会被服务端自动加载，且已被 gitignore。**不要提交真实密钥。**

> 不配置 API Key 也可以启动并使用画布、知识编辑、导入导出等本地功能；AI 请求会失败并在启动日志中提示未配置 Provider。

### AI Provider

Weave 调用任意兼容 OpenAI `chat/completions` 的端点，API Key 优先读取 `OPENAI_API_KEY`，没有时回退到 `OPENCODE_API_KEY`。

OpenAI 示例：

```bash
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
```

OpenCode Go 示例：

```bash
OPENCODE_API_KEY=...
OPENAI_BASE_URL=https://opencode.ai/inference/go/openai/v1
OPENAI_MODEL=deepseek-v4.1-flash
```

使用 OpenCode Go 时，服务端会为每个 Discussion 或提取请求发送稳定的 `x-opencode-session`，并以 `weave/0.1` 标识客户端。

### 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `OPENAI_API_KEY` | — | OpenAI 兼容 API Key；AI 功能必需 |
| `OPENCODE_API_KEY` | — | `OPENAI_API_KEY` 为空时的回退 Key |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | OpenAI 兼容端点地址 |
| `OPENAI_MODEL` | `gpt-4o-mini` | 默认模型 |
| `HOST` | `127.0.0.1` | 服务监听地址 |
| `PORT` | `8787` | 服务端口 |
| `WEAVE_DB_PATH` | `./data/weave.sqlite` | SQLite 文件路径（相对服务进程工作目录） |
| `AI_CONTEXT_WINDOW_TOKENS` | `128000` | 上下文窗口预算，最小 16000 |
| `AI_REQUEST_TIMEOUT_MS` | `180000` | AI 请求超时（毫秒） |
| `AI_ANSWER_TIMEOUT_MS` | 回退到总超时 | 问答模式单独超时 |
| `AI_PROPOSE_TIMEOUT_MS` | 回退到总超时 | Proposal 模式单独超时 |
| `AI_REVIEW_TIMEOUT_MS` | 回退到总超时 | Review 模式单独超时 |
| `AI_EXTRACT_TIMEOUT_MS` | 回退到总超时 | Extract 模式单独超时 |

---

## 常用脚本

在仓库根目录：

```bash
pnpm dev          # 同时启动 web 与 server
pnpm dev:web      # 只启动前端
pnpm dev:server   # 只启动后端
pnpm typecheck    # 所有 workspace 类型检查
pnpm test         # 所有 workspace 测试
pnpm build        # 构建所有 workspace
```

按 workspace 运行：

```bash
pnpm --filter @thinking/core test
pnpm --filter @thinking/server test
pnpm --filter @thinking/web test

pnpm --filter @thinking/web bench:route    # 画布路由性能基准
pnpm --filter @thinking/server eval:review # 思考评审评测
```

---

## 数据模型与写入流程

### 核心实体

| 实体 | 作用 |
|---|---|
| `Workspace` / `Board` | 工作区与看板 |
| `KnowledgeObject` | 可复用的知识卡片（八种类型） |
| `Relation` | 对象之间的有向语义关系，与 React Flow Edge 分离 |
| `BoardPlacement` / `Section` | 对象在某个 Board 上的位置、尺寸与分区 |
| `Discussion` / `Message` | 围绕看板或选中对象的人机对话；支持分支与上下文快照 |
| `DiscussionSummary` / `DiscussionOutcome` | 讨论总结与用户确认/保留的成果 |
| `AIProposalRecord` | AI 生成的待审查操作集合及来源、依赖与基准修订 |
| `Decision` | Decision Frame、Analysis Runs 与当前提交结果 |
| `Attachment` | 看板附件元数据与内容（SQLite BLOB） |
| `HistoryEntry` | 命令级前后实体快照，用于持久撤销/重做 |

### 写入流程

```text
UI 操作 / AI Proposal
        │
        ▼
POST /api/v1/data/commands  或  /api/v1/ai/*
        │
        ▼
CommandBus.execute(envelope)
  ├─ 选择 CommandHandler
  ├─ 开启 SQLite 事务
  ├─ handler 校验 Revision / 引用 / 领域规则
  ├─ MutationRecorder 记录 before / after
  ├─ undoable 命令写入 HistoryEntry
  └─ 提交事务
        │
        ▼
前端刷新受影响的查询（BoardSnapshot / Discussion / Decision / Trace …）
```

AI 流式回答的 partial 文本属于 transient operational state，不进入 History；但用户消息、助手消息完成/失败状态、Proposal 创建、Answer Audit、Decision 提交等仍然经过 CommandBus。

---

## HTTP API 概览

- **Data API** `/api/v1/data/*`
  - 查询：`/bootstrap`、`/workspace`、`/boards/:id/snapshot`、`/objects/:id`（含 trace）、`/discussions/:id/...`、`/proposals/:id`、`/decisions/:id`
  - 写入：`POST /commands`、`POST /undo`、`POST /redo`
  - 数据管理：`GET /workspace/:id/export`、`POST /workspace/import`
  - 附件：`/api/v1/data/attachments`
- **AI API** `/api/v1/ai/*`
  - 上下文准备：`/context/prepare`
  - 对话：`/assistant-turns/:messageId/continue`、`/cancel`、`/turn`
  - 提取与整理：`/extract`、`/extract/relations`、`/extract/updates`、`/summary`、`/crystallize`、`/synthesize`
  - 分析与审核：`/decision-analysis`、`/compare`、`/review`、`/audit-answer`、`/answer-audit/jobs`
- **健康检查**：`GET /health`

本地开发时 Vite 会把 `/api` 代理到 `http://127.0.0.1:8787`。

---

## 开发约定

- 所有持久化领域修改必须经过 `CommandBus` 与 Zod 合约，不要在路由、前端或 AI 服务中直接修改表数据。
- Revision 是乐观并发控制的基础；修改已有实体时传入 `expectedRevision`，冲突应恢复为 `REVISION_CONFLICT`，不要静默覆盖。
- `packages/core` 保持基础设施无关：不引入 React、React Flow、Node API 或 Provider SDK 类型。
- 新增用户可见文案时同时更新 `apps/web/src/i18n/messages/en.ts` 和 `zh.ts`。
- 复杂交互优先抽成纯函数并补单元测试；SQLite 事务、查询与迁移在 `apps/server` 中补集成测试。
- 涉及历史/撤销语义时，先明确快照边界、冲突策略和用户可见粒度，再改 Command 与前端交互。

---

## 已知边界与后续方向

- 当前为单用户本地服务，无登录、权限与多人实时协作；不要直接暴露到公网。
- 撤销/重做基于完整实体快照与持久 History；并发写入冲突保护、Decision 等领域的撤销覆盖、前端快捷键与编辑会话粒度仍在持续完善。
- 当前 AI 集成采用单次请求编排（讨论、提取、总结、分析、审查、审计）；Pi 或其他 Agent Runtime 的长期接入边界记录在架构 ADR 中，尚未实施。
- 本地 `docs/` 保存设计笔记、评测与验证记录，但不随仓库分发。
