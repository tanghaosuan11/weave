# Decision Frame / Analysis Run — 规划与 ADR

> 状态：Slice 0–5 implemented；V1 decision loop complete；H1–H2 hardening done  
> 日期：2026-12-14  
> 范围：V1 决策分析闭环  
> 原则：不扩张通用知识图本体；不改变 Summary / Synthesis / Compare 的现有职责；不进入全局 Undo。

## 0. 实施进度

| Slice | 状态 | 提交 |
| --- | --- | --- |
| 0 — Tags + Context Manifest | Done | `07c6946` |
| 1 — Decision Frame | Done | `e0bac8d` |
| 2 — Decision Analysis Draft | Done | `4e678e9` |
| 3 — Analysis Run + Outcome | Done | `f067392` |
| 4 — Re-entry / Stale / Review | Done | `dee5d3b` |
| 5 — Decision Lens | Done | `2444014` |
| H1 — AI Timeout & Error Visibility | Done | `fa33805` |
| H2 — acceptedAnalysis Editing | Done | `b282f63` |
| H3 — Real Decision Validation | Next | — |

Slice 1 已实现：

- `Decision` 聚合 + `decisions` 表；
- `create_decision` / `update_decision_frame` / `archive_decision`；
- 从现有卡片创建 frame，标签/类型确定性角色建议；
- composition / compositionNotes；
- `Discussion.decisionId` 关联；
- Context Builder 按 frame 加载，并注入 `decision` 与 `decisionRole`；
- Context manifest 显示决策框架完整度；
- Export/Import schema v3。

Slice 1 明确未实现：Analysis Run、currentDecision、Compare 持久化、Stale/Re-entry、Decision Lens、Discussion Branch。

Slice 2 已实现：

- alias-only `DecisionAnalysis` 契约；
- 独立 `/api/v1/ai/decision-analysis` 端点；
- 服务端加载权威 frame，模型只输出 `O/K/S/E` alias；
- 完整 Option × Criterion 覆盖校验；
- Scenario ranking 全覆盖校验；
- Rule / source / evidence 引用校验；
- 无来源的 direct/inference 自动降级为 unknown + warning；
- 临时分析 Dialog：矩阵、情景排序、条件规则、证据缺口、假设、来源跳转、取消/重试；
- StrictMode-safe 请求生命周期。

Slice 2 明确未实现：Analysis Run 持久化、`generatedAnalysis` / `acceptedAnalysis`、`currentDecision`、Outcome 链接、Stale/Re-entry、Decision Lens、Compare 持久化。

Slice 3 已实现：

- `DecisionAnalysisRun` / `DecisionCurrent` 领域类型与 schema；
- `save_decision_analysis_run`：不可变 Run、`inputSnapshot` 权威校验、共享 SHA-256 `inputHash`；
- 保存前校验 frame/成员 revision、来源消息、证据引用，且同时校验 `generatedAnalysis` 与 `acceptedAnalysis`；
- `commit_decision`：从 Run 创建 `kind="decision"` 的 DiscussionOutcome，写入 `capturedFrom.kind="decision_analysis"`，并更新 `currentDecision`；
- Outcome captureKey 去重与 dismissed 恢复；
- Analysis Dialog 保存、选择规则/自由文本、确认决定；
- Outcomes 区显示“来自决策分析”；
- 真实看板验证：20 条 evaluation / 5 条 scenario ranking / 5 条 rule，保存与提交均成功。

Slice 3 明确未实现：Stale 派生判断、Re-entry 展示旧 Run、Review/覆盖缺口、Decision Lens、Compare 持久化。旧 Run 目前仍可读取，但 UI 尚未展示历史 Run。

Slice 4 已实现：

- 纯派生 `inspectDecisionAnalysisRun`：frame revision + inputSnapshot revision 对比，不写回 stale；
- 对象级变化：changed / missing，区分 Frame revision 与源对象 revision；
- 影响范围：引用变化证据的 evaluation、scenario ranking、rule；
- Re-entry 决策块：当前决定、最新 Run、是否 stale、变化对象、受影响评估/规则、证据缺口/未知项；
- “查看记录” Dialog：Run 列表、旧 Run 内容、覆盖/来源/未知/缺口/假设/不确定性、stale 详情；
- 一键重新分析；
- 真实看板验证：修改 E2 后 Re-entry 显示 1 个输入变化、6 条评估、2 条规则；记录 Dialog 显示 2 个情景受影响。

Slice 4 明确未实现：精确依赖传播（只做对象级引用）、自动失效旧决定、Stale 写回、Decision Lens、Compare 组件复用。

Slice 5 已实现：

- `Decision Lens` 专用视图：Frame、当前决定、Run 选择、Matrix、Scenario、Rules、Evidence gaps、Assumptions、Uncertainties；
- 抽取 Compare 的 `MatrixTable`，Compare 与 Decision Lens 共用矩阵外壳；
- 抽取 Decision analysis sections / metrics，Analysis Dialog、Runs Dialog、Lens 共用渲染；
- Lens 可直接从当前新鲜 Run 确认决定；stale Run 禁止提交；
- 与编辑 Frame、重新分析、查看记录、定位对象打通；
- 真实看板验证：20/20 决策单元格、5/5 情景、5 条规则、5 个证据缺口、4 条假设；从 Lens 提交后 `currentDecision` 指向新 Run。

Slice 5 明确未实现：Compare 持久化、多 Decision 依赖、Discussion 分支树、自动规则执行、跨 Board 决策。

Post-V1 hardening：

- H1 已实现：provider 级 180s deadline，覆盖 fetch 与流式读取；超时抛出 `TIMEOUT`，决策分析端点返回 504，UI 显示“分析超时，请重试或缩小决策框架”；`AI_REQUEST_TIMEOUT_MS` 可配置；`runTurn` 同样映射为 `TIMEOUT`。
- H2 已实现：矩阵单元格可编辑 assessment / basis / rationale / source refs；`generatedAnalysis` 保持模型原样，`acceptedAnalysis` 单独写入；保存后编辑锁定；单元格显示“已编辑”与批量计数；服务端继续校验 accepted 覆盖/来源/引用。
- H3 下一步：用 3 个真实决策验证 Lens、Run、Commit、Re-entry 的实际使用，再决定 Compare 持久化、多 Decision 依赖、分支树或自动规则执行。

## 1. 背景

两次真实研究员走查暴露了同一个断层：

1. 用户能在画布上组织问题、选项、标准、情景、证据和假设；
2. AI 能在被明确要求时生成很好的决策表、情景排序和条件化规则；
3. 但这些结构没有被组装进 AI 的上下文，也没有被沉淀成可复查的决策工件。

关键证据：

- 第一次走查：`docs/researcher_walkthrough_2026-12-14.md`
- 第二次走查：`docs/researcher_walkthrough_2026-12-14-decision-paths.md`

第二次走查的看板：

- `中学生生成式 AI 作业治理`
- `ed6181d4-ca2f-4f6e-8108-2ee5319e1198`
- 4 个选项、5 项标准、5 种情景、5 条证据、4 个假设；
- AI 输出 3 张表、R1–R9 条件化规则；
- Synthesis 最终只产生 3 个 hypothesis + 3 个 question + 5 条关系；
- Summary 把决策表压成 bullet；
- Compare 只能临时查看，不能沉淀；
- 讨论 context 只包含 10 个对象，缺少标准、情景和证据。

## 2. 结论

V1 不新增 `option` / `criterion` / `scenario` / `decision_rule` 等 KnowledgeObject 类型，也不做通用决策树引擎。

V1 做一个引用现有卡片的决策工件：

```text
DecisionFrame（输入）
    → DecisionAnalysisRun（不可变分析）
    → DiscussionOutcome(kind="decision")（用户确认）
```

三者的生命周期不同，不能合并：

- Frame 是可反复修改的输入；
- Analysis Run 是一次分析的历史记录；
- Outcome 是用户确认的阶段性决定。

## 3. 非目标

V1 明确不做：

- 不新增四种 KnowledgeObject 类型；
- 不把 Summary 改成决策数据库；
- 不让 Synthesis 承担完整决策分析；
- 不直接保存 Compare 结果作为 Decision；
- 不把 Decision Analysis 包装成 `AIProposalRecord.operations`；需要进入知识图时再生成普通 Proposal；
- 不做通用规则引擎；
- 不做完整 Discussion 分支树；
- 不自动保存 AI 分析；
- 不让客户端提交权威对象内容；
- 不在用户未定义权重时生成加权总分；
- 不把 Decision 聚合加入全局 `HISTORY_TABLES`。

## 4. 术语

| 术语 | 含义 |
| --- | --- |
| `Decision` | 一个 board-scoped 决策问题聚合，包含 Frame、Analysis Runs 和当前决定 |
| `DecisionFrame` | 用户确认的分析输入：问题、选项、标准、情景、证据及其角色 |
| `DecisionAnalysisDraft` | 模型返回、尚未保存的结构化分析 |
| `DecisionAnalysisRun` | 用户确认后保存的不可变分析记录 |
| `DecisionCurrent` | 当前有效的用户决定指针，指向某个 Outcome 和 Analysis Run |
| `DiscussionOutcome(kind="decision")` | 用户确认的阶段性决定，继续复用现有 Outcome → conclusion 路径 |

不新建 `DecisionOutcome` 领域类型。

### 4.1 与现有概念的区别

| 现有概念 | 它回答的问题 | 为什么不能替代 Decision |
| --- | --- | --- |
| `DiscussionScope` | 本轮讨论带哪些对象 | 它是临时上下文范围，不是持久化的角色框架 |
| `DiscussionSummary` | 我们讨论过什么 | 它是讨论记忆，不是结构化决策分析 |
| `DiscussionOutcome` | 这次讨论留下了什么阶段性成果 | 它是一段文本 + kind，不是规则集或分析历史 |
| `AIProposalRecord` | 要对知识图执行哪些修改 | 它是图操作批处理，不是决策工件 |
| `Compare` | 临时比较几张卡 | 契约窄、结果不持久、没有 Scenario/Rule |
| `KnowledgeObject` | 正式进入知识图的内容 | 不应为决策扩四种新类型 |

## 5. 当前代码约束

以下约束必须在设计中显式处理：

1. `DiscussionContextSnapshot` 嵌在 `UserMessage` 里，没有独立的 `contextSnapshotId` 或表。
2. `AIContext` 当前没有 `tags` 字段；`context-builder` 也没有传 tags。
3. Context Builder 已有 `selection / inquiry / open` 三种路径，以及 `pinnedObjectIds`、`turnReferenceIds` 和预算限制：
   - `MAX_FOCUS = 24`
   - `MAX_RELATED = 12`
   - `MAX_SECOND_HOP = 6`
4. Compare 契约：
   - 2–4 个对象；
   - 维度由模型生成；
   - 没有 Criterion / Scenario / Rule 引用；
   - 结果只存在 React local state。
5. Discussion Synthesis 限制：
   - 最多 5 个对象；
   - 最多 8 条关系；
   - 最多 3 个开放问题。
6. `HISTORY_TABLES` 当前包含 boards、objects、relations、placements、sections、proposals、discussions、discussionOutcomes；Decision 不应加入。
7. Export/Import 当前是 schema v1/v2；新增 Decision 需要 v3。
8. SQLite Transaction Runner 使用 `BEGIN IMMEDIATE` 串行处理事务，但模型生成在事务外，保存时必须做 revision/input 校验。

## 6. 关键决策

### D1. 不扩张 KnowledgeObject 本体

选项、标准、情景、证据仍然是普通卡片：

- option 可以是 `note` / `claim` / `hypothesis`；
- criterion 可以是 `note` / `claim`；
- scenario 可以是 `note` / `question`；
- evidence 是现有 `evidence`。

角色属于 `DecisionFrame`，不属于 KnowledgeObject。

### D2. Decision 是 board-scoped 聚合

`Decision` 属于一个 Board 和一个 Workspace。  
所有 Frame 引用对象必须属于同一 Workspace，V1 要求同一 Board。

### D3. V1 必须有 primary Discussion

`DiscussionOutcome` 是 discussion-scoped 的，因此 Decision 必须有一个 primary Discussion，用于承载用户最终确认的 Outcome。

规则：

- 从已有 Discussion 创建 Frame 时，使用该 Discussion；
- 从画布选择创建 Frame 时，要求用户先进入/创建一个 Discussion；
- 不从系统伪造用户消息；
- 其他 Discussion 可以引用同一个 Decision，但 Outcome 归属 primary Discussion；
- `Discussion` 增加可选 `decisionId` 字段，`create_decision` 同时更新 primary Discussion 的 `decisionId`，便于 UI/Context Builder 直接定位；
- V1 一个 Discussion 最多关联一个 active Decision；如果已有 active Decision，创建时要求用户打开现有 Decision 或新建 Discussion；
- 归档 Decision 时保留 Discussion 链接，由 UI 显示“已归档”；归档后允许创建新的 Decision 并替换链接，旧 Decision 及其 Runs 保留。

### D4. Frame 角色建议优先使用确定性规则

Frame 创建时根据已有信息给出建议：

| 卡片信息 | 建议角色 |
| --- | --- |
| `type = question` | Question |
| `type = evidence` | Evidence |
| `tag = option` | Option |
| `tag = criterion` | Criterion |
| `tag = scenario` | Scenario |
| 不明确的 note / claim | 待用户确认 |

不为此增加 LLM 调用。AI 辅助分类可以后续再加。

### D5. Frame 需要 composition 语义

仅靠 options 列表无法表达：

- 四选一；
- 可以组合；
- 部分互斥、部分可组合。

V1 在 Frame 上加：

```ts
type OptionComposition = "alternatives" | "composable" | "mixed";
```

- `alternatives`：互斥候选方案；
- `composable`：方案可以组合；
- `mixed`：部分互斥、部分可组合，由 Analysis 给出组合建议，由用户确认。

`mixed` 必须填写 `compositionNotes`，例如：

> A 与 C 互斥；B 可与 C/D 组合；D 是边界容器。

V1 不做通用约束编辑器或规则引擎。

### D6. 默认使用序数判断，不使用伪精确评分

默认 Analysis 不输出 1–5 分或加权总分。

每个评估单元使用：

```ts
assessment: "favorable" | "mixed" | "unfavorable" | "unknown";
basis: "direct" | "inference" | "unknown";
rationale: string;
```

只有用户显式提供了评分尺度和权重时，才允许数值评分。  
UI 必须标注“模型判断，不是测量”。

### D7. Analysis 使用独立结构化契约

不解析 Markdown 表格。

新增 `DecisionAnalysis` schema，模型只输出 Alias：

```text
O1..On = Options
K1..Kn = Criteria
S1..Sn = Scenarios
E1..En = Evidence
```

服务端负责 Alias → 真实 ID / Revision 的映射和校验。

### D8. Draft 与 Run 分离

- 模型返回 `DecisionAnalysisDraft`，不持久化；
- 用户可以编辑、补充、删除不认可的单元格；
- 用户确认后保存为 `DecisionAnalysisRun`；
- Run 不可变；
- 重新分析生成新的 Run，不覆盖旧 Run。

### D9. Stale 是派生判断

Run 本身不保存 `stale` 状态。

Stale 由比较函数得出：

```ts
isStale(run, frame, currentObjects) =
  run.frameRevision !== frame.revision ||
  run.inputSnapshot.members.some(
    (m) => currentObjects[m.objectId]?.revision !== m.revision,
  );
```

Frame Revision 和 Source Object Revision 必须分开：

- Frame Revision：用户修改了选项、标准、情景或角色归属；
- Source Object Revision：被引用卡片自身内容变化。

### D10. 保存必须校验 inputHash

只校验 `expectedFrameRevision` 不够，因为模型生成期间 Evidence 内容可能变化。

`inputHash` 计算：

```text
hash(
  frameRevision,
  frame member IDs + revisions,
  contextBuilderVersion,
  promptVersion,
  sourceMessageIds
)
```

分析端点返回 Draft 时带上 `inputHash`。  
保存 Run 时服务端重新计算；不一致则拒绝，要求重新分析或明确保存为历史版本。

### D11. 同时保存 generatedAnalysis 和 acceptedAnalysis

每个 Run 保存：

- `generatedAnalysis`：模型原始结构化输出；
- `acceptedAnalysis`：用户确认/编辑后的版本。

不能只保存最终版本，否则无法区分模型判断和用户修改。

### D12. User Decision 继续使用 DiscussionOutcome

- `DiscussionOutcome(kind="decision")` 仍然是用户确认的阶段性决定；
- `Decision.currentDecision` 只保存当前指针；
- 旧 Outcome 保留，不因为新决定出现而删除；
- 每个 Outcome 都能追溯到产生它的 Analysis Run。

新增 Outcome provenance variant：

```ts
interface DecisionAnalysisCapturedFrom {
  kind: "decision_analysis";
  decisionId: string;
  analysisRunId: string;
  ruleId?: string;
}
```

`outcomeCapturedFromSchema` 从单一 `summary_claim` 扩展为 discriminated union；旧数据保持兼容。

Decision Outcome 的 capture key 使用：

```text
decisionId + analysisRunId + (ruleId ?? "") + normalized text + sorted sourceMessageIds
```

这样同一规则重复确认不会产生重复 Outcome。

V1 要求每个 Decision Outcome 至少有一个 `sourceMessageId`，且该消息属于 primary Discussion。  
因此 primary Discussion 必须先有一条用户消息；如果还没有，Decision 视图要求用户先发送框定问题，而不是由系统伪造消息。

Outcome provenance 规则：

- `origin` 保留分析来源（通常为 AI）；
- `keptBy` 为用户；
- 如果用户在提交前改写文本，仍保留 AI 生成的分析作为 `acceptedAnalysis` 来源；
- 提交后再次编辑沿用现有 `originalText` / `editedBy` / `editedAt` 机制；
- `sourceMessageIds` 仍受现有 max 4 限制：优先取选中 Rule 的来源消息，不足时回退到 primary Discussion 最近一条用户消息。


### D13. Context Builder 按 Frame 显式引用加载

当 Discussion 关联 Decision 时：

- Context Builder 不再依赖图遍历去猜标准/情景/证据；
- 直接加载 Frame 中的所有引用对象；
- 为每个对象标注 `decisionRole`：
  - `question`
  - `option`
  - `criterion`
  - `scenario`
  - `evidence`
- `AIContext` 增加：
  - `tags: string[]`
  - `decisionRole?: ...`
- Context manifest 显示：
  - 各角色数量；
  - 被截断/省略的对象；
  - 缺失的关键角色。

实现上，`BuildContextInput` 增加可选 `decisionId`；`DiscussionPanel` 传入 `activeDiscussion.decisionId`；Context Builder 通过 API 加载 Decision/Frame，并按角色组装对象。

### D14. 不进入全局 Undo

- 创建/修改 Frame：不进入全局 History；
- 保存 Analysis Run：不进入全局 History，不可 undo；
- 创建 Decision Outcome：沿用现有 Outcome 命令行为；
- Decision 使用 `archivedAt` / `archivedBy` 归档；Frame 随 Decision 归档，Analysis Run 随 Decision 保留，不单独删除；
- 不把 `decisions` 加入 `HISTORY_TABLES`。

原因：Frame 和 Runs 在同一个 JSON 聚合中，全实体快照 Undo 可能把新 Run 一起覆盖，重演 Discussion Summary 被画布 Undo 误删的问题。

### D15. Export/Import 升级到 schema v3

新增 `decisions` 表后：

- Export 输出 `schemaVersion: 3`；
- Import 接受 v1 / v2 / v3；
- v1/v2 没有 decisions 时按空数组处理；
- 导出包含 Frame、Analysis Runs、currentDecision、archived 状态；
- 增加 round-trip 测试和向后兼容测试。

### D16. Compare 只复用 UI，不复用契约

- Compare 保持临时比较能力；
- 复用矩阵渲染、cell 的 `object / inference / unknown` 语义、source chips；
- Decision Analysis 使用独立 AI 端点和独立 schema；
- 不把 Compare 结果直接保存为 Decision。

## 7. 领域模型

### 7.1 Decision

```ts
interface Decision extends EntityBase {
  boardId: BoardId;
  workspaceId: WorkspaceId;
  primaryDiscussionId: DiscussionId;
  title: string;

  frame: DecisionFrame;
  analysisRuns: DecisionAnalysisRun[];
  currentDecision?: DecisionCurrent;

  archivedAt?: Timestamp;
  archivedBy?: Actor;
}
```

`title` 默认取 question 卡片标题，用户可编辑；V1 不把 title 放进 Frame，避免 Frame revision 因文案变化而频繁更新。

### 7.2 DecisionFrame

```ts
type OptionComposition = "alternatives" | "composable" | "mixed";

interface DecisionFrame {
  questionObjectId: ObjectId;
  optionObjectIds: ObjectId[];
  criterionObjectIds: ObjectId[];
  scenarioObjectIds: ObjectId[];
  evidenceObjectIds: ObjectId[];

  composition: OptionComposition;
  compositionNotes?: string;

  revision: Revision;
}
```

V1 限制：

- question：1；
- options：2–4；
- criteria：1–5；
- scenarios：0–5；
- evidence：0–8；
- 总 focus 对象 ≤ 23，低于 `MAX_FOCUS = 24`。

超过限制时在 Frame 编辑器中阻止保存，并提示原因。

Revision 语义：

- `Decision.revision`：整个聚合的 revision；
- `DecisionFrame.revision`：Frame 语义的 revision；
- 修改 Frame 时两者都更新；
- 追加 Analysis Run 只更新 `Decision.revision`，不改变 `DecisionFrame.revision`；
- 保存 Run 同时校验 `expectedRevision` 和 `expectedFrameRevision`。

### 7.3 DecisionAnalysisRun

```ts
interface DecisionAnalysisRun {
  id: string;
  decisionId: string;
  frameRevision: Revision;
  inputHash: string;

  inputSnapshot: DecisionAnalysisInputSnapshot;

  generatedAnalysis: DecisionAnalysis;
  acceptedAnalysis: DecisionAnalysis;

  model: {
    providerId: string;
    modelId: string;
  };

  sourceUserMessageIds: MessageId[];
  createdAt: Timestamp;
  savedAt: Timestamp;
  savedBy: Actor;
}
```

`DecisionAnalysisInputSnapshot`：

```ts
interface DecisionAnalysisInputSnapshot {
  frameRevision: Revision;
  members: Array<{
    objectId: ObjectId;
    role: "question" | "option" | "criterion" | "scenario" | "evidence";
    revision: Revision;
    title: string;
    excerpt: string;
    tags: string[];
  }>;
  sourceUserMessageIds: MessageId[];
  contextBuilderVersion: string;
  promptVersion: string;
}
```

### 7.4 DecisionCurrent

```ts
interface DecisionCurrent {
  discussionId: DiscussionId;
  outcomeId: OutcomeId;
  analysisRunId: string;
  ruleId?: string;
  decidedAt: Timestamp;
  decidedBy: Actor;
}
```

一个 Decision 可以有多个阶段性 Outcome，`currentDecision` 只指向当前有效的一个。

### 7.5 DecisionAnalysis

```ts
interface DecisionAnalysis {
  summary: string;

  evaluations: Array<{
    optionId: string;
    criterionId: string;
    assessment: "favorable" | "mixed" | "unfavorable" | "unknown";
    basis: "direct" | "inference" | "unknown";
    rationale: string;
    sourceRefs: SourceRef[];
  }>;

  scenarioRankings: Array<{
    scenarioId: string;
    applicable: boolean;
    notApplicableReason?: string;
    orderedOptionIds: string[];
    rationale: string;
    uncertainties: string[];
    sourceRefs: SourceRef[];
  }>;

  rules: Array<{
    id: string;
    when: {
      scenarioIds: string[];
      conditionText: string;
    };
    then: {
      optionIds: string[];
      mode: "single" | "combine";
    };
    uncertainties: string[];
    sourceRefs: SourceRef[];
  }>;

  missingEvidence: Array<{
    optionId?: string;
    criterionId?: string;
    scenarioId?: string;
    reason: string;
  }>;

  assumptions: string[];
}

interface SourceRef {
  objectId?: ObjectId;
  objectRevision?: Revision;
  messageId?: MessageId;
  title?: string;
}
```

模型输出使用 Alias，服务端映射后才写入真实 ID。

## 8. AI 契约与端点

### 8.1 端点

```text
POST /api/v1/ai/decision-analysis
{
  "requestId": "...",
  "decisionId": "...",
  "expectedFrameRevision": "..."
}
```

服务端：

1. 加载 Decision；
2. 校验 workspace / board / frame revision；
3. 加载所有引用对象；
4. 生成 Alias 视图；
5. 调用编排层；
6. Schema 校验；
7. Alias → ID / Revision 映射；
8. 结构完整性 + 来源完整性校验；
9. 计算 `inputHash`；
10. 返回 `DecisionAnalysisDraft`、`inputHash`、`warnings`。

客户端不提交对象内容、对象 ID 或 Revision 作为权威输入。

实现上，`createAiRoutes` 需要注入 Decision loader（例如 `queries.getDecision` + 对象批量查询），而不是只接收 request body。加载、校验和 Alias 映射应放在可测试的 application service 中，HTTP route 只负责编排。

V1 可以先用普通 JSON 响应 + AbortController 取消；如果实际延迟明显，再加 SSE 阶段事件，不引入 Job Queue。

### 8.2 保存

```text
POST /api/v1/data/commands
{
  "command": {
    "type": "save_decision_analysis_run",
    "decisionId": "...",
    "expectedRevision": "...",
    "expectedFrameRevision": "...",
    "inputHash": "...",
    "generatedAnalysis": { ... },
    "acceptedAnalysis": { ... },
    "sourceUserMessageIds": ["..."]
  }
}
```

服务端再次校验：

- `expectedFrameRevision === current frame revision`；
- `inputHash` 匹配当前输入；
- 所有 alias / ID / revision 合法；
- 结构完整；
- 来源真实。

不一致返回 `STALE_ANALYSIS_INPUT`。

信任边界说明：V1 沿用现有 Proposal 模式，由客户端回传 Draft；服务端校验结构、Alias、来源和 Revision，但不证明 Draft 一定由本服务模型生成。  
如果未来需要多用户或更强审计，再增加服务端 Draft token / 短期 Draft 存储；V1 不为此引入任务系统。

### 8.3 确认决定

```text
POST /api/v1/data/commands
{
  "command": {
    "type": "commit_decision",
    "decisionId": "...",
    "expectedRevision": "...",
    "analysisRunId": "...",
    "ruleId": "...",
    "text": "...",
    "kind": "decision"
  }
}
```

生成：

- 一个 `DiscussionOutcome(kind="decision")`；
- `capturedFrom: { kind: "decision_analysis", decisionId, analysisRunId, ruleId }`；
- 更新 `Decision.currentDecision`。

校验：

- `analysisRunId` 必须属于该 Decision；
- `ruleId` 必须存在于该 Run 的 `acceptedAnalysis.rules`；
- 如果用户选择自由文本决定，`ruleId` 可省略；
- 整条命令在一个事务中完成，non-undoable。

### 8.4 Prompt 原则

Decision Analysis prompt 必须包含：

- Frame 的 question / options / criteria / scenarios / evidence；
- composition 与 compositionNotes；
- 每个对象的 alias、标题、必要正文摘录、tags；
- 明确的输出 schema；
- 以下规则：
  - 只能引用提供的 alias，不能生成数据库 ID；
  - 必须覆盖每个 Option × Criterion；
  - 每个 Scenario 必须有 ranking 或 `applicable: false` + reason；
  - `unknown` 必须显式输出；
  - 不能发明 Evidence 或来源；
  - `direct` 只能用于卡片直接陈述的内容，推断必须标 `inference`；
  - 没有 scale / weights 时不能输出加权总分；
  - tags 是用户标签，不是权威角色；
  - 保留不确定性和缺失证据；
  - 不要求单一推荐；条件化规则优先。

## 9. 校验

### 9.1 结构完整性

- 每个 Option × Criterion 必须有一个 evaluation；
- 每个 Scenario 必须有 ranking，或 `applicable: false` + reason；
- Rule 只能引用当前 Frame 中的 Option / Scenario；
- Rule IDs 必须唯一；服务端可归一化为 `R1..Rn`；
- Rule 至少要有一个 `scenarioId` 或非空 `conditionText`；
- `then.optionIds` 非空；
- `unknown` 必须显式存在，不允许静默缺项；
- 不允许没有 `scale` / `weights` 的加权总分。

### 9.2 来源完整性

- Alias 必须映射到当前 Frame 成员；
- SourceRef 必须引用真实对象/消息；
- 对象必须属于同一 Workspace/Board；
- 对象 Revision 必须与输入快照一致；
- 消息必须属于 primary Discussion 或关联 Discussion；
- `basis: "direct"` / `"inference"` 的 evaluation 至少有一个 sourceRef；
- `basis: "unknown"` 可以没有 sourceRef；
- Rule 至少有一个 sourceRef，或在 `assumptions` 中明确说明其依据；
- Scenario ranking 的 sourceRef 可选，但必须保留 rationale。

### 9.3 认知质量

结构完整 ≠ 分析正确。

- `basis: "direct"` 仍需要用户检查；
- `basis: "inference"` 必须显示为推断；
- 设计上保留 `missingEvidence` 和 `assumptions`；
- 后续可增加 Review / Audit，但 V1 不把模型判断包装成事实。

## 10. Context 集成

### 10.1 AIContext 扩展

```ts
interface ContextObject {
  // existing fields...
  tags: string[];
  decisionRole?:
    | "question"
    | "option"
    | "criterion"
    | "scenario"
    | "evidence";
}
```

- `tags` 是用户组织标签，不是权威角色；
- `decisionRole` 只来自 Decision Frame；
- Prompt 明确说明：tags 是提示，不是角色定义。

### 10.2 Context manifest

发送前显示：

```text
Decision frame:
  Question:  1 / 1
  Options:   4 / 4
  Criteria:  5 / 5
  Scenarios: 5 / 5
  Evidence:  5 / 8

Included: 20 objects
Omitted: 0
Truncated: 0
```

如果关键角色缺失或被截断，显示警告，并允许用户 pin/加入。

### 10.3 普通 Discussion

普通 Discussion 也可以看到 tags；只有在关联 Decision 时才使用 `decisionRole`。

## 11. UI

### 11.1 入口

- Discussion header：`决策` 按钮；
- 画布选择工具栏：`创建决策框架`（需要已有/新建 Discussion）。

### 11.2 Frame 编辑器

- 从当前选择创建；
- 角色建议；
- 拖拽/勾选确认；
- composition + compositionNotes；
- 限制提示；
- 保存前显示上下文 manifest。

### 11.3 Decision 视图

Tabs / sections：

1. **Frame**：问题、选项、标准、情景、证据；
2. **Analysis**：矩阵、情景排序、规则、不确定性；
3. **Runs**：历史分析、stale 标记；
4. **Decision**：当前决定、历史决定、来源 Run。

### 11.4 Analysis 编辑

- 矩阵单元格可编辑；
- `unknown` 必须显式保留；
- source chips；
- 规则可编辑；
- 保存按钮明确“保存为不可变分析记录”。

### 11.5 Commit

- 从选中的 Rule / Combination 预填；
- 用户编辑文本；
- 创建 decision Outcome；
- 更新 currentDecision。

### 11.6 Re-entry

当 Discussion 关联 Decision 时显示：

- 当前决定；
- 最新 Analysis Run；
- 是否 stale；
- 哪些对象变化；
- 哪些规则/评估受影响；
- 未解决的不确定性。

### 11.7 Compare

- 保留现有 Compare；
- 抽取矩阵组件供 Decision 视图复用；
- Compare 不直接保存为 Decision。

## 12. 命令与 API

| 类型 | 名称 | Undo | 说明 |
| --- | --- | --- | --- |
| Command | `create_decision` | 否 | 创建 Decision + Frame，关联 primary Discussion |
| Command | `update_decision_frame` | 否 | 修改 Frame，revision check |
| Command | `save_decision_analysis_run` | 否 | 追加不可变 Run，inputHash check |
| Command | `commit_decision` | 否 | 创建 Outcome + 更新 currentDecision |
| Command | `archive_decision` | 否 | 软删除 |
| Query | `GET /boards/:boardId/decisions` | — | 看板决策列表 |
| Query | `GET /decisions/:decisionId` | — | Decision 详情 |
| AI | `POST /api/v1/ai/decision-analysis` | — | 生成 Draft |
| Query | `GET /decisions/:decisionId/runs` | — | Analysis Run 列表 |

不提供全局 Undo/Redo。

## 13. 实施切片

### Slice 0 — Context 元数据与 manifest

范围：

- `AIContext` 增加 `tags`；
- Context Builder 传递 tags；
- 发送前显示 Context manifest；
- 复用 `pinnedObjectIds`，提供更直观的加入方式；
- 不做 Frame，不做 Decision 实体。

验收：

- 用户能在发送前看到本轮包含的对象、角色提示、截断情况；
- 普通 Discussion 也能受益；
- 不改变现有 Context Builder 的遍历策略。

### Slice 1 — Decision Frame

范围：

- 新增 `Decision` 领域类型、schema、表、commands；
- 从当前 Discussion/选择创建 Frame；
- 角色建议 + 用户确认；
- composition + compositionNotes；
- primary Discussion 关联；
- Context Builder 按 Frame 加载；
- `decisionRole` 进入 AIContext。

验收：

- 从 20 张卡创建 Frame ≤ 2 分钟；
- 不需要逐张填写角色；
- Context manifest 显示 20/20；
- 修改 Frame 不进入全局 Undo。

### Slice 2 — Decision Analysis Draft

范围：

- 新增 `DecisionAnalysis` schema；
- 新增 AI 端点；
- 服务端加载 Frame、Alias 映射、结构/来源校验；
- 返回 Draft + inputHash + warnings；
- UI 渲染矩阵、情景排序、规则；
- 支持取消/重试。

验收：

- 缺少 Cell 不能通过 Draft 校验；
- 非法 Alias 被拒绝；
- Rule 引用非法 Option/Scenario 被拒绝；
- Unknown 必须显式存在；
- Source Revision 必须匹配；
- 没有权重时不能生成综合得分；
- 不解析 Markdown。

### Slice 3 — Analysis Run + Outcome

范围：

- `save_decision_analysis_run`；
- 不可变 Run；
- `generatedAnalysis` + `acceptedAnalysis`；
- inputHash / frameRevision 校验；
- `commit_decision`；
- `currentDecision`；
- Outcome `capturedFrom` variant。

验收：

- 同一 Frame 连续分析三次，三次 Run 都保留；
- 修改 Frame 后旧 Run 变 stale，内容不变；
- Outcome 可追溯到 Run / Rule；
- 旧 Outcome 不被覆盖。

### Slice 4 — Re-entry / Stale / Review

范围：

- 对象级 stale 检测；
- Re-entry 显示当前决定、最新 Run、变化对象；
- Review 显示覆盖缺口、来源缺口、未知项；
- 不要求精确依赖传播。

验收：

- 修改 E2 后能指出受影响 Run 和至少一个相关评估/规则；
- 用户能一键重新分析；
- 旧 Run 仍可查看。

### Slice 5 — Decision Lens

范围：

- 专用决策视图；
- Frame / Matrix / Scenario / Rules / Evidence gaps；
- 复用 Compare 矩阵组件；
- 不新增画布本体。

验收：

- 复杂决策可以在一个视图中完成 Frame → Analysis → Decision；
- 画布仍是知识图，Lens 只是视图。

### 暂缓

- Discussion 分支树；
- 多 Decision 之间的依赖；
- 通用模板库；
- 自动规则执行；
- 跨 Board 决策。

## 14. 测试计划

### Core

- Decision / Frame / Run schema 测试；
- Frame revision / run immutability 测试；
- inputHash 计算与冲突测试；
- Alias 映射与非法引用测试；
- 结构完整性测试；
- Outcome `capturedFrom` 兼容性测试；
- captureKey 去重测试。

### CommandBus

- create/update frame；
- save run；
- commit decision；
- stale revision conflict；
- inputHash conflict；
- non-undoable history 行为；
- 不产生全局 History entry。

### Context Builder

- tags 进入 AIContext；
- decisionRole 进入 AIContext；
- Frame 显式引用加载；
- 截断/省略报告；
- 普通 Discussion 行为不变。

### Server

- AI 端点只接受 decisionId + expectedFrameRevision；
- 服务端加载权威对象；
- Schema / Alias / source 校验；
- Export v3 / Import v1/v2/v3；
- 事务回滚。

### Web

- Frame 创建与角色建议；
- Context manifest；
- Analysis 矩阵/规则渲染；
- Save/Commit；
- Re-entry stale 展示；
- Compare 组件复用。

### Browser

- 用真实案例重新走一遍：
  - 4 options / 5 criteria / 5 scenarios / 5 evidence；
  - 创建 Frame；
  - 生成 Analysis；
  - 保存 Run；
  - 提交 Decision Outcome；
  - 修改 Evidence 后检查 stale；
  - Re-entry 显示当前决定。

## 15. 产品指标

- Frame 创建时间；
- 角色建议被接受/修改的比例；
- 用户仍需在 prompt 中重复标准/情景的比例；
- Analysis 覆盖率：
  - Option × Criterion cell 覆盖率；
  - Scenario ranking 覆盖率；
  - Rule source 覆盖率；
- 手工编辑单元格数量；
- 从 Analysis 到保存 Run 的转化率；
- 从 Run 到 Decision Outcome 的转化率；
- Evidence 变化后重新分析的比例；
- 用户回访并更新 Decision 的比例；
- 从 Frame 创建到 Decision 提交的总时间。

## 16. 风险与缓解

| 风险 | 缓解 |
| --- | --- |
| Frame 创建太重 | 角色建议、模板、从选择一键创建、限制数量 |
| AI 输出不完整 | 严格 schema + 覆盖校验 + 显式 unknown |
| AI 伪造来源 | Alias 模式；服务端加载权威对象；source revision 校验 |
| 伪精确评分 | 默认序数评估；无权重不生成总分 |
| JSON 聚合膨胀 | 先单表 + JSON；Run 独立 ID；未来再拆表 |
| 并发写入 | Frame Revision + inputHash + 保存时重新校验 |
| Undo 污染 | 不加入 `HISTORY_TABLES`；归档代替删除 |
| Context 超预算 | V1 Frame 限制 4/5/5/8 + 1 question |
| Export 兼容 | schema v3 + v1/v2 import + round-trip 测试 |
| 用户不需要决策 | 先做 Slice 0/1 验证 Frame 创建和回访；指标不达标则停止扩张 |

## 17. 代码触点

### Core

- `packages/core/src/domain/decision/types.ts`（新增）
- `packages/core/src/contracts/schemas/decision.ts`（新增）
- `packages/core/src/application/commands/types.ts`
- `packages/core/src/application/commands/handlers/decision.ts`（新增）
- `packages/core/src/application/commands/handlers/index.ts`
- `packages/core/src/application/ports/transaction.ts`
- `packages/core/src/contracts/schemas/discussion-outcome.ts`
- `packages/core/src/domain/discussion/outcome.ts`
- `packages/core/src/domain/discussion/types.ts`
- `packages/core/src/contracts/schemas/ai.ts`

### Server

- `apps/server/src/infrastructure/db/schema.ts`
- `apps/server/src/infrastructure/db/client.ts`
- `apps/server/src/infrastructure/db/transaction-runner.ts`
- `apps/server/src/infrastructure/queries.ts`
- `apps/server/src/http/data-routes.ts`
- `apps/server/src/http/ai-route.ts`
- `apps/server/src/ai/prompts.ts`
- `apps/server/src/ai/orchestration.ts`
- `apps/server/src/index.ts`

### Web

- `apps/web/src/features/decision/*`（新增）
- `apps/web/src/features/discussion/DiscussionPanel.tsx`
- `apps/web/src/features/discussion/OutcomesSection.tsx`
- `apps/web/src/features/discussion/context-builder.ts`
- `apps/web/src/features/discussion/DiscussionContextDialog.tsx`
- `apps/web/src/features/discussion/re-entry.ts`
- `apps/web/src/features/comparison/CompareDialog.tsx`
- `apps/web/src/infrastructure/http/api.ts`
- `apps/web/src/i18n/messages/*`

## 18. 开放问题

这些问题不阻塞 Slice 0/1，但在 Slice 2 前需要定：

1. 序数评估的最终文案是否使用 `favorable / mixed / unfavorable / unknown`，还是映射为领域词（支持/部分支持/中性/反对）。
2. `mixed` composition 是否强制要求 `compositionNotes`；建议强制。
3. Analysis Run 的 `generatedAnalysis` 和 `acceptedAnalysis` 是否第一版就双份保存；建议是。
4. 是否允许 V2 在没有 Discussion 的 board-level 场景创建 Decision；V1 不允许。
5. 是否在 V2 增加 AI Review 检查证据充分性；V1 只做结构/来源校验 + 用户 Review。
6. `analysisRuns` JSON 增长到多大时需要拆表；先监控，不提前拆。

## 19. 验收总结

V1 成功的标准不是“AI 能生成一张漂亮的决策表”，而是：

1. 研究员能从已有知识图创建一个决策框架；
2. AI 能看到完整框架，而不是在 prompt 里重新解释；
3. 分析结果结构化、可追溯、可编辑；
4. 保存后的分析不可变，重新分析不覆盖历史；
5. 用户能确认一个阶段性决定，并追溯到对应 Run 和 Rule；
6. Evidence 变化后，系统能指出旧分析已 stale；
7. 整个过程不污染通用知识图本体，也不进入全局 Undo。

如果这七点成立，Decision Lens 和 Discussion Branch 才有继续投入的价值。
