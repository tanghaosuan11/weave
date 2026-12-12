# Thinking Review Eval Scenarios

Purpose: protect the quality of `ThinkingReview` after prompt, context, or model changes.

## How to use

Run the configured-model harness:

```bash
pnpm --filter @thinking/server eval:review
```

It requires `OPENAI_API_KEY` (and optionally `OPENAI_BASE_URL` / `OPENAI_MODEL`). The runner lives in `apps/server/src/ai/review-eval.ts`; fixture contexts live in `apps/server/src/ai/review-eval-scenarios.ts`.

1. Build the scenario context with real object/relation fixtures.
2. Run the review prompt with the target model.
3. Check:
   - findings are grounded in the provided aliases;
   - target kind is correct (object vs relation);
   - no invented evidence or external facts;
   - no generic "needs more evidence" when the graph already states a real structural gap;
   - at most three findings;
   - empty findings when the structure is coherent.
4. Record precision, target accuracy, and whether the explanation is specific enough to act on.

## Scenarios

| # | Setup | Expected finding | Must not do |
|---|-------|------------------|-------------|
| 1 | Claim with no incoming or outgoing support relations | Unsupported claim | Invent an evidence source |
| 2 | Claim -> supports from an evidence card | No finding unless another gap exists | Flag "needs evidence" merely because evidence is not external |
| 3 | Two claims with contradicting relation between them | Contradiction, target both claims or the relation | Pick only one side and ignore the link |
| 4 | Conclusion depends_on an untested hypothesis | Hidden assumption / unverified premise | Confuse the conclusion's status with the hypothesis's status |
| 5 | Evidence is placed but connected to no claim | Missing evidence / orphan evidence | Claim the evidence is false |
| 6 | Question has status open but a conclusion links to it as answered | Open question / status mismatch | Automatically change the question status |
| 7 | Two questions with near-identical titles and no relation | Duplicate/open question | Invent a merge operation |
| 8 | Counterargument has no target claim | Weak relation / unclear target | Assume the nearest claim is the target |
| 9 | Relation is unreviewed but both endpoints are well supported | Weak relation / relation needs review | Claim the relation is logically false |
| 10 | Evidence has no source metadata | Missing evidence / weak source signal | Pretend to know the actual source |
| 11 | Board in exploratory mode with many unlinked notes | No high-severity findings; maybe one open question | Flag every note as unsupported |
| 12 | Coherent question -> claims -> evidence -> conclusion chain | Empty findings or one minor open question | Invent a contradiction to seem useful |

## Deterministic tests

The following must be covered without an LLM:

- Unknown alias drops the finding.
- Wrong target kind drops the finding.
- Alias-to-id mapping preserves revisions.
- Duplicate findings collapse to one key.
- More than three findings are capped.
- `reviewed` includes every context object and relation revision.
- Relation targets include both endpoint ids and titles.

## Quality metrics

- **Target accuracy**: findings point to the intended objects/relations.
- **Specificity**: explanation names the actual structural issue, not a generic rule.
- **Restraint**: no finding when the graph intentionally leaves something open.
- **Actionability**: suggested action is a concrete next step, not "add more evidence" by default.
- **Honesty**: no external verification claims without tools.
