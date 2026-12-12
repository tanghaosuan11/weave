import {
  objectExtractionSchema,
  objectUpdateExtractionSchema,
  relationExtractionSchema,
  type ObjectExtraction,
  type ObjectExtractionHttpRequest,
  type ObjectUpdateExtraction,
  type ObjectUpdateExtractionHttpRequest,
  type RelationExtraction,
  type RelationExtractionHttpRequest,
} from "@thinking/core";

export async function requestObjectExtraction(
  request: ObjectExtractionHttpRequest,
  signal?: AbortSignal,
): Promise<ObjectExtraction> {
  return requestExtraction(
    "/api/v1/ai/extract",
    request,
    objectExtractionSchema,
    "extraction",
    signal,
  );
}

export async function requestRelationExtraction(
  request: RelationExtractionHttpRequest,
  signal?: AbortSignal,
): Promise<RelationExtraction> {
  return requestExtraction(
    "/api/v1/ai/extract/relations",
    request,
    relationExtractionSchema,
    "relation extraction",
    signal,
  );
}

export async function requestObjectUpdateExtraction(
  request: ObjectUpdateExtractionHttpRequest,
  signal?: AbortSignal,
): Promise<ObjectUpdateExtraction> {
  return requestExtraction(
    "/api/v1/ai/extract/updates",
    request,
    objectUpdateExtractionSchema,
    "update extraction",
    signal,
  );
}

async function requestExtraction<T>(
  path: string,
  request: unknown,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  label: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(request),
    signal,
  });
  const data = (await response.json().catch(() => null)) as
    | { extraction?: unknown; message?: string }
    | null;
  if (!response.ok) {
    throw new Error(
      data?.message || `${label} request failed (${response.status})`,
    );
  }
  const parsed = schema.safeParse(data?.extraction);
  if (!parsed.success) {
    throw new Error(`Invalid ${label} response`);
  }
  return parsed.data;
}
