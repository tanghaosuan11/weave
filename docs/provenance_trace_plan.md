# Provenance / Trace 规划

> 状态：Phase 0–4c 完成；对话引用交互已收敛；开放问题卡改为显式 opt-in；Workspace 级反向追溯（P3）按需再开
> 日期：2026-12-15
> 范围：消息 → AI 生成 → Proposal → 知识卡片 / 关系 / 批注 → Summary / Outcome / Decision 的端到端追溯
> 原则：知识图表达知识关系；Trace 解释知识如何产生、被什么支持、被什么修改。两者关联，但不混成一张图。

## 0.1 实施记录

### Phase 1 — 来源写入修复（`90ecffc`）

- `create_object` / `create_object_and_place` 接受经校验的 `sources`；
- 统一 `validateKnowledgeSources` / `validateOperationSources`：校验讨论、消息、workspace、board，去重并限制 8 条；
- Save Message / Save Selection 传入真实 messageId(s)，保存为卡片后写入来源；
- Quick Capture 保留初始 UserMessage ID，`buildProposalFromExtraction` 返回 operation 级 `operationSources`，`complete_assistant_turn` 校验并持久化；
- Proposal 创建时验证 `operationSources`，避免伪造来源；
- 测试：core 121、server 49、web 226 通过；typecheck / web build 通过；
- 浏览器验证：保存一条 AI 消息和一段选中消息后，新卡片均显示 1 个来源，来源区可加载讨论与消息摘要。
- 未做：正常 AI Proposal 的生成血缘（Phase 2）；片段级选中范围来源。

### Phase 2 — 生成血缘（`6a43449`）

- 新增 `ProposalGeneration`（`generatedBy`）：Proposal / Operation / Discussion / 可选 AssistantMessage；
- `apply_proposal` 在创建 Object、Relation、Annotation 时写入，且与 `sources` 内容来源分离；
- 正常 AI 回复、Quick Capture、Synthesis、Promotion 共用该生成指针；
- update / reclassify / annotation 编辑保持字段；不把 AssistantMessage 放入内容来源或证据；
- 测试覆盖 Object、Relation、Annotation 的 `generatedBy`，以及 update 后保留。
- Phase 3 再做用户可见的 Trace Read Model 与 Object Trace。


### Phase 3 — Object Trace Read Model + Inspector（`18dbca9`）

- core 新增只读 `ObjectTrace` / `TraceItem` / `TraceAttribution` / `TraceNotice`；
- server `GET /api/v1/data/objects/:objectId/trace?boardId=...` 按需聚合：
  - `object.sources` → 讨论标题、消息角色、摘要；
  - `object.generatedBy` → Proposal / Operation / AssistantMessage / 讨论；
  - 当前 Board 的显式 `supports` 关系；
  - Annotation 追加/编辑/移除；
  - object revision 修改提示、丢失来源/生成提案提示；
- ObjectEditorPanel 增加“追溯”入口与 Dialog；
- Trace UI 按内容来源、生成过程、支持依据、修改记录分组；不展示内部 ID/JSON；
- 支持回到原消息、定位支持对象；空支持状态明确写“尚未记录明确支持依据”；
- 真实浏览器验证：普通 assistant Proposal 卡片可看到内容来源、Proposal 生成过程、回到 AI 回复并高亮消息；
- 测试：core 121、server 51、web 226；typecheck / build 通过。
- 未做：Context Trace、Relation/Annotation 详情、Outcome/Decision Trace；Phase 4。


### Phase 4a — Message Context Trace（`71a237a`）

- 每条 AI 回复的“本轮依据”从静态统计升级为可展开 Trace；
- 展示范围、纳入对象（role / type / title / revision）、关系、最近消息、已保留成果、摘要记忆、预算与截断；
- 对象和关系可点击定位画布；
- 最近消息可回到并高亮消息；
- 明确提示：“发送前组装的应用层上下文；纳入 ≠ 模型使用 ≠ 支持证据”；
- 真实 AI 回复验证了 26 个对象、23 条关系、消息、成果、预算均可展开；
- 未做：Relation / Annotation 详情 Trace、Outcome / Decision Run 来源锚点（Phase 4b）。


### Phase 4b — 来源消息锚点（`01cb07c`）

- 新增复用 `SourceMessagesButton`：按需加载讨论与消息，展开来源列表；
- 接入 Summary claims、Discussion Outcomes、Annotation sources、Relation sources、Decision Run source anchors；
- Relation Projection 增加 `sources`，选中关系时可打开来源消息；
- Decision Run 标注“讨论来源锚点，不代表完整分析输入”；
- 真实浏览器验证：Decision Lens 中 1 条讨论来源可打开来源消息并回到高亮消息；
- 未做：Relation/Annotation 独立详情 Trace、HistoryEntry 修改记录呈现；留待 Phase 4c。


### Phase 4c — Relation / Annotation Trace（`87f1060`）

- core 新增 `RelationTrace` / `AnnotationTrace` 与共享 `TraceItem`；
- server 新增：
  - `GET /api/v1/data/relations/:relationId/trace`
  - `GET /api/v1/data/objects/:objectId/annotations/:annotationId/trace`
- 复用 content origin / generation / notices 读模型，拆出共享解析函数；
- Relation 选中后可打开“详情”：端点、类型、statement、review status、内容来源、生成过程、修改提示；
- Annotation 详情：当前/原始文本、创建/编辑/移除时间、内容来源、生成过程、修改事件；
- 统一 `useTraceNavigation`，减少 Object/Relation/Annotation 三套跳转逻辑重复；
- 测试：server 集成测试覆盖 relation trace、annotation trace、annotation 编辑后的 modification；
- 浏览器验证：Decision Run 来源消息锚点和回到高亮消息；Relation 详情 UI 已接入，选中边的部分交互依赖画布选择行为。

### HistoryEntry 评估

结论：**Phase 4c 不把 HistoryEntry 作为用户可见的修改记录。**

原因：

- HistoryEntry 是 Undo 日志，`before` / `after` 是领域 payload，不是面向用户的 diff；
- 主要服务 undo/redo 与 redo 分支清理；
- 会修剪/受 Undo 状态影响，不是不可变审计日志；
- 当前 workspace export 不包含 history。

因此当前修改记录只展示：

- Annotation 的 created / edited / removed 与 originalText；
- Object / Relation 的“创建后有过修改”提示。

如果未来要回答“当前正文依据是什么”，需要独立的 revision/audit 设计，而不是直接暴露 HistoryEntry。


### Phase 4c 后续 — 引用交互收敛（`3bf77f3`）

- 清理真实看板上三张验证卡（两处保存验证、一张 Proposal 验证）；
- “保存原文”改为显式“引用/引用选中”，不再一键落卡；
- 新增引用预览 Dialog：确认标题、内容、来源后才创建卡片；
- 默认标题使用“引用：首行”，并清理 Markdown/界面文字；
- 消息头与操作按钮 `select-none`，避免把“你 / 引用 / 来源”选进引用文本；
- 明确 Quote Card 是用户显式创建的引用卡，不是自动对话节点；
- 同时修复同毫秒 undoable 合历史排序不稳定：HistoryEntry `createdAt` 单调递增；
- 浏览器验证：打开引用预览、取消不落卡、确认后生成“引用：…”卡片并写入来源；验证后删除测试卡；
- 全量测试最终通过（core 121、server 51、web 226），typecheck / build 通过。


### 开放问题卡默认收敛（`e2ffb81`）

- 历史三张问题卡确认为 2026-12-14 的 Discussion Synthesis Proposal 产物，不是本轮新增；
- `buildProposalFromDiscussionSynthesis` 增加 `includeOpenQuestionCards`，UI 默认关闭；
- “整理到画布”旁增加“包含问题卡”可选勾选，避免开放问题批量上图；
- 不删除历史问题卡，保留用户既有成果；
- 测试覆盖关闭时无 `question_create_*` 操作、`draft.openQuestions` 仍保留；
- 浏览器验证：选项默认未勾选，提示“默认不把开放问题批量提升为卡片”。


## 0. 当前已核对的缺口（Phase 1 前审计）

> 以下是 Phase 1/2 前的审计记录。写入断点已由 `90ecffc`、`6a43449` 修复；展示断点与语义呈现仍待 Phase 3/4。

详见当前代码（HEAD `64f7c62` 之后的讨论结论）：

- 已打通：
  - Synthesis / Crystallize / Promote Outcome → Object / Relation / Annotation 来源写入；
  - AnswerAudit claim → 卡片定位；
  - Object.sources → 讨论标题 / 消息摘要 / 切换讨论 / 高亮消息。
- 写入断点：
  - 普通 AI 回复 Proposal 只在 Proposal 层保存 `assistantMessageId` 和 `operationStates.resolvedEntityId`，没有转移到实体；
  - Quick Capture 已有初始 UserMessage，但 `buildProposalFromExtraction` 不返回 `operationSources`，来源丢失；
  - Save Message / Save Selection 不传 `messageId(s)`，`create_object_and_place` 也不接受 `sources`；
  - `origin` 表示执行创建的用户，不等于内容原始作者。
- 展示断点：
  - Relation.sources、ObjectAnnotation.sources 无 UI；
  - MessageContextBasis 只显示统计和静态标题，不可点击；
  - Summary / Outcome / Decision Run 的来源消息只显示数量，不能跳转；
  - ProposalReview 只显示来源总数。
- 语义断点：
  - 内容来源、生成过程、证据依据、生成上下文、后续修改分散在不同数据结构；
  - AI 声明的来源、用户明确选择、系统记录、系统纳入被混成同一种“来源”；
  - `DecisionAnalysisRun.sourceUserMessageIds` 是讨论来源锚点，不是模型读取完整讨论的证明。

## 1. 语义契约（P0 前置）

Trace 项目不能只做“来源列表”，必须先固定语义。建议使用五类和五类归因，均为只读展示语义，不要求马上落库。

### 1.1 Trace 类别

| 类别 | 含义 | 主要现有数据 |
| --- | --- | --- |
| `content_origin` 内容来源 | 内容最初从哪些消息/选中文本提炼或保存 | Object/Relation/Annotation.sources |
| `generation` 生成过程 | 哪条 AssistantMessage、Proposal、Operation 创建或追加了实体 | Proposal.assistantMessageId、operationStates、operationSources |
| `support` 证据依据 | 明确记录的支持关系、Evidence 引用或 citation | supports 关系、AnswerAudit.provenance、Decision sourceRefs |
| `context` 生成上下文 | 本轮系统组装/提交给模型的应用层上下文 | DiscussionContextSnapshot、DecisionAnalysisRun.inputSnapshot |
| `modification` 修改过程 | 创建之后发生的编辑、批注追加/编辑/移除、Proposal 更新 | ObjectAnnotation.originalText / editedAt / removedAt、HistoryEntry（注意其 Undo 定位） |

### 1.2 归因方式（Attribution）

| 归因 | 含义 | 产品文案示例 |
| --- | --- | --- |
| `user_selected` | 用户明确选择/保存 | “你保存自这条消息” |
| `system_generated` | 系统确定的生成关联 | “由 Proposal 操作生成” |
| `ai_declared` | 模型自己声明的来源 | “AI 标注的来源（未验证）” |
| `system_included` | 系统记录纳入某轮上下文 | “本轮上下文包含此卡片” |
| `system_recorded` | 系统记录的关系/修改/审计结果 | “图谱中记录为支持关系” |

### 1.3 绝对不能混淆的事实

- `sourceMessageIndexes` 是 AI 声明，不是系统验证过的事实依据。
- 出现在 ContextSnapshot 中只说明被系统纳入，不说明模型使用了它，更不说明它支持结论。
- Proposal 创建对象只说明生成过程，不说明引用消息是证据。
- 普通图关系默认显示为“相关知识”，只有明确表达支持的关系/引用才进入 `support`。
- 不要把 Provenance 变成知识图的 relation 边；不要把消息变成画布节点。

## 2. 数据模型策略：复用为主，最小增量

### 2.1 不新增统一 Provenance 存储

保持各领域数据独立，Trace 由 Query 层按需聚合。不要：

- 把 Proposal / ContextSnapshot 复制进 Object；
- 新增统一的 `provenance_*` 表；
- 把消息做成 KnowledgeObject；
- 为追溯增加新的知识关系类型。

### 2.2 复用的既有字段

- `Object.sources` / `Relation.sources` / `ObjectAnnotation.sources`：内容来源；
- `AIProposalRecord.operationSources`：Operation 粒度的内容来源；
- `AIProposalRecord.assistantMessageId` / `operationStates[].resolvedEntityId`：生成过程；
- `Message.contextSnapshot` / `AnswerAudit`：讨论上下文与审计；
- `DiscussionOutcome.sourceMessageIds` / `capturedFrom`；
- `DecisionAnalysisRun.inputSnapshot` / `sourceUserMessageIds` / acceptedAnalysis.sourceRefs；
- `ObjectAnnotation.originalText` / `editedAt` / `removedAt`：批注修改；
- `HistoryEntry.changes`：只作为修改线索，明确其为 Undo 日志，不等同于完整审计历史；
- Export/Import schema v3：新增可选字段保持向后兼容，不急着升级 schema。

### 2.3 需要补的最小写入能力

1. **创建命令支持经校验的 sources（P0a）**
   - 推荐扩展 `create_object` / `create_object_and_place` 的 input：`sources?: KnowledgeSource[]`；
   - 或在 core 提供专用“从消息保存对象”命令。优先选择扩展 input，避免两套对象创建路径；
   - handler 校验：消息存在、属于同 workspace、讨论属于当前 board；去重、限制数量（建议 max 8）；
   - `origin` 保持现有语义（谁执行创建/保存），不直接改写；Trace 中由源消息 role 推导内容作者。

2. **Quick Capture 按 Operation 写来源（P0a）**
   - `append_user_message` 返回的 `userMessageId` 在 QuickCaptureDialog 中保留；
   - `buildProposalFromExtraction` 返回 `{ draft, operationSources }`，不要只给 Proposal 级来源；
   - 当前单消息输入：每个 op 映射到该 UserMessage；
   - 以后多消息输入：必须保留 `opId → messageIds[]`；
   - `complete_assistant_turn.proposal` 传入 `operationSources`，Apply 后实体获得 sources。

3. **Save Message / Save Selection（P0a）**
   - `MessageBubble` 回调传 `{ content, messageId }` 或 `messageId`；
   - 选中文字保存时传 `selectedMessageIds`；
   - `saveTextAsCard(content, sourceMessageIds)` 构造 `KnowledgeSource[]` 并传给创建命令；
   - 区分 `message role`：保存 AI 原文时，卡片 origin 仍是 user（captured by），但 Trace 显示“你保存了 AI 的回复”；
   - 第一版只做消息级来源；片段级来源（选中范围/原始文本快照）暂缓并明确标注能力边界。

4. **普通 AI Proposal 的生成血缘（P0b）**
   - 不能把 AssistantMessage 冒充 `sources`/Evidence；
   - 方案 A（推荐）：在 Object / Relation / Annotation 上增加可选轻量 `generatedBy`：
     ```ts
     interface EntityGeneration {
       proposalId: ProposalId;
       operationId: string;
       assistantMessageId?: MessageId;
       discussionId: DiscussionId;
     }
     ```
     Proposal apply 时写入；更新/重分类保留；export/import 自动携带；
   - 方案 B：不改实体，由 Query 层扫描 Proposal 的 `operationStates.resolvedEntityId` 反查；
     - 优点：零 schema 变更；
     - 缺点：当前 BoardSnapshot 不含 Proposal，跨讨论/全局查询成本高，后续需要索引；
   - 若选择 A，注意保持字段可选并兼容 legacy 数据，且不要与 `sources` 合并。
   - Quick Capture / Synthesis / Promote 仍可同时拥有 `sources`（内容来源）和 `generatedBy`（生成过程）。

## 3. Trace Read Model

### 3.1 位置

- 语义类型放在 `packages/core`（只读 contract，不持久化）；
- 聚合查询放在 server Query 层，按需读取对象、关系、批注、Proposal、消息、讨论、Outcome、Decision、History；
- Web 通过按需接口读取单个实体的 Trace，不把全部数据推到客户端；
- 初期不做 Workspace 级反向索引，只按实体读取。

### 3.2 概念结构（示意，不作为最终 TS Schema）

```ts
interface TraceView {
  subject: {
    kind: "object" | "relation" | "annotation" | "outcome" | "decision_run";
    id: string;
    title: string;
    revision?: string;
  };
  groups: {
    contentOrigins: TraceItem[];
    generation: TraceItem[];
    support: TraceItem[];
    context: TraceItem[];
    modifications: TraceItem[];
  };
  notices: TraceNotice[];
}

interface TraceItem {
  kind: TraceItemKind;
  attribution: TraceAttribution;
  source: {
    type: "message" | "object" | "proposal" | "outcome" | "decision_run" | "revision";
    id: string;
    discussionId?: string;
    role?: "user" | "assistant";
    title?: string;
    excerpt?: string;
    timestamp?: number;
    revision?: string;
  };
}
```

UI 默认不展示内部 ID/JSON；技术 ID 仅在“详细信息”或调试模式出现。

### 3.3 Object Trace 第一版映射

- contentOrigins：`object.sources` → 解析消息 role、摘要、讨论标题；内容来源区分用户明确保存 / Proposal Operation 来源。
- generation：`object.generatedBy` 或 Proposal 反查 → AssistantMessage / Proposal / Operation / 讨论；解释“由哪次 AI 操作创建”。
- support：
  - 仅展示明确 `supports` 关系和明确 Evidence / citation 引用；
  - 其他关系显示为“相关知识”，不进入 support；
  - 无记录时显示“尚未记录明确支持依据”，不能留空或暗示已验证。
- context：P2 再接入“该对象曾在哪些轮次被纳入上下文”；必须显示 attribution = system_included，并提示纳入 ≠ 使用。
- modifications：批注的 originalText/编辑/移除记录；如果正文被修改过，显示“初始来源不等于当前版本全部依据”的 notice；不要假装还原完整正文历史。

### 3.4 其他实体的接入顺序

1. Object（先做完整）；
2. Annotation / Relation（复用同一读模型，展示其 sources 和生成来源）；
3. Message Context Trace（AI 回复的本轮上下文）；
4. Outcome / Summary / Decision Run（来源消息 + 锚点 + 输入 Frame + 引用 Evidence，明确语义）；
5. Proposal（按 op 的来源消息）。

## 4. Context Trace 的特殊约束

必须区分：

- Candidate Context：系统认为可能相关；
- Assembled Context：应用层组装结果；
- Submitted Context：最终提交给模型的应用层请求内容。

当前实现中：

- `DiscussionContextSnapshot` 在发送前由 `contextBuilder.build()` 生成并存到 UserMessage；同一轮 `context` 又传给模型请求，因此它接近 assembled/application-layer submitted，但 UI 文案最多写“本轮提交给模型的应用层上下文”；
- 需要验证 snapshot 与实际提交的 `AIContext` 字段对应关系；若不能保证一一对应，后续补 submitted manifest 或校验测试；
- `DecisionAnalysisRun.inputSnapshot` 只是 Frame 输入；`sourceUserMessageIds` 是讨论来源锚点，不是完整 transcript 输入；
- 三者语义必须在 UI 上分开：
  - 被纳入上下文 ≠ 被模型使用；
  - 被模型使用 ≠ 构成结论证据。

## 5. 实施阶段与验收

### Phase 0：语义契约（先于 UI）

- 固化五类 Trace + 五类 attribution 的定义和产品文案；
- 明确 origin / content source / generated by / captured by 的区别；
- 明确“不把普通关系当证据、不把 AI 声明当验证、不把纳入当使用”；
- 产出可测试的文案映射与 fixture 约定。
- 验收：任何 Trace UI 文案都能回答“这条信息是谁确定的、能说明什么、不能说明什么”。

### Phase 1：P0a 写入修复

- Quick Capture：保留 userMessageId；builder 返回 operationSources；Apply 后实体有 sources；
- Save Message / Save Selection：传 messageId(s)；创建命令支持并校验 sources；
- 保持 Crystallize / Promote / Synthesis 现有路径；
- 补命令/Builder 测试：
  - 有效 sources 写入并可在 snapshot/export 中读回；
  - 非法/跨 workspace/message 不存在被拒绝；
  - Quick Capture 每个 Operation 的来源映射正确；
- 验收：保存消息、保存选中文字、Quick Capture 产生的卡片均能通过 Object 来源区回到原消息。

### Phase 2：P0b 普通 Proposal 生成血缘

- 决定 `generatedBy` 持久化字段（推荐）或 Query 反查方案；
- Apply 创建 Object / Relation / Annotation 时写入生成关联；
- 不写入 `sources`（避免把 AI 回复冒充证据）；
- 测试 undo/update/reclassify 保留或正确清理；
- 验收：从普通 AI 回复生成的卡片能定位到 Proposal、Operation、AssistantMessage；Trace 中显示为 `generation` 而非 `content_origin`。

### Phase 3：P1 Trace Read Model + Object Trace

- core 增加只读 Trace contract；
- server Query/Route 增加按 Object 获取 Trace 的接口；
- ObjectEditorPanel 增加人类可读的追溯入口；
- 展示内容来源、生成过程、明确支持依据、修改提示、notice；
- 不展示原始 JSON/ID；支持跳转到消息/卡片；
- 验收：用户不需要知道内部 ID，能从卡片回答“它从哪来、谁创建/保存、后来改过吗、有没有明确支持依据”，并能跳回原始消息。

### Phase 4：P2 Context Trace 与其余实体

- 将 MessageContextBasis 升级为可展开的交互 Trace：
  - 对象列表、revision、纳入原因；
  - 关系、最近消息、Summary、Outcomes；
  - 截断项；
  - 点击对象定位；
- 展示 Decision Run 的 Frame 输入、来源讨论锚点、引用 Evidence，措辞准确；
- Annotation / Relation / Summary / Outcome / Proposal 来源入口；
- 评估 HistoryEntry 是否可作为修改线索，明确其 Undo 日志属性，不伪装完整审计；
- 验收：AI 回复能展示“本轮应用层上下文”；卡片和决定能显示来源消息/锚点但不会过度声明。

### Phase 5：P3 Workspace 反向追溯

- 仅在出现真实需求时增加：
  - `GET /messages/:id/objects`；
  - `GET /objects?sourceMessageId=...`；
  - 跨 Board / 未放置对象 / 全局引用查询；
- 再评估是否需要反向索引或冗余引用字段；
- 不在 P0/P1 提前做。

## 6. 非目标与风险

- 不做统一 Provenance 数据库；
- 不把消息、Proposal、ContextSnapshot 变成画布节点或知识图 Relation；
- 不把 AI 声明、Proposal 生成、上下文纳入包装成已验证证据；
- 不宣称 `sourceUserMessageIds` 是完整 Discussion 模型输入；
- 不把 Trace 做成内部调试器，不默认展示长 ID/JSON；
- 不在第一阶段覆盖所有实体，先做完整 Object Trace；
- 不重定义现有 `origin` 的语义；先用读模型区分 capturedBy / contentSource / generatedBy；
- 片段级保存来源暂缓，先明确消息级来源的边界。

## 7. 待确认决策

1. 普通 Proposal 生成血缘：采用实体可选 `generatedBy` 字段，还是只靠 Proposal Query 反查？（推荐前者，避免 Web/Query 反复扫描 Proposal，且 export/import 自动保留。）
2. Quick Capture `operationSources` 由 `buildProposalFromExtraction` 返回还是每次调用方组装？（推荐 Builder 返回，保持领域映射统一。）
3. Save Selection 第一版是否只做消息级来源？（推荐是；记录后续是否要做片段级。）
4. Trace Read Model 先走 server endpoint 还是 Web 侧聚合？（推荐 Object Trace 走 server endpoint；当前 BoardSnapshot 不含 Proposal/历史。）
5. `support` 第一版包含哪些明确来源：
   - supports 关系；
   - Decision Evaluation sourceRefs；
   - AnswerAudit citation；
   - 其他 Evidence 关系如何归类，需要产品确认。
