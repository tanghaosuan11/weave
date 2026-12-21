import { describe, expect, it } from "vitest";
import { parseAgentResearchForm } from "./agent-form";

const EMPTY_FORM = {
  goal: "",
  repository: "",
  ref: "main",
  path: "",
  webDomains: "",
  constraints: "",
  discussionId: "",
};

describe("parseAgentResearchForm", () => {
  it("builds a scoped request and omits empty optional fields", () => {
    const parsed = parseAgentResearchForm({
      boardId: "board-1",
      values: {
        ...EMPTY_FORM,
        goal: "  Research the public API  ",
        repository: "acme/demo",
        ref: "main",
        path: "/src/",
        webDomains: "example.com, docs.example.com example.com",
        constraints: "Read only\n\nCite sources",
        discussionId: "discussion-1",
      },
    });
    expect(parsed).toEqual({
      ok: true,
      request: {
        boardId: "board-1",
        discussionId: "discussion-1",
        taskGoal: "Research the public API",
        taskConstraints: ["Read only", "Cite sources"],
        repositoryScopes: [
          { id: "acme/demo", refs: ["main"], paths: ["src"] },
        ],
        webDomains: ["example.com", "docs.example.com"],
      },
    });
  });

  it("rejects missing goal, bad repository, and invalid domains", () => {
    expect(
      parseAgentResearchForm({
        boardId: "board-1",
        values: { ...EMPTY_FORM, goal: "   " },
      }),
    ).toEqual({ ok: false, errorKey: "agent.error.goalRequired" });
    expect(
      parseAgentResearchForm({
        boardId: "board-1",
        values: { ...EMPTY_FORM, goal: "Research", repository: "bad repo" },
      }),
    ).toEqual({ ok: false, errorKey: "agent.error.repositoryInvalid" });
    expect(
      parseAgentResearchForm({
        boardId: "board-1",
        values: {
          ...EMPTY_FORM,
          goal: "Research",
          webDomains: "https://example.com/path",
        },
      }),
    ).toEqual({ ok: false, errorKey: "agent.error.domainInvalid" });
  });
});
