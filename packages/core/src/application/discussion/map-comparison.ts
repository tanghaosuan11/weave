import type {
  ComparisonDraft,
  ComparisonHttpRequest,
  ComparisonResult,
  ComparisonSource,
} from "../../contracts/schemas/comparison.js";

/**
 * Map alias-only model output back to real object ids and revisions.
 *
 * Missing dimensions become explicit unknown cells. A cell claiming direct
 * object support without a valid alias degrades to unknown instead of
 * attaching the wrong card.
 */
export function mapComparisonDraft(
  draft: ComparisonDraft,
  request: ComparisonHttpRequest,
): ComparisonResult {
  const byAlias = new Map(
    request.objects.map((object) => [object.alias, object]),
  );
  const dimensions: ComparisonResult["dimensions"] = [];
  const seenDimensionKeys = new Set<string>();
  for (const dimension of draft.dimensions) {
    if (seenDimensionKeys.has(dimension.key)) continue;
    seenDimensionKeys.add(dimension.key);
    dimensions.push(dimension);
  }

  const rowsByAlias = new Map<string, ComparisonResult["rows"][number]>();
  for (const row of draft.rows) {
    if (rowsByAlias.has(row.alias)) continue;
    const object = byAlias.get(row.alias);
    if (!object) continue;

    const cells: ComparisonResult["rows"][number]["cells"] = [];
    for (const dimension of dimensions) {
      const cell = row.cells.find(
        (candidate) => candidate.dimensionKey === dimension.key,
      );
      if (!cell) {
        cells.push({
          dimensionKey: dimension.key,
          text: "Unknown",
          kind: "unknown",
          sources: [],
        });
        continue;
      }
      const sources = uniqueSources(
        (cell.sourceAliases ?? [])
          .map((alias) => byAlias.get(alias))
          .filter((item): item is NonNullable<typeof item> => Boolean(item))
          .map((item) => ({
            objectId: item.objectId,
            revision: item.revision,
            title: item.title,
          })),
      );
      const kind =
        cell.kind === "object" && sources.length === 0
          ? "unknown"
          : cell.kind;
      cells.push({
        dimensionKey: dimension.key,
        text: cell.text,
        kind,
        sources: kind === "unknown" ? [] : sources,
      });
    }
    rowsByAlias.set(row.alias, {
      objectId: object.objectId,
      type: object.type,
      title: object.title,
      cells,
    });
  }

  const rows: ComparisonResult["rows"] = request.objects.map((object) => {
    const mapped = rowsByAlias.get(object.alias);
    if (mapped) return mapped;
    return {
      objectId: object.objectId,
      type: object.type,
      title: object.title,
      cells: dimensions.map((dimension) => ({
        dimensionKey: dimension.key,
        text: "Unknown",
        kind: "unknown" as const,
        sources: [],
      })),
    };
  });

  return {
    summary: draft.summary,
    dimensions,
    rows,
  };
}

function uniqueSources(sources: ComparisonSource[]): ComparisonSource[] {
  const seen = new Set<string>();
  return sources.filter((source) => {
    if (seen.has(source.objectId)) return false;
    seen.add(source.objectId);
    return true;
  });
}
