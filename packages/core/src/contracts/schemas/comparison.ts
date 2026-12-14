import { z } from "zod";
import {
  idSchema,
  knowledgeTypeSchema,
  revisionSchema,
} from "./common.js";

const aliasSchema = z.string().regex(/^O[1-9][0-9]*$/);

export const comparisonObjectInputSchema = z.strictObject({
  alias: aliasSchema,
  objectId: idSchema,
  revision: revisionSchema,
  type: knowledgeTypeSchema,
  title: z.string().trim().min(1).max(160),
  bodyExcerpt: z.string().max(2000),
});

export const comparisonHttpRequestSchema = z.strictObject({
  requestId: z.string().min(1).max(128),
  boardId: idSchema,
  question: z.string().trim().max(500).optional(),
  objects: z.array(comparisonObjectInputSchema).min(2).max(4),
});

export const comparisonDraftSchema = z.strictObject({
  summary: z.string().trim().min(1).max(600),
  dimensions: z
    .array(
      z.strictObject({
        key: z
          .string()
          .min(1)
          .max(64)
          .regex(/^[a-zA-Z][a-zA-Z0-9_-]*$/),
        label: z.string().trim().min(1).max(120),
      }),
    )
    .min(1)
    .max(6),
  rows: z
    .array(
      z.strictObject({
        alias: aliasSchema,
        cells: z
          .array(
            z.strictObject({
              dimensionKey: z.string().min(1).max(64),
              text: z.string().trim().min(1).max(600),
              kind: z.enum(["object", "inference", "unknown"]),
              sourceAliases: z.array(aliasSchema).max(4).optional(),
            }),
          )
          .max(6),
      }),
    )
    .min(2)
    .max(4),
});

export type ComparisonObjectInput = z.infer<
  typeof comparisonObjectInputSchema
>;
export type ComparisonHttpRequest = z.infer<
  typeof comparisonHttpRequestSchema
>;
export type ComparisonDraft = z.infer<typeof comparisonDraftSchema>;

export interface ComparisonSource {
  objectId: string;
  revision: string;
  title: string;
}

export interface ComparisonCell {
  dimensionKey: string;
  text: string;
  kind: "object" | "inference" | "unknown";
  sources: ComparisonSource[];
}

export interface ComparisonRow {
  objectId: string;
  type: z.infer<typeof knowledgeTypeSchema>;
  title: string;
  cells: ComparisonCell[];
}

export interface ComparisonResult {
  summary: string;
  dimensions: Array<{ key: string; label: string }>;
  rows: ComparisonRow[];
}
