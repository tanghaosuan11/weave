import { describe, expect, it } from "vitest";
import type {
  BoardSnapshot,
  Discussion,
  KnowledgeObject,
  Message,
} from "@thinking/core";
import {
  ContextServiceError,
  createContextService,
  type ContextResolutionStore,
  type StoredContextResolution,
} from "./context-service.js";

function memoryStore(): ContextResolutionStore {
  const records = new Map<string, StoredContextResolution>();
  return {
    save(record) {
      records.set(record.requestHash, record);
    },
    get(requestHash) {
      return records.get(requestHash) ?? null;
    },
  };
}

function questionObject(id = "object-q"): KnowledgeObject {
  return {
    id,
    workspaceId: "workspace-1",
    type: "question",
    title: "What happens next?",
    body: { format: "markdown", text: "What happens after the midterms?" },
    details: { kind: "question", status: "open" },
    tags: [],
    origin: { type: "user" },
    createdAt: 1,
    updatedAt: 1,
    revision: "rev-q",
  } as KnowledgeObject;
}

function noteObject(
  id = "object-note",
  length = 30_000,
  fill = "A",
): KnowledgeObject {
  return {
    id,
    workspaceId: "workspace-1",
    type: "note",
    title: "Long note",
    body: { format: "markdown", text: fill.repeat(length) },
    details: { kind: "none" },
    tags: [],
    origin: { type: "user" },
    createdAt: 1,
    updatedAt: 1,
    revision: "rev-note",
  } as KnowledgeObject;
}

function makeSnapshot(
  objects: KnowledgeObject[],
  relations: BoardSnapshot["relations"] = [],
): BoardSnapshot {
  return {
    board: {
      id: "board-1",
      workspaceId: "workspace-1",
      title: "Board",
      createdAt: 1,
      updatedAt: 1,
      revision: "board-rev",
    },
    viewState: null,
    sections: [],
    placements: objects.map((object, index) => ({
      placement: {
        id: `placement-${object.id}`,
        workspaceId: "workspace-1",
        boardId: "board-1",
        objectId: object.id,
        x: index * 200,
        y: 0,
        width: 200,
        height: 120,
        sectionId: null,
        collapsed: false,
        zIndex: 1,
        createdAt: 1,
        updatedAt: 1,
        revision: `rev-placement-${object.id}`,
      },
      object,
    })),
    relations,
  };
}

function supportsRelation(
  id: string,
  sourceObjectId: string,
  targetObjectId: string,
): BoardSnapshot["relations"][number] {
  return {
    id,
    workspaceId: "workspace-1",
    sourceObjectId,
    targetObjectId,
    type: "supports",
    reviewStatus: "endorsed",
    origin: { type: "user" },
    createdAt: 1,
    updatedAt: 1,
    revision: `rev-${id}`,
  };
}

function longUserMessage(id: string, length: number): Message {
  return {
    id,
    workspaceId: "workspace-1",
    discussionId: "discussion-1",
    role: "user",
    content: "M".repeat(length),
    status: "complete",
    contextSnapshot: {
      boardId: "board-1",
      selectedObjectIds: [],
      objects: [],
      relations: [],
      recentMessages: [],
      createdAt: 1,
    },
    createdAt: 1,
    updatedAt: 1,
    revision: `rev-${id}`,
  };
}

function makeDiscussion(overrides: Partial<Discussion> = {}): Discussion {
  return {
    id: "discussion-1",
    workspaceId: "workspace-1",
    boardId: "board-1",
    title: "Branch B",
    scope: { kind: "inquiry", rootObjectIds: ["object-q"] },
    pinnedObjectIds: [],
    revision: "discussion-rev",
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function makeService(options?: {
  discussion?: Discussion;
  noteLength?: number;
  noteFill?: string;
  modelContextTokens?: number;
  messages?: Message[];
  relations?: BoardSnapshot["relations"];
  extraObjects?: KnowledgeObject[];
}) {
  const objects = new Map<string, KnowledgeObject>([
    ["object-q", questionObject()],
    [
      "object-note",
      noteObject(
        "object-note",
        options?.noteLength ?? 30_000,
        options?.noteFill ?? "A",
      ),
    ],
  ]);
  for (const extra of options?.extraObjects ?? []) {
    objects.set(extra.id, extra);
  }
  const snapshot = makeSnapshot(
    [...objects.values()],
    options?.relations ?? [],
  );
  const store = memoryStore();
  const service = createContextService({
    store,
    providerId: "test-provider",
    model: "test-model",
    ...(options?.modelContextTokens !== undefined
      ? { modelContextTokens: options.modelContextTokens }
      : {}),
    queries: {
      getDiscussion: () => options?.discussion ?? makeDiscussion(),
      getDecision: () => null,
      getBoardSnapshot: () => snapshot,
      listMessages: () => options?.messages ?? [],
      listDiscussionOutcomes: () => [],
      getObject: (id) => objects.get(id) ?? null,
    },
  });
  return { service, store };
}

const prepareRequest = {
  boardId: "board-1",
  discussionId: "discussion-1",
  prompt: "Continue the analysis.",
  mode: "answer" as const,
  turnReferenceIds: [],
};

describe("context-service", () => {
  it("resolves the context on the server, hashes it, and stores the resolution", async () => {
    const { service, store } = makeService();
    const prepared = await service.prepare(prepareRequest);

    expect(prepared.contextHash).toMatch(/^[a-f0-9]{64}$/);
    expect(prepared.requestHash).toMatch(/^[a-f0-9]{64}$/);
    expect(prepared.context.selectedObjects.map((item) => item.id)).toEqual([
      "object-q",
    ]);
    expect(prepared.snapshot.boardId).toBe("board-1");
    expect(prepared.snapshot.contextHash).toBe(prepared.contextHash);
    expect(prepared.snapshot.requestHash).toBe(prepared.requestHash);
    expect(store.get(prepared.requestHash)?.contextHash).toBe(
      prepared.contextHash,
    );
  });

  it("derives branch scope from the current part_of path after reparenting", async () => {
    const a = questionObject("object-a");
    const a1 = questionObject("object-a1");
    const a2 = questionObject("object-a2");
    const child = questionObject("object-child");
    const partOf = (
      id: string,
      sourceObjectId: string,
      targetObjectId: string,
    ): BoardSnapshot["relations"][number] => ({
      id,
      workspaceId: "workspace-1",
      sourceObjectId,
      targetObjectId,
      type: "part_of",
      reviewStatus: "endorsed",
      origin: { type: "user" },
      createdAt: 1,
      updatedAt: 1,
      revision: `rev-${id}`,
    });
    const { service } = makeService({
      extraObjects: [a, a1, a2, child],
      relations: [
        partOf("rel-a-root", "object-a", "object-q"),
        partOf("rel-a1-a", "object-a1", "object-a"),
        partOf("rel-a2-a", "object-a2", "object-a"),
        partOf("rel-child-a2", "object-child", "object-a2"),
      ],
      discussion: makeDiscussion({
        branch: {
          anchorObjectId: "object-child",
          status: "active",
        },
        // Stale scope captured before the child was reparented from A1 to A2.
        scope: {
          kind: "selection",
          objectIds: [
            "object-q",
            "object-a",
            "object-a1",
            "object-child",
          ],
        },
      }),
    });
    const prepared = await service.prepare(prepareRequest);
    expect(
      prepared.context.selectedObjects.map((item) => item.id),
    ).toEqual(["object-q", "object-a", "object-a2", "object-child"]);
    expect(prepared.snapshot.scope).toEqual({
      kind: "selection",
      objectIds: ["object-q", "object-a", "object-a2", "object-child"],
    });
  });

  it("keeps contextHash stable across prompts while requestHash changes", async () => {
    const { service } = makeService();
    const first = await service.prepare(prepareRequest);
    const second = await service.prepare({
      ...prepareRequest,
      prompt: "Ask a different question.",
    });

    expect(second.contextHash).toBe(first.contextHash);
    expect(second.requestHash).not.toBe(first.requestHash);
  });

  it("keeps a long explicit turn reference in the resolved context", async () => {
    const { service } = makeService();
    const prepared = await service.prepare({
      ...prepareRequest,
      turnReferenceIds: ["object-note"],
    });

    const note = prepared.context.selectedObjects.find(
      (item) => item.id === "object-note",
    );
    expect(note?.includedAs).toBe("turn_reference");
    expect(note?.bodyExcerpt.length).toBe(30_000);
  });

  it("keeps a 60k explicit reference intact without omitting its body", async () => {
    const { service } = makeService({ noteLength: 60_000 });
    const prepared = await service.prepare({
      ...prepareRequest,
      turnReferenceIds: ["object-note"],
    });
    const note = prepared.context.selectedObjects.find(
      (item) => item.id === "object-note",
    );
    expect(note?.bodyExcerpt.length).toBe(60_000);
    expect(note?.bodyExcerpt.endsWith("…[truncated]")).toBe(false);
    expect(prepared.snapshot.omissions).toBeUndefined();
  });

  it("records exact omitted ranges when a long explicit reference exceeds the role cap", async () => {
    const { service } = makeService({ noteLength: 140_000 });
    const prepared = await service.prepare({
      ...prepareRequest,
      turnReferenceIds: ["object-note"],
    });
    const note = prepared.context.selectedObjects.find(
      (item) => item.id === "object-note",
    );
    expect(note?.bodyExcerpt.endsWith("…[truncated]")).toBe(true);
    expect(
      prepared.snapshot.omissions?.find(
        (omission) => omission.objectId === "object-note",
      ),
    ).toEqual({
      objectId: "object-note",
      revision: "rev-note",
      role: "turn_reference",
      originalChars: 140_000,
      includedChars: 80_000,
      omittedRanges: [{ start: 80_000, end: 140_000 }],
      reason: "role_limit",
    });
  });

  it("shrinks the body budget and re-resolves when CJK content exceeds the model token window", async () => {
    const { service, store } = makeService({
      noteLength: 60_000,
      noteFill: "中",
      modelContextTokens: 32_000,
    });
    const prepared = await service.prepare({
      ...prepareRequest,
      turnReferenceIds: ["object-note"],
    });
    const note = prepared.context.selectedObjects.find(
      (item) => item.id === "object-note",
    );
    expect(note?.bodyExcerpt.endsWith("…[truncated]")).toBe(true);
    expect(note?.bodyExcerpt.length).toBeLessThan(60_000);
    const omission = prepared.snapshot.omissions?.find(
      (item) => item.objectId === "object-note",
    );
    expect(omission?.role).toBe("turn_reference");
    expect(omission?.originalChars).toBe(60_000);
    expect(omission?.reason).toBe("context_budget");
    expect(omission?.includedChars).toBeGreaterThan(0);
    expect(omission?.omittedRanges).toEqual([
      { start: omission?.includedChars, end: 60_000 },
    ]);
    const stored = store.get(prepared.requestHash);
    expect(stored?.budget.estimationMethod).toBe("cjk-aware-v1");
    expect(stored?.budget.maxContextChars).toBeLessThan(84_800);
    expect(stored?.budget.estimatedInputTokens).toBeLessThanOrEqual(
      stored?.budget.availableInputTokens ?? 0,
    );
  });

  it("rejects when even the fixed context overhead exceeds a tiny token window", async () => {
    const { service } = makeService({
      noteLength: 1_000,
      modelContextTokens: 16_000,
    });
    await expect(service.prepare(prepareRequest)).resolves.toBeDefined();
    const tiny = createContextService({
      store: memoryStore(),
      providerId: "test-provider",
      model: "test-model",
      modelContextTokens: 1,
      queries: {
        getDiscussion: () => makeDiscussion(),
        getDecision: () => null,
        getBoardSnapshot: () => makeSnapshot([questionObject()]),
        listMessages: () => [],
        listDiscussionOutcomes: () => [],
        getObject: () => null,
      },
    });
    await expect(tiny.prepare(prepareRequest)).rejects.toMatchObject({
      code: "CONTEXT_BUDGET_EXCEEDED",
    });
  });

  it("allows longer related excerpts and records exact related omissions", async () => {
    const related: KnowledgeObject = {
      ...noteObject("object-related", 3_000, "R"),
      type: "evidence",
      title: "Related evidence",
      details: { kind: "evidence", evidence: { sourceKind: "other" } },
    };
    const { service } = makeService({
      extraObjects: [related],
      relations: [supportsRelation("rel-q-related", "object-q", "object-related")],
    });
    const prepared = await service.prepare(prepareRequest);
    const item = prepared.context.relatedObjects.find(
      (object) => object.id === "object-related",
    );
    expect(item?.bodyExcerpt.endsWith("…[truncated]")).toBe(true);
    expect(item?.bodyExcerpt.length).toBe(1_212);
    expect(
      prepared.snapshot.omissions?.find(
        (omission) => omission.objectId === "object-related",
      ),
    ).toEqual({
      objectId: "object-related",
      revision: "rev-note",
      role: "related",
      originalChars: 3_000,
      includedChars: 1_200,
      omittedRanges: [{ start: 1_200, end: 3_000 }],
      reason: "role_limit",
    });
    expect(prepared.snapshot.budget?.maxRelatedBodyChars).toBe(1_200);
  });

  it("keeps up to 8k chars per recent message and reports message truncation", async () => {
    const message = longUserMessage("message-long", 10_000);
    const { service } = makeService({ messages: [message] });
    const prepared = await service.prepare(prepareRequest);
    expect(prepared.context.recentMessages[0]?.content.length).toBe(8_000);
    expect(prepared.snapshot.recentMessages[0]?.content.length).toBe(8_000);
    expect(prepared.snapshot.budget?.maxMessageChars).toBe(8_000);
    expect(prepared.snapshot.budget?.truncatedMessageIds).toContain(
      "message-long",
    );
  });

  it("keeps full 2k annotations and reports truncated annotation text", async () => {
    const annotated: KnowledgeObject = {
      ...noteObject("object-annotated", 200, "B"),
      title: "Annotated note",
      annotations: [
        {
          id: "annotation-1",
          text: "N".repeat(2_500),
          origin: { type: "ai" },
          createdAt: 1,
        },
      ],
    };
    const { service } = makeService({ extraObjects: [annotated] });
    const prepared = await service.prepare({
      ...prepareRequest,
      turnReferenceIds: ["object-annotated"],
    });
    const snapshotObject = prepared.snapshot.objects?.find(
      (object) => object.objectId === "object-annotated",
    );
    expect(snapshotObject?.annotations?.[0]?.text.length).toBe(2_012);
    expect(snapshotObject?.annotations?.[0]?.text.endsWith("…[truncated]")).toBe(
      true,
    );
    expect(prepared.snapshot.budget?.maxAnnotationChars).toBe(12_000);
    expect(prepared.snapshot.budget?.truncatedFields).toContainEqual({
      objectId: "object-annotated",
      field: "annotation",
    });
  });

  it("rejects a turn request whose identity does not match the stored resolution", async () => {
    const { service } = makeService();
    const prepared = await service.prepare(prepareRequest);

    expect(() =>
      service.loadForTurn({
        requestId: "request-1",
        mode: "answer",
        prompt: "Different prompt",
        boardId: "board-1",
        discussionId: "discussion-1",
        contextHash: prepared.contextHash,
        requestHash: prepared.requestHash,
        assistantMessageId: "message-1",
      }),
    ).toThrow(ContextServiceError);

    const stored = service.loadForTurn({
      requestId: "request-1",
      mode: "answer",
      prompt: prepareRequest.prompt,
      boardId: "board-1",
      discussionId: "discussion-1",
      contextHash: prepared.contextHash,
      requestHash: prepared.requestHash,
      assistantMessageId: "message-1",
    });
    expect(stored.context.selectedObjects[0]?.id).toBe("object-q");
  });
});
