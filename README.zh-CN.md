[English](README.md) | 简体中文

# Weave

**Think together. Build understanding. Preserve knowledge.**

一个围绕问题组织知识、证据与决策的人机协作工作空间。

Weave 把问题、思考过程、证据和判断连接起来，让人与 AI 围绕同一个问题持续研究、讨论、修正和积累知识。

> 当前为本地优先、单用户 V1：服务端 SQLite 是唯一事实源，AI 通过 Proposal 提议、由用户审查后应用。多人实时协作与通用 Agent Runtime 尚未实现。

## 为什么是 Weave

传统 AI 对话把有价值的思考留在聊天记录里；普通知识管理工具可以保存信息，却不一定能表达信息之间的论证关系，也不天然承载人与 AI 共同推进问题的过程。

Weave 希望解决的是：

- **从问题开始：** 以真实问题组织研究，而不是从孤立的笔记开始。
- **让思考可见：** 将问题、主张、事实、证据、假设、反方论证和结论连接起来。
- **让 AI 参与推理：** AI 不只是回答问题，还能参与讨论、发现遗漏、提出质疑，并生成可审查的修改建议。
- **让改变可审查：** AI 可以提出知识修改，但不能直接改变知识状态；变更需要来源、依据和用户确认。
- **让知识持续演进：** 保留来源、讨论过程、变更历史和判断，使已有结论可以在条件变化后被重新审视。

Weave 不是聊天记录管理器，也不是“把 AI 回答自动变成卡片”的工具。AI 回答并不天然等于知识；知识需要结构、关系、来源和人的判断。

## 一个问题如何在 Weave 中演进

以研究问题 **“全球加息会如何影响不同国家？”** 为例：

1. **Question** — 在看板上明确问题、范围和需要回答的子问题。
2. **Research** — 收集利率、通胀、汇率、资本流动、财政负担等材料，区分事实、证据、假设和待验证的主张。
3. **Reasoning** — 用语义关系连接不同对象：支持、反驳、因果、依赖、相关或部分-整体；补上反方论证和证据缺口。
4. **Discussion** — 围绕问题或选中对象与 AI 讨论，限定上下文范围，保留不同讨论分支和推演过程。
5. **Decision** — 组织选项、评价标准、情景与证据，运行结构化分析；由人决定接受、修改还是暂缓分析结果。
6. **Revisit** — 新数据出现后，回到原来的问题，检查假设是否仍成立，并重新审视已有结论。

整个过程不是一次性的 AI 回答，而是一个可以长期演进、回到原处继续修正的工作上下文。

## 核心能力

### 知识画布

用结构化卡片和显式语义关系组织知识，而不是把内容堆在孤立页面里。

- 支持问题、主张、事实、证据、假设、反方论证、结论等知识类型。
- 用「支持 / 反驳 / 因果 / 依赖 / 相关 / 部分-整体」等关系表达论证结构。
- 同一知识对象可以在多个看板中复用，在不同看板拥有独立位置与布局。
- 支持 Section、自由画布、关系聚焦、阅读布局与整理布局。
- 卡片正文支持 Markdown、数学公式、代码高亮、Mermaid 图表和附件。

### 人机协作讨论

围绕问题、对象和选定范围与 AI 持续讨论，而不是把所有上下文一次性丢给模型。

- 支持限定讨论范围、Pinned Context 和可追溯的上下文快照。
- 支持多轮对话、总结、讨论成果整理，以及分支讨论、回溯和结论标记。
- 不同分支可以分别探索、比较，再决定哪条路径值得继续。
- 讨论中形成的结果可以保留为 Outcome，或通过 Proposal 提升为知识对象。

### 可审查的 AI Proposal

AI 可以参与研究和提出修改，但知识状态的改变必须经过审查。

- AI 只能生成 Proposal：待创建/修改的卡片、关系、Section 和注解，以及依赖关系和来源。
- 用户可以选择、调整、拒绝或整体应用操作；应用前会检查 Proposal 是否已经过期。
- 应用发生冲突或依赖缺失时不会部分写入。
- 保留操作来源、生成记录与审查过程，以便追溯一项知识如何形成。

### Decision 与再审视

Weave 不只管理已经知道的东西，也帮助人判断尚未确定的事情。

- 用 Decision Frame 明确决策问题、选项、评价标准、情景和证据。
- 保存每次分析运行，同时区分模型生成结果与用户接受的版本。
- 用户显式提交当前判断，形成可追溯的 Outcome。
- 条件变化时通过 Re-entry / Revisit 重新检查既有结论。
- Answer Audit 可以核对 AI 回答中每条主张的来源，并记录修正过程。

### 来源、历史与审计

- 知识对象、关系和注解保留来源、生成方式与修改记录，可在 Trace 视图查看。
- 领域写入统一经过服务端 CommandBus，以事务和 Revision 校验保证一致性。
- 基于实体前后快照的持久 History 支持撤销/重做，而不是只存在于前端组件中的临时历史。
- 撤销/重做冲突保护、Decision/Outcome 可撤销覆盖、HistoryState、只读历史面板与操作描述、全局快捷键和编辑会话合并已实现；追加式审计事件日志独立于历史裁剪保留关键来源/审核事实，并可在历史面板的“审计记录”页查看；显式多命令分组与历史压缩仍属后续工作。

## 设计原则

- **AI 提议，人决定。** 模型输出不可信，任何影响知识状态的 AI 建议都需要人的审查和确认。
- **所有领域写入走 CommandBus。** UI 与 AI 服务都不能直接修改持久化知识； Revision 与事务是并发控制的基础。
- **知识不是聊天记录。** 对话是过程，知识是对过程的结构化沉淀；Provenance 用于解释内容从何而来。
- **本地优先，单一事实源。** 当前版本由本地 Node.js 服务持有 SQLite 数据库；浏览器只保存临时 UI 状态。
- **Agent Runtime 可替换。** Weave 拥有自己的问题、上下文、知识、审查和决策体系；未来的外部执行环境是能力扩展，不是产品本身。

## 架构概览

```text
apps/web      React 19 + React Flow + Zustand + CodeMirror + Tailwind
              │  HTTP JSON / AI SSE
apps/server   Node.js + Hono + OpenAI-compatible Provider
              │  SQLite (better-sqlite3 + Drizzle ORM) + Query Services
packages/core 领域模型、Zod 合约、CommandBus、Proposal/Decision/Context/Provenance 应用逻辑
```

核心写入路径：

```text
UI 操作 / AI Proposal
        ↓
CommandBus（事务执行、Revision 校验、领域规则）
        ↓
MutationRecorder（before / after 快照）→ SQLite History
        ↓
查询与前端状态刷新
```

## 快速开始

环境要求：Node.js 20.12+（推荐 22 LTS）与 pnpm（版本见 `package.json` 的 `packageManager`）。

```bash
pnpm install
cp apps/server/.env.example apps/server/.env
# 编辑 apps/server/.env，配置 OpenAI-compatible Provider 后即可使用 AI 功能
pnpm dev
```

启动后访问：

- Web：<http://127.0.0.1:5173>
- 健康检查：<http://127.0.0.1:8787/health>
- 默认数据库：`apps/server/data/weave.sqlite`（可通过 `WEAVE_DB_PATH` 覆盖）

不配置 API Key 也可以使用画布、知识编辑、导入导出等本地功能；AI 请求需要配置 Provider 后才能工作。

OpenAI-compatible Provider 示例：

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

常用脚本：

```bash
pnpm dev          # 同时启动 web 与 server
pnpm typecheck    # 所有 workspace 类型检查
pnpm test         # 所有 workspace 测试
pnpm build        # 构建所有 workspace
```

## 当前状态

| 层次 | 内容 |
|---|---|
| 当前能力 | 知识画布、语义关系、讨论与分支、Proposal 审查、Decision 分析、Outcome、Provenance Trace、Revisit、Answer Audit、快照式撤销/重做 |
| 当前基础设施 | 本地 Node.js 服务、SQLite 持久化、OpenAI-compatible Provider、单用户本地工作区 |
| 尚未实现 | 账号与权限、多人实时协作、外部项目环境与领域工具接入、可替换 Agent Runtime（如 Pi）集成、独立的长期执行审计保留策略 |

## 开发约定

- 领域写入必须通过 CommandBus 与 Zod 合约；不要在 UI、路由或 AI 服务中直接改表。
- 修改已有实体时使用 `expectedRevision`，冲突返回 `REVISION_CONFLICT`，不要静默覆盖。
- `packages/core` 保持基础设施无关，不引入 React、React Flow、Node API 或 Provider SDK 类型。
- 新增用户可见文案时同步更新中文与英文 i18n。
- 复杂交互优先抽成纯函数并补测试；SQLite 事务、查询和迁移补集成测试。
