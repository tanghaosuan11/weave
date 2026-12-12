import { randomUUID } from "node:crypto";
import { thinkingReviewSchema } from "@thinking/core";
import { loadConfig } from "../config.js";
import { createAIOrchestrator } from "./orchestration.js";
import { createOpenAICompatibleProvider } from "./provider/openai-compatible.js";
import {
  REVIEW_EVAL_SCENARIOS,
  type ReviewEvalScenario,
} from "./review-eval-scenarios.js";

interface EvalRow {
  id: string;
  title: string;
  pass: boolean;
  kinds: string[];
  findings: number;
  invalidTargets: number;
  ms: number;
  error?: string;
}

async function main() {
  const config = loadConfig();
  if (!config.openaiApiKey) {
    console.log(
      "Skipped review eval: OPENAI_API_KEY is not set. Set it and rerun `pnpm --filter @thinking/server eval:review`.",
    );
    return;
  }

  const provider = createOpenAICompatibleProvider({
    apiKey: config.openaiApiKey,
    baseUrl: config.openaiBaseUrl,
    model: config.openaiModel,
  });
  const orchestrator = createAIOrchestrator(provider);
  const rows: EvalRow[] = [];

  for (const scenario of REVIEW_EVAL_SCENARIOS) {
    const started = Date.now();
    try {
      const review = await orchestrator.review({
        requestId: randomUUID(),
        boardId: scenario.context.board.id,
        context: scenario.context,
      });
      const parsed = thinkingReviewSchema.safeParse(review);
      if (!parsed.success) {
        throw new Error(`Invalid review response: ${parsed.error.message}`);
      }
      const kinds = parsed.data.findings.map((finding) => finding.kind);
      const invalidTargets = countInvalidTargets(scenario, parsed.data);
      const pass = scenario.expectNoFindings
        ? parsed.data.findings.length === 0
        : kinds.some((kind) => scenario.expectedKinds.includes(kind));
      rows.push({
        id: scenario.id,
        title: scenario.title,
        pass,
        kinds,
        findings: parsed.data.findings.length,
        invalidTargets,
        ms: Date.now() - started,
      });
    } catch (error) {
      rows.push({
        id: scenario.id,
        title: scenario.title,
        pass: false,
        kinds: [],
        findings: 0,
        invalidTargets: 0,
        ms: Date.now() - started,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  printReport(config.openaiModel, rows);
  if (rows.some((row) => !row.pass || row.invalidTargets > 0)) {
    process.exitCode = 1;
  }
}

function countInvalidTargets(
  scenario: ReviewEvalScenario,
  review: ReturnType<typeof thinkingReviewSchema.parse>,
): number {
  const objectIds = new Set(scenario.context.objects.map((object) => object.objectId));
  const relationIds = new Set(
    scenario.context.relations.map((relation) => relation.relationId),
  );
  let invalid = 0;
  for (const finding of review.findings) {
    for (const target of finding.targets) {
      if (target.kind === "object" && !objectIds.has(target.objectId)) invalid++;
      if (target.kind === "relation" && !relationIds.has(target.relationId)) {
        invalid++;
      }
    }
  }
  return invalid;
}

function printReport(model: string, rows: EvalRow[]): void {
  const passed = rows.filter((row) => row.pass && row.invalidTargets === 0).length;
  console.log(`\nThinking review eval — model: ${model}\n`);
  console.log(
    "scenario".padEnd(24) +
      "result".padEnd(9) +
      "findings".padEnd(10) +
      "invalid".padEnd(9) +
      "ms".padEnd(7) +
      "kinds",
  );
  console.log("-".repeat(92));
  for (const row of rows) {
    console.log(
      row.id.padEnd(24) +
        (row.pass && row.invalidTargets === 0 ? "PASS" : "FAIL").padEnd(9) +
        String(row.findings).padEnd(10) +
        String(row.invalidTargets).padEnd(9) +
        String(row.ms).padEnd(7) +
        (row.error ?? row.kinds.join(", ") ?? ""),
    );
  }
  console.log("-".repeat(92));
  console.log(`${passed}/${rows.length} scenarios passed`);
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
