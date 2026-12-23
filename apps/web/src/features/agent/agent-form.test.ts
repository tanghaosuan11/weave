import { describe, expect, it } from "vitest";
import { parseAgentResearchForm } from "./agent-form";

const EMPTY_FORM = {
  goal: "",
  selectedObjectIds: [] as string[],
  repository: "",
  ref: "main",
  path: "",
  webDomains: "",
  localWorkspaceRoot: "",
  localWorkspacePaths: "",
  localWorkspaceApproved: false,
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

  it("requires explicit read-only approval for a local workspace", () => {
    expect(
      parseAgentResearchForm({
        boardId: "board-1",
        values: {
          ...EMPTY_FORM,
          goal: "Research local code",
          localWorkspaceRoot: "relative/path",
        },
      }),
    ).toEqual({ ok: false, errorKey: "agent.error.localWorkspaceAbsolute" });

    expect(
      parseAgentResearchForm({
        boardId: "board-1",
        values: {
          ...EMPTY_FORM,
          goal: "Research local code",
          localWorkspaceRoot: "/Users/you/project",
        },
      }),
    ).toEqual({
      ok: false,
      errorKey: "agent.error.localWorkspaceNotApproved",
    });

    expect(
      parseAgentResearchForm({
        boardId: "board-1",
        values: {
          ...EMPTY_FORM,
          goal: "Research local code",
          localWorkspaceRoot: " /Users/you/project ",
          localWorkspacePaths: "/src/, docs",
          localWorkspaceApproved: true,
        },
      }),
    ).toEqual({
      ok: true,
      request: {
        boardId: "board-1",
        taskGoal: "Research local code",
        localWorkspaces: [
          {
            id: "local",
            root: "/Users/you/project",
            paths: ["src", "docs"],
            authorizeReadOnly: true,
          },
        ],
      },
    });

    expect(
      parseAgentResearchForm({
        boardId: "board-1",
        values: {
          ...EMPTY_FORM,
          goal: "Research local code",
          localWorkspaceRoot: "/Users/you/project",
          localWorkspacePaths: "../secret",
          localWorkspaceApproved: true,
        },
      }),
    ).toEqual({
      ok: false,
      errorKey: "agent.error.localWorkspacePathsInvalid",
    });
  });

  it("passes a prior research Run id only with a selected discussion", () => {
    const parsed = parseAgentResearchForm({
      boardId: "board-1",
      values: {
        ...EMPTY_FORM,
        goal: "Follow up on the prior result",
        discussionId: "discussion-1",
        priorRunId: " 22222222-2222-4222-8222-222222222222 ",
      },
    });
    expect(parsed).toEqual({
      ok: true,
      request: {
        boardId: "board-1",
        discussionId: "discussion-1",
        priorRunId: "22222222-2222-4222-8222-222222222222",
        taskGoal: "Follow up on the prior result",
      },
    });
    expect(
      parseAgentResearchForm({
        boardId: "board-1",
        values: {
          ...EMPTY_FORM,
          goal: "Follow up without discussion",
          priorRunId: "22222222-2222-4222-8222-222222222222",
        },
      }),
    ).toEqual({
      ok: false,
      errorKey: "agent.error.priorRunNeedsDiscussion",
    });
  });

  it("passes selected discussion objects and requires a discussion for them", () => {
    const selected = parseAgentResearchForm({
      boardId: "board-1",
      values: {
        ...EMPTY_FORM,
        goal: "Research selected cards",
        discussionId: "discussion-1",
        selectedObjectIds: [
          "11111111-1111-4111-8111-111111111111",
          "11111111-1111-4111-8111-111111111111",
          "22222222-2222-4222-8222-222222222222",
        ],
      },
    });
    expect(selected).toEqual({
      ok: true,
      request: {
        boardId: "board-1",
        discussionId: "discussion-1",
        selectedObjectIds: [
          "11111111-1111-4111-8111-111111111111",
          "22222222-2222-4222-8222-222222222222",
        ],
        taskGoal: "Research selected cards",
      },
    });

    expect(
      parseAgentResearchForm({
        boardId: "board-1",
        values: {
          ...EMPTY_FORM,
          goal: "Research selected cards",
          selectedObjectIds: ["11111111-1111-4111-8111-111111111111"],
        },
      }),
    ).toEqual({
      ok: false,
      errorKey: "agent.error.selectionNeedsDiscussion",
    });
  });
});
