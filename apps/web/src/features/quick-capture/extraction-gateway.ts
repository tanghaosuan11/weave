import {
  objectExtractionSchema,
  type ObjectExtraction,
  type ObjectExtractionHttpRequest,
} from "@thinking/core";

export async function requestObjectExtraction(
  request: ObjectExtractionHttpRequest,
  signal?: AbortSignal,
): Promise<ObjectExtraction> {
  const response = await fetch("/api/v1/ai/extract", {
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
      data?.message || `Extraction request failed (${response.status})`,
    );
  }
  const parsed = objectExtractionSchema.safeParse(data?.extraction);
  if (!parsed.success) {
    throw new Error("Invalid extraction response");
  }
  return parsed.data;
}
