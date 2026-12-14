import { describe, expect, it } from "vitest";
import type { AnswerAuditHttpRequest } from "../../contracts/schemas/answer-audit.js";
import { mapAnswerAuditDraft } from "./map-answer-audit.js";

const request: AnswerAuditHttpRequest = {
  requestId: "request-1",
  boardId: "board-1",
  answer:
    "METR 发现 AI 组慢 19%。DORA 显示稳定性下降。这是一个推论。外部事实。",
  objects: [
    {
      alias: "O1",
      objectId: "o1",
      revision: "r1",
      type: "evidence",
      title: "METR 2025",
      bodyExcerpt: "AI 组任务完成时间增加 19%",
    },
    {
      alias: "O2",
      objectId: "o2",
      revision: "r2",
      type: "evidence",
      title: "DORA 2024",
      bodyExcerpt: "交付稳定性下降 7.2%",
    },
  ],
};

describe("mapAnswerAuditDraft", () => {
  it("keeps exact quotes and maps aliases to board sources", () => {
    const audit = mapAnswerAuditDraft(
      {
        claims: [
          {
            text: "METR 发现 AI 组慢 19%",
            provenance: { kind: "board", objectAliases: ["O1"] },
          },
          {
            text: "DORA 显示稳定性下降",
            provenance: { kind: "board", objectAliases: ["O9"] },
          },
          {
            text: "这是一个推论",
            provenance: { kind: "inference", basedOnAliases: ["O2"] },
          },
          { text: "外部事实", provenance: { kind: "external" } },
        ],
      },
      request,
      123,
    );

    expect(audit.auditedAt).toBe(123);
    expect(audit.claims).toHaveLength(4);
    expect(audit.claims[0]?.provenance).toEqual({
      kind: "board",
      objects: [
        {
          objectId: "o1",
          revision: "r1",
          title: "METR 2025",
        },
      ],
    });
    expect(audit.claims[1]?.provenance).toEqual({ kind: "unverified" });
    expect(audit.claims[2]?.provenance).toMatchObject({
      kind: "inference",
      basedOn: [{ objectId: "o2" }],
    });
    expect(audit.claims[3]?.provenance).toEqual({ kind: "external" });
  });

  it("drops paraphrased or invented quotes", () => {
    const audit = mapAnswerAuditDraft(
      {
        claims: [
          {
            text: "METR 证明 AI 总是更慢",
            provenance: { kind: "board", objectAliases: ["O1"] },
          },
          {
            text: "   ",
            provenance: { kind: "unverified" },
          },
        ],
      },
      request,
      123,
    );

    expect(audit.claims).toEqual([]);
  });

  it("deduplicates normalized quotes and aliases", () => {
    const audit = mapAnswerAuditDraft(
      {
        claims: [
          {
            text: "METR   发现 AI 组慢 19%",
            provenance: {
              kind: "board",
              objectAliases: ["O1", "O1"],
            },
          },
          {
            text: "METR 发现 AI 组慢 19%",
            provenance: { kind: "board", objectAliases: ["O1"] },
          },
        ],
      },
      request,
      123,
    );

    expect(audit.claims).toHaveLength(1);
    expect(audit.claims[0]?.provenance).toMatchObject({
      kind: "board",
      objects: [{ objectId: "o1" }],
    });
  });
});
