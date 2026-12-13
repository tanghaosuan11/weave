# Discussion Thinking Loop

> Status: Iterations A–D implemented (lifecycle, scoped context, memory, synthesis, Review→discussion).
> Goal: turn Discussion into a first-class thinking activity, not just a chat container.

## Why

Weave already has three strong capabilities:

- **Canvas + knowledge graph**: spatial, inspectable knowledge.
- **Discussion**: persistent multi-turn AI conversation with context snapshots.
- **ThinkingReview + Proposal**: critique and reviewable knowledge changes.

They are not yet one loop. In particular:

- A board effectively has one default discussion.
- The AI context follows the current canvas selection each turn.
- Context snapshots do not fully capture what the model saw.
- Review findings cannot continue into discussion.
- A discussion cannot be deliberately distilled into reviewable knowledge.

## Core concepts

| Concept | Meaning | Lifetime |
| --- | --- | --- |
| Board | Spatial container for knowledge | Long-lived |
| Discussion | One ongoing thinking activity | Long-lived |
| Scope | The discussion's stable focus strategy | Discussion lifetime |
| Pinned objects | User-explicit extra context | Until removed |
| Turn references | Objects explicitly relevant to one turn | One turn |
| Auto retrieved | Objects found by the current turn's retrieval | One turn |
| Context snapshot | Exact knowledge context used for one AI turn | Immutable |
| Summary | Derived memory covering earlier messages | Derived |
| Synthesis | Discussion → reviewable proposal | User-triggered |

A board can contain many discussions. A discussion belongs to one board. The knowledge graph is shared by all discussions on that board.

## Invariants

1. **Canvas selection is not long-term scope.** It defaults to this turn's references; it only becomes pinned through an explicit action.
2. **Scope changes affect future turns only.** Old context snapshots are immutable.
3. **Snapshots record what the model actually saw**, including details, annotations, excerpts, revisions, inclusion reason, and truncation.
4. **Pinned objects are references, not frozen copies.** New turns use current revisions and surface revision drift.
5. **Auto-retrieved context is recomputed each turn.**
6. **Discussion does not mutate the graph.** Knowledge changes still go through ProposalReview.
7. **Summaries and synthesis preserve provenance.** AI inference is never presented as user assertion or external evidence.
8. **The model returns indices, not IDs.** The program maps message/object indices to real IDs and builds proposals.

## Scope model

```ts
type DiscussionScope =
  | { kind: "inquiry"; rootObjectIds: ObjectId[] }
  | { kind: "selection"; objectIds: ObjectId[] }
  | { kind: "open" };
```

- `inquiry`: a question/claim and its semantic neighborhood.
- `selection`: a stable set of user-chosen objects.
- `open`: no fixed objects; retrieve per turn from the board.

Long-term discussion state stays small:

```ts
interface Discussion {
  scope: DiscussionScope;
  pinnedObjectIds: ObjectId[];
}
```

Per-turn state lives in the context snapshot.

## Context snapshot target

```ts
interface DiscussionContextSnapshot {
  schemaVersion: 1;
  scope: DiscussionScope;
  pinnedObjectIds: ObjectId[];
  turnReferenceIds: ObjectId[];
  includedObjects: Array<{
    objectId: ObjectId;
    revision: Revision;
    includedAs: "root" | "pinned" | "turn_reference" | "related" | "search_result";
  }>;
  objects: ContextObjectSnapshot[]; // actual payload, including details + annotations
  relations: ContextRelationSnapshot[];
  recentMessages: Array<{ messageId: MessageId; role: "user" | "assistant"; content: string }>;
  budget: {
    maxObjects: number;
    maxMessages: number;
    contextCharLimit: number;
    truncatedObjectIds: ObjectId[];
    truncatedMessageIds: MessageId[];
  };
  boardRevision: Revision;
  boardUpdatedAt: Timestamp;
  contextBuilderVersion: string;
  createdAt: Timestamp;
}
```

`viaRelationIds` / `hop` are optional later additions; inclusion reason and truncation are the first priority.

## Discussion summary

- Derived, read-only in V1.
- Stores `coveredThroughMessageId` and `updatedAt`.
- Must preserve uncertainty and distinguish user-asserted, AI-suggested, and unresolved content.
- Never authoritative over the knowledge graph.

## Discussion synthesis

User-triggered only. Reuse the extraction-first pattern:

```text
selected messages / whole discussion
  → DiscussionSynthesisExtraction (message indices, not IDs)
  → program maps indices to Message IDs
  → buildProposalFromExtraction
  → ProposalReview
  → apply
```

Requirements:

- Distinguish user statements, AI inference, and external evidence.
- Preserve open questions.
- Do not upgrade hypotheses to facts or AI inference to evidence.
- Do not add model self-confidence in V1.
- Persist source references when applied (object/relation provenance design required).

## Iterations

### Iteration A — Discussion lifecycle (implemented)

- Discussion list, create, switch.
- Auto title from first message, editable rename.
- `titleSource: "auto" | "user"` so auto titles never overwrite user titles.
- `update_discussion` Command with expected revision and undo.
- No Scope yet.

Acceptance: one board can host multiple independent discussions; switching restores its own messages/proposals.

### Iteration B — Scope + context vertical slice (implemented)

- Scope: inquiry / selection / open.
- Pinned objects and per-turn references.
- Context builder follows scope.
- Context panel shows roots, pinned, turn references, and last-turn actual context.
- Snapshot stores actual payload (details + annotations), inclusion reasons, truncation, builder version, and the real board revision.
- Open scope retrieves relevant cards from the board with deterministic local search.
- Revision drift marker for pinned objects changed since the last turn.

Acceptance: the user can see exactly what each turn will reference and why.

### Iteration C — Continuous discussion (implemented)

- Discussion memory with overview, user-asserted positions, AI suggestions, and unresolved questions.
- Summary coverage points at the last summarized message.
- Context builder passes the summary to the model and only includes messages after coverage.
- Snapshot records the summary used for that turn.
- The discussion panel shows coverage, new-message count, update action, and expandable source-aware sections.
- Summarization is user-triggered and uses a dedicated endpoint with one repair attempt.

### Iteration D — Knowledge loop (implemented)

- DiscussionSynthesisExtraction with message-index sources.
- Program maps message indices to real IDs and builds proposals.
- Open questions become source-bearing Question cards.
- `create_discussion_proposal` creates reviewable proposals without a synthetic assistant message.
- `operationSources` are code-generated and stored on the proposal, never model-generated.
- Applying a proposal persists sources on created objects, relations, and annotations.
- ProposalReview shows how many discussion messages the proposal came from.
- ThinkingReview findings can seed an editable discussion draft and select the finding targets as this turn's references. The system never fabricates a user message.

## Non-goals for now

- Agents / autonomous workflows.
- GraphRAG or embeddings.
- Cross-board retrieval.
- Automatic graph mutation from discussion.
- Full audit/replay of model output.

## Acceptance scenario

A board contains three research topics. The user can:

1. Create and switch three discussions.
2. See each discussion's messages and proposals independently.
3. Pin context and see what is auto-retrieved.
4. Change canvas selection without silently changing the discussion scope.
5. Keep old context snapshots immutable.
6. Distill a discussion into a source-aware proposal.
