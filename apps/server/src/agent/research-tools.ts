import { searchBoardObjects } from "@thinking/core";
import { z } from "zod";
import type { AgentToolDefinition, AgentToolOutput } from "./contracts.js";
import type { Queries } from "../infrastructure/queries.js";

const MAX_EXCERPT_CHARS = 280;

const searchResearchContextInputSchema = z
  .object({
    query: z.string().trim().min(1).max(200),
    limit: z.number().int().min(1).max(8).optional(),
  })
  .strict();

export interface SearchResearchContextItem {
  objectId: string;
  type: string;
  title: string;
  revision: string;
  bodyExcerpt: string;
  updatedAt: number;
}

export type SearchResearchContextInput = z.infer<
  typeof searchResearchContextInputSchema
>;

export type SearchResearchContextOutput = AgentToolOutput<{
  items: SearchResearchContextItem[];
}>;

export function createSearchResearchContextTool(
  queries: Pick<Queries, "getBoardSnapshot">,
): AgentToolDefinition<SearchResearchContextInput, { items: SearchResearchContextItem[] }> {
  return {
    id: "search_research_context",
    version: "1",
    description:
      "Search knowledge objects on the run's authorized board. Read-only.",
    sideEffect: "read",
    inputSchema: searchResearchContextInputSchema,
    resourceScopeKinds: ["board"],
    async execute(input, context) {
      const snapshot = queries.getBoardSnapshot(context.boardId);
      if (!snapshot) {
        throw new Error("Board not found for the current run");
      }
      if (snapshot.board.workspaceId !== context.workspaceId) {
        throw new Error("Board does not belong to the run workspace");
      }

      const objects = searchBoardObjects(
        snapshot,
        input.query,
        input.limit ?? 6,
      );
      let truncated = false;
      const items = objects.map((object) => {
        const body = object.body.text.trim();
        if (body.length > MAX_EXCERPT_CHARS) truncated = true;
        return {
          objectId: object.id,
          type: object.type,
          title: object.title,
          revision: object.revision,
          bodyExcerpt:
            body.length > MAX_EXCERPT_CHARS
              ? `${body.slice(0, MAX_EXCERPT_CHARS)}…`
              : body,
          updatedAt: object.updatedAt,
        };
      });

      const sourceExcerpts: Record<string, string> = {};
      for (const item of items) {
        const ref = `object:${item.objectId}@${item.revision}`;
        if (item.bodyExcerpt.trim().length > 0) {
          sourceExcerpts[ref] = item.bodyExcerpt;
        }
      }
      return {
        data: { items },
        provenance: {
          sourceType: "weave",
          sourceRefs: objects.map(
            (object) => `object:${object.id}@${object.revision}`,
          ),
          revision: snapshot.board.revision,
        },
        trust: {
          authority: "authoritative_record",
          verification: "unverified",
          derivation: "observation",
        },
        truncated,
        ...(Object.keys(sourceExcerpts).length > 0
          ? { sourceExcerpts }
          : {}),
      };
    },
  };
}
