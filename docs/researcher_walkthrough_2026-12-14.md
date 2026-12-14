# Researcher walkthrough — AI coding productivity

> Date: 2026-12-14  
> Role: researcher using Weave, not a developer checking features.  
> Status: observations only; no product changes in this pass.

## Case

Research question:

> Does an AI coding assistant improve long-term engineering productivity, or only short-term perceived speed?

The existing board `AI 编程助手生产力研究` already contains:

- a root question;
- METR 2025, METR 2026, Copilot RCT, and DORA 2024 evidence;
- hypotheses about familiar mature repositories versus unfamiliar standardized tasks;
- a provisional conclusion and an open measurement question.

I used this real board rather than creating synthetic cards.

## What I did

1. Opened the board and tried to select three evidence cards for Compare.
2. Opened Compare with the two cards that were selected.
3. Asked the discussion to compress METR 2025, Copilot RCT, and DORA into a four-dimension comparison matrix.
4. Waited for the answer, then compacted the discussion into memory.
5. Expanded the summary and kept an AI-suggested research finding.
6. First accidentally kept a user *instruction* as an outcome, then archived it.
7. Reopened the discussion to check Re-entry.
8. Opened Promote on the kept finding, previewed the proposal on the canvas, applied it, then undid the apply and rejected the leftover proposal.
9. Called the Compare endpoint directly with METR 2025 and Copilot RCT to inspect the intended matrix output.

## What worked

- The board already carried the right epistemic structure: evidence, hypotheses, root question, provisional conclusion.
- The discussion answer used the board context and produced board-grounded citations.
- Discussion memory preserved the difference between user-asserted content and AI suggestions.
- Keeping an AI-suggested finding produced an Outcome labeled `AI 整理 · 你保留`, with `来自 AI 建议`.
- Re-entry showed the new kept outcome and the unresolved questions.
- Proposal preview rendered a ghost card and a preview banner.
- Applying a promotion created a card; undoing the apply removed the card and returned the outcome to `kept`.
- The persistent split pane was usable: the canvas stayed visible while the discussion was open.

## Observations

### 1. Selecting a comparison set is fragile

I tried to select METR 2025, Copilot RCT, and DORA. The selection ended up with one or two cards; the Compare dialog showed only two cards.

Additional friction:

- the context toolbar is icon-only;
- there is no visible “2 of 4 selected” count;
- Compare disappears outside the 2–4 range without explaining why;
- there is no “compare selection” list before opening the dialog.

For a researcher, assembling the comparison set is part of the research act. It should not feel like a hidden gesture.

**Partially addressed in `8214d46`.** The floating selection toolbar now shows `比较 N 张` with a live count, keeps the action visible outside the 2–4 card range, and explains the range through a tooltip and toast. Shift-click multi-select works with real mouse input; browser-verified with 1, 2, and 5 selected cards. A dedicated pre-comparison selection list is still open.

### 2. Long AI turns block the research rhythm

A single comparison prompt took more than two minutes on the configured model. During that time:

- the raw reasoning stream was very long;
- the answer became visible while the turn still reported `生成中…`;
- the next prompt could not be sent until the turn completed;
- source audit started afterwards (`正在核对…`).

This is partly a model-latency issue, but the UI makes it a workflow issue: there is no clear “answer ready, audit running in background” state that lets the researcher continue.

### 3. Markdown tables are raw text in the discussion

The model returned a useful comparison matrix as a Markdown table. The discussion rendered it as literal pipe text, not as a table.

This is one of the clearest mismatches in the whole flow:

- the AI naturally uses tables for comparison;
- the chat surface does not render them;
- the dedicated Compare view exists, but is a separate path;
- the researcher has to copy the raw Markdown elsewhere to read it.

The content and the container disagree.

### 4. Discussion memory treats instructions as user claims

The summary’s `userAsserted` section included items such as:

- “要求先不下结论……”
- “要求只用三点比较……”
- “要求就 METR 证据……用三点回答……”

These are instructions to the assistant, not research claims. They still received Keep buttons.

As a researcher, I clicked the first Keep button and created an outcome that was just a prompt instruction. I had to archive it and find a better AI-suggested finding.

This is a semantic classification problem, not a styling problem. “What the user asked the assistant to do” and “what the user asserts about the world” are different kinds of content.

**Addressed in `1f5b3bd`.** The summary prompt now distinguishes world assertions from assistant instructions. Re-running the real METR transcript reduced `userAsserted` from four instruction-shaped items to zero while the overview still records the user’s directives. A mixed transcript kept the research claim and dropped the formatting requests.

### 5. Promoting an outcome starts from a bad title

The Promote dialog defaulted the card title to the entire outcome sentence, capped at 160 characters. The proposal summary repeated that long title.

When I tried to replace the title, the resulting proposal title contained the old title followed by the new title (`...自评提速METR 2025...`). That concatenation needs a human reproduction check; it may be an automation artifact. Independently of the concatenation, the default is already poor: a research finding that is a full sentence is used as a card title without any compression.

A researcher expects to promote a finding into a short title plus body, not to receive a title that is already at the field limit.

**Addressed in `906a463`.** Promotion now derives a short title through the shared clause-boundary heuristic (29 characters for the METR finding) and keeps the full outcome as the body. Re-testing the title field showed that normal editing replaces the value; the earlier concatenation was not reproducible and appears to have been an automation artifact.

### 6. “Preview on canvas” does not take me to the candidate

Clicking `在画布预览` showed:

- a preview banner;
- `1` ghost node in the DOM.

But the canvas was panned/zoomed such that I could not see the ghost card. The preview did not focus or fit the draft bounds.

For a researcher, the point of preview is to inspect the proposed structure. A banner without a visible candidate does not achieve that.

**Addressed in `af0e72c`.** Opening a preview now fits the canvas to the pending draft nodes and changed cards after React Flow registers them. Browser-verified on a promotion proposal: the candidate card moved into the visible canvas center instead of remaining off-screen.

### 7. Re-entry duplicates the outcome list

Re-entry showed `1 条新保留成果` with the finding text. The same finding also appeared immediately below in `已保留的成果`.

This is not wrong, but it creates duplicate reading. The re-entry section is most useful for “what changed since last turn”; repeating the full kept outcome may be redundant with the outcome list.

### 8. Compare is disconnected from the rest of the research loop

The Compare dialog can generate a matrix and copy Markdown. It cannot:

- send the matrix into the discussion;
- save the matrix as an outcome;
- promote the matrix into a comparison note;
- attach the matrix to an existing conclusion.

The AI can produce a table in the discussion, and the Compare view can produce a table, but these two comparison paths do not share state.

For a researcher, a comparison is often the input to the next step (a decision, a hypothesis, a study design). Right now the comparison ends at “copy Markdown”.

### 9. Undo after a promotion can remove discussion memory

This was the most surprising issue.

After applying the Promotion Proposal, I pressed Undo once to remove the created card. The first Undo did not visibly change the proposal/outcome state (likely timing or the click landed before the apply refresh settled), so I pressed Undo again.

The second Undo removed the summary memory. The discussion fell back to the “discussion is getting long, compact earlier turns” hint, while the kept outcome remained.

Both `update_discussion_summary` and `apply_proposal` live in the same linear undo stack. A researcher pressing Undo to “take back the card” can silently take back the discussion memory instead.

That breaks the mental model of the discussion as a persistent research record. Undo scope needs to be explicit per surface, or discussion memory needs a different reversibility mechanism.

**Addressed in `dc18b3e`.** `update_discussion_summary` is now non-undoable: summary memory is derived from messages and can be regenerated, so it stays outside the global history stack. A regression test applies a canvas command after a summary update, undoes it, and verifies the card disappears while the summary remains intact.

### 10. The auto-audit is valuable, but its status is easy to misread

The discussion showed `来源核对 · 12 条主张` and `正在核对…`. The answer was readable while the audit was still running.

This is the right direction, but the researcher needs a clearer distinction between:

- answer ready;
- audit running;
- audit complete;
- unverified claims.

The current status text is easy to miss in a long transcript.

## What I would prioritize next

1. **Separate canvas undo from discussion-memory undo**, or make the undo scope explicit per surface — the immediate summary spillover is fixed in `dc18b3e`; broader per-surface undo scope is still open.
2. **Separate instructions from claims in Discussion Summary**, so only research assertions get Keep buttons — addressed in `1f5b3bd`.
3. **Give Compare a visible selection state and a clear 2–4 range explanation** — addressed in `8214d46`.
4. **Focus the draft bounds when previewing a proposal** — addressed in `af0e72c`.
5. **Generate a short card title when promoting an outcome**; keep the full text as body — addressed in `906a463`.
6. **Allow Compare results to flow into discussion/outcome/proposal.**
7. **Render Markdown tables in discussion answers** — addressed in `b58df03` after this walkthrough.

## Note

This document records the walkthrough and the frictions found. The follow-up fixes are linked inline above; the remaining items are still open.
