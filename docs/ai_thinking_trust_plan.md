# Weave AI Thinking Trust Plan

> Status: Phases 0–3 complete; Phase 4 extraction + additive update flow complete
> Goal: make AI reasoning over the board trustworthy before adding new thinking capabilities.

## Product principles

1. **Data first.** AI must see the same object state, provenance, and relation review state that the user sees.
2. **Write approval is not cognitive endorsement.** Applying a proposal admits structure into the graph; it does not claim the user believes every generated statement.
3. **Origin, approval, and epistemic state are separate.**
   - `origin` — who originally created the content.
   - `ProposalOperationState` — whether an AI suggestion was admitted.
   - `details` / `Relation.reviewStatus` — the current epistemic state.
4. **Review before generation.** Improving ProposalReview is more valuable than adding more generation modes.
5. **Inquiry, not board, is the default thinking scope.** A Board is a spatial container; a Question/Claim and its neighborhood is a cognitive unit.
6. **No research-agent claims without tools.** V1 reasons over the user's board. It must not imply it can verify external facts.

## Phases

### Phase 0 — Trustworthy data

- Fix `buildObject()` dropping normalized typed details.
- Repair legacy `kind: "none"` payloads for typed objects with default statuses only; never invent lost non-default states.
- Add `origin` to `AIContext` and `DiscussionContextSnapshot` for objects and relations.
- Keep `KnowledgeObject.reviewStatus` out of the domain for now.
- Add tests across `create_object`, `create_object_and_place`, and `apply_proposal`.

Acceptance:

- A Question created by any path has `details.kind = "question"` with a valid status.
- AI context distinguishes user / AI / import origins.
- Legacy typed objects no longer reach AI as `kind: "none"`.

### Phase 1 — ProposalReview as a thinking diff

Replace raw operation rows (`create_object`, `op_3 depends on op_1`) with a review organized around meaning:

- New thinking objects, grouped by type, with title/body preview.
- Updates to existing thinking, with current title and changed fields.
- New relations, with source and target titles plus relation semantics.
- Layout-only operations, grouped separately.
- `openQuestions` rendered as unresolved questions.
- Technical op ids and dependency ids hidden from the primary view.
- Partial apply/reject retained.

Acceptance:

- A user can understand what the AI wants to add or change without opening the discussion transcript.
- Relation review shows both endpoint titles.
- Selecting a dependent operation still includes required dependencies.

### Phase 2 — Inquiry context + ThinkingReview

- `ThinkingScope = selection | inquiry`.
- Inquiry traversal follows `supports`, `contradicts`, `depends_on`, `part_of`; `related_to` is low priority.
- Model output is limited to findings; the program supplies scope, object/relation revisions, and alias-to-id mapping.
- Findings use typed targets (object or relation), maximum 3, and may be empty.
- Persist dismissals and show stale-review state when target revisions change.
- Start in the discussion side panel; add a canvas lens only after the review proves useful.

### Phase 3 — Structure evolution

- User-driven `reclassify_object`.
- Proposal `update_relation` with base relation revisions and stale checks.
- Relation review controls (endorse/challenge).
- Quick capture / unstructured thought intake.
- Revisit prompts when new evidence arrives; never auto-change conclusion status.

## Non-goals for now

- Six user-facing ThinkingIntent modes.
- Object-level reviewStatus.
- merge/split/supersede operations.
- Full-board AI scanning.
- Automatic conclusion evolution.
- Web/source retrieval tools.

## This iteration

Phases 0–3 are implemented. Phase 4 now separates meaning from structure: the model produces small, flat extractions, while code builds proposals, placements, refs, relations, and revisions.

## Implementation status

- **Phase 0 — done**
  - `buildObject()` preserves normalized details for every typed object.
  - Startup repair normalizes legacy `kind: "none"` typed objects to defaults.
  - Undo/redo cannot reintroduce legacy `kind: "none"` object snapshots.
  - `origin` is carried in `AIContext` and `DiscussionContextSnapshot` for objects and relations.
  - The AI system prompt explains that `origin` is provenance, not endorsement.
- **Phase 1 — done**
  - ProposalReview now renders a thinking diff grouped by new objects, updates, relations, layout, and open questions.
  - Relation rows show both endpoint titles and the relation type.
  - Technical operation ids and dependency ids are hidden from the primary view.
- **Phase 2 — first vertical slice done**
  - Selection and Inquiry scopes are built from the board snapshot with bounded traversal.
  - The model receives alias-only context; the server maps findings back to real ids and revisions.
  - Findings use typed object/relation targets, max three, with empty results allowed.
  - The discussion panel exposes a Thinking review section with run, locate, dismiss, and stale state.
  - Dismissed findings are stored locally by kind + target ids + revisions.
  - Evaluation scenarios are documented in `docs/thinking_review_eval_scenarios.md`.
- **Phase 2 polish — done**
  - Review history is persisted locally (last 50 entries) and can be reopened or cleared.
  - A scope-change hint appears when the selection or scope differs from the reviewed scope.
  - Dismissed findings can be restored for the current review.
  - `pnpm --filter @thinking/server eval:review` runs the golden scenarios against the configured model.
- **Phase 3 — relation review loop done**
  - Selecting a relation edge exposes endorse/challenge controls.
  - Challenged relations use a dashed edge style.
  - `update_relation` is now a Proposal operation with `baseRelationRevisions` and stale checks.
  - ProposalReview renders relation updates with current endpoints, type, and review status.
  - AI proposals can only update relations that were present in their context.
- **Phase 3 — reclassify_object done**
  - Users can change an object's type from the card context menu.
  - Reclassification assigns the target type's default details, preserves title/body/tags/origin, and is fully undoable.
  - Flush-before-reclassify uses the latest saved object revision.
- **Phase 3 — quick capture done**
  - A toolbar entry opens a lightweight thought dialog.
  - The raw thought becomes a normal user message, and AI returns a proposal through the existing proposal pipeline.
  - The dialog reuses ProposalReview for partial apply/reject, including relation updates.
  - Cancelling an in-flight capture marks the assistant turn cancelled.
- **Phase 3 — manual revisit done**
  - A Revisit panel suggests conclusions/hypotheses connected to newer evidence, changed premises, or newer challenge relations.
  - Suggestions are deterministic and inspectable; Weave never changes conclusion status automatically.
  - Users can locate all related cards or mark a suggestion reviewed; local fingerprints make it reappear when revisions change.
- **Phase 3 — AI-proposed reclassification done**
  - `reclassify_object` is now a Proposal operation with target type and default details.
  - ProposalReview shows current type → next type and warns that attributes reset.
  - Object updates and reclassifications must target objects in the proposal context.
- **Canvas review lens — done**
  - A review can be projected onto the canvas as opt-in card and edge markers.
  - Markers respect dismissed findings and show finding tooltips.
  - Card markers focus the card; edge markers focus both endpoints.
  - The lens is cleared on board switch and can be hidden without deleting the review.
- **Phase 4 — extraction-first capture flow done**
  - Selected discussion text and whole messages can be saved as cards without an LLM call.
  - `ObjectExtraction` is a flat, small model schema with no ids, refs, positions, revisions, or relations.
  - `buildProposalFromExtraction` converts extraction items into the existing `AIProposalDraft` programmatically.
  - Quick Capture now uses ObjectExtraction + ProposalBuilder instead of asking the model for a full proposal.
  - Relation extraction is a separate, opt-in call with typed endpoints: `{kind:"extracted"|"existing", index}`. The model never sees real object ids.
  - Relations can link newly extracted items to selected/related board cards, not only to other new items.
  - At least one endpoint must be newly extracted; existing-only, self, duplicate, and out-of-range relations are dropped. Relation failure is non-fatal.
  - Existing-object updates are append-only annotations, not body rewrites. `ObjectUpdateExtraction` returns annotation text for selected cards; code builds `append_object_annotation` operations.
  - Annotations are immutable at creation, AI-origin, stored separately from the user-authored body, and linked to the proposal that added them.
  - Applying an annotation is stale-checked against the object revision and fully undoable.
  - Users can edit an addition from the inspector; the original AI text, `editedBy`, and `editedAt` are retained.
  - Removal is a tombstone (`removedAt` / `removedBy`), not a destructive delete. Removed additions disappear from cards, AI context, review context, and extraction input but remain available for audit and undo.
  - Cards show an AI-addition badge; the inspector lists, edits, and removes additions; ProposalReview shows the exact text and target before apply.
  - Deduplicated extraction items keep the original index mapping so relations never point at the wrong object.
  - Structured extraction gets one repair attempt before returning an error.
  - The discussion answer/propose toggle is gone. Discussion always answers; contextual actions save a message/selection as a card or seed Quick Capture for extraction.
- **Phase 5 — Discussion as a thinking activity, Iterations A–D done**
  - A board can now hold multiple independent discussions.
  - The discussion header has a list/switcher, new discussion, and rename actions.
  - Discussions distinguish `titleSource: auto | user`; auto titles never overwrite user titles.
  - New discussions get an auto title from the first user message.
  - `update_discussion` is a CommandBus mutation with revision checks and undo support.
  - Discussion scope supports inquiry / selection / open, with pinned objects and per-turn canvas references.
  - The context dialog shows scope, pinned cards, current turn references, and the actual objects from the last turn.
  - Context snapshots record actual object details/annotations, inclusion reasons, truncation, builder version, and the real board revision.
  - Open discussions retrieve relevant board cards with deterministic local search.
  - Discussion memory stores source-aware summary sections and coverage, and the context builder skips already-summarized messages.
  - Discussion synthesis extracts source-grounded objects, relations, and open questions into a reviewable proposal.
  - Proposal operation sources are code-generated and persisted on applied objects, relations, and annotations.
  - ThinkingReview findings seed editable discussion drafts and turn references without fabricating user messages.
  - Full design is in `docs/discussion_thinking_loop.md`.
- **Phase 5 — Answer-level source audit done**
  - Answers still stream as plain text; source checking is an explicit second pass, not a slower answer path.
  - The audit sees alias-only objects (`O1…`) and returns claims classified as board, external, inference, or unverified.
  - Claim quotes must be normalized substrings of the answer; invented quotes are dropped.
  - Invalid board aliases degrade to unverified instead of attaching the wrong card; persisted sources keep object id, revision, and title.
  - `record_answer_audit` is revision-checked and only applies to completed assistant messages.
  - Unchecked answers are labelled “未逐句核对”; audited claims show source chips and an unverified count.
  - On the real METR answer, the audit produced 8 claims: 4 board-grounded and 4 inference, all mapped to the METR evidence card.
  - Audited claims also render as inline superscript markers. Matches are whitespace-tolerant, invented quotes are ignored, and overlapping claims keep the longer span.
  - Clicking a board or inference marker focuses all cited cards; external/unverified markers are labels, not links. The audit panel numbers claims to match the inline markers.
  - Each claim can be corrected by the user: board/inference sources are chosen from the turn context, other claims can be marked external or unverified.
  - Corrections keep the model's original classification, record the editor/time, and survive a re-audit when the claim text still matches.
  - A correction can be restored to the model's original classification; the review keeps `restoredAt`/`restoredBy` instead of deleting the correction history.
- **Phase 5 — Revisit actions done**
  - Candidates are separated into graph changes and manual reminders, with separate counts and a badge when a graph card also has a stored condition.
  - `still_valid` can store `nextReviewAt`; the card stays out of the list until that date, and history shows it.
  - `condition_changed` opens the condition editor with the revision returned by the review command, avoiding a stale-revision follow-up.
  - `invalidated` opens a confirmation showing current → suggested status. No status changes until the user confirms; the update is a normal undoable command.
  - Actionable outcomes stay visible until resolved; graph/manual triggers still hide once reviewed.
  - Graph triggers compare against the latest review time (or card creation), not the last edit. Editing a verification plan or title no longer hides older evidence, and reviewed candidates resurface only for a newer trigger.
- **Phase 5 — Hypothesis verification plans done**
  - Hypothesis details may carry an optional plan: question, method, measures, support criteria, refute criteria.
  - The attributes dialog edits it in place; the card shows a flask action; revisit cards render it.
  - AI prompts treat the plan as intent, not evidence.
  - Empty plans are dropped and measures are capped at eight.
  - Two research hypotheses now carry real plans: METR slowdown and subjective vs objective time.
- **Next**
  - Per-claim correction history: keep every correction, not only original + latest state.
  - Evidence research metadata and an evidence matrix view.
  - Server-side review history if cross-device/shared persistence is needed.
  - Richer source/evidence retrieval and cross-board inquiry.

