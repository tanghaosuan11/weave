import { describe, expect, it } from "vitest";
import {
  evaluateProposalInputDependencies,
  normalizeProposalInputDependencies,
  type ProposalDependencyResolver,
} from "./input-dependencies.js";

const OBJECT_ID = "11111111-1111-4111-8111-111111111111";
const RELATION_ID = "22222222-2222-4222-8222-222222222222";
const DECISION_ID = "33333333-3333-4333-8333-333333333333";
const EVIDENCE_REF = "github:acme/demo@abc:README.md#sha256:123";

function proposal() {
  return {
    workspaceId: "ws-1",
    boardId: "board-1",
    inputDependencies: [
      {
        kind: "object_revision" as const,
        ref: `object:${OBJECT_ID}@obj-rev`,
        objectId: OBJECT_ID,
        revision: "obj-rev",
      },
      {
        kind: "relation_revision" as const,
        ref: `relation:${RELATION_ID}@rel-rev`,
        relationId: RELATION_ID,
        revision: "rel-rev",
      },
      {
        kind: "decision_revision" as const,
        ref: `decision:${DECISION_ID}@frame-rev`,
        decisionId: DECISION_ID,
        frameRevision: "frame-rev",
      },
      {
        kind: "evidence" as const,
        ref: EVIDENCE_REF,
        sourceType: "external" as const,
        revision: "abc",
        observedAt: 123,
      },
    ],
  };
}

function resolver(overrides: {
  object?: { workspaceId: string; revision: string } | null;
  relation?: { workspaceId: string; revision: string } | null;
  decision?: {
    workspaceId: string;
    boardId: string;
    archivedAt?: number;
    frame: { revision: string };
  } | null;
} = {}): ProposalDependencyResolver {
  return {
    getObject: () =>
      overrides.object === undefined
        ? { workspaceId: "ws-1", revision: "obj-rev" }
        : overrides.object,
    getRelation: () =>
      overrides.relation === undefined
        ? { workspaceId: "ws-1", revision: "rel-rev" }
        : overrides.relation,
    getDecision: () =>
      overrides.decision === undefined
        ? {
            workspaceId: "ws-1",
            boardId: "board-1",
            frame: { revision: "frame-rev" },
          }
        : overrides.decision,
  };
}

describe("proposal input dependency freshness", () => {
  it("reports fresh mutable dependencies and keeps pinned evidence fresh", async () => {
    const result = await evaluateProposalInputDependencies(
      proposal(),
      resolver(),
    );
    expect(result.fresh).toBe(true);
    expect(result.dependencies.map((item) => item.status)).toEqual([
      "fresh",
      "fresh",
      "fresh",
      "fresh",
    ]);
  });

  it("classifies missing, changed, archived, and out-of-scope dependencies", async () => {
    const result = await evaluateProposalInputDependencies(proposal(), {
      getObject: () => ({ workspaceId: "ws-1", revision: "obj-rev-next" }),
      getRelation: () => null,
      getDecision: () => ({
        workspaceId: "ws-1",
        boardId: "board-1",
        archivedAt: 42,
        frame: { revision: "frame-rev" },
      }),
    });
    expect(result.fresh).toBe(false);
    expect(
      result.dependencies.map(({ dependency, status, reason }) => ({
        kind: dependency.kind,
        status,
        reason,
      })),
    ).toEqual([
      { kind: "object_revision", status: "stale", reason: "changed" },
      { kind: "relation_revision", status: "stale", reason: "missing" },
      { kind: "decision_revision", status: "stale", reason: "archived" },
      { kind: "evidence", status: "fresh", reason: undefined },
    ]);

    const scoped = await evaluateProposalInputDependencies(proposal(), {
      getObject: () => ({ workspaceId: "other-ws", revision: "obj-rev" }),
      getRelation: () => ({ workspaceId: "ws-1", revision: "rel-rev" }),
      getDecision: () => ({
        workspaceId: "ws-1",
        boardId: "other-board",
        frame: { revision: "frame-rev" },
      }),
    });
    expect(
      scoped.dependencies.map(({ status, reason }) => ({ status, reason })),
    ).toEqual([
      { status: "stale", reason: "scope_mismatch" },
      { status: "fresh", reason: undefined },
      { status: "stale", reason: "scope_mismatch" },
      { status: "fresh", reason: undefined },
    ]);
  });
});

describe("proposal input dependency normalization", () => {
  it("keeps the same evidence ref linked to different Findings", () => {
    const runId = "11111111-1111-4111-8111-111111111111";
    const dependencies = normalizeProposalInputDependencies([
      {
        kind: "evidence",
        ref: EVIDENCE_REF,
        sourceRunId: runId,
        sourceFindingId: "f1",
      },
      {
        kind: "evidence",
        ref: EVIDENCE_REF,
        sourceRunId: runId,
        sourceFindingId: "f1",
      },
      {
        kind: "evidence",
        ref: EVIDENCE_REF,
        sourceRunId: runId,
        sourceFindingId: "f2",
      },
      {
        kind: "evidence",
        ref: EVIDENCE_REF,
      },
    ]);
    expect(dependencies).toHaveLength(3);
    expect(dependencies.map((dependency) => dependency)).toEqual([
      {
        kind: "evidence",
        ref: EVIDENCE_REF,
        sourceRunId: runId,
        sourceFindingId: "f1",
      },
      {
        kind: "evidence",
        ref: EVIDENCE_REF,
        sourceRunId: runId,
        sourceFindingId: "f2",
      },
      {
        kind: "evidence",
        ref: EVIDENCE_REF,
      },
    ]);
  });
});
