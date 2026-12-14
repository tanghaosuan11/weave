import type {
  KnowledgeObjectType,
  RelationExtraction,
} from "@thinking/core";

export type SuggestedRelation = RelationExtraction["relations"][number] & {
  selected: boolean;
};

interface CrystallizeItem {
  type: KnowledgeObjectType;
  title: string;
  body: string;
  sourceMessageIndexes: number[];
  selected: boolean;
}

/**
 * Convert the dialog's editable candidates and checked relation suggestions
 * into the extraction shape used by the proposal builder. Endpoint indexes
 * are remapped to the selected items only, and relations touching a
 * deselected item are dropped rather than guessed.
 */
export function buildCrystallizeExtraction(
  items: CrystallizeItem[],
  relations: SuggestedRelation[],
) {
  const selectedIndexByOriginal = new Map<number, number>();
  items.forEach((item, index) => {
    if (item.selected) {
      selectedIndexByOriginal.set(index, selectedIndexByOriginal.size);
    }
  });
  const selectedItems = items.filter((item) => item.selected);
  const chosenRelations = relations
    .filter((relation) => relation.selected)
    .flatMap((relation) => {
      const remap = (endpoint: SuggestedRelation["source"]) => {
        if (endpoint.kind === "existing") {
          return { endpoint, originalIndex: null };
        }
        const index = selectedIndexByOriginal.get(endpoint.index);
        return index === undefined
          ? null
          : {
              endpoint: { kind: "extracted" as const, index },
              originalIndex: endpoint.index,
            };
      };
      const sourceInfo = remap(relation.source);
      const targetInfo = remap(relation.target);
      if (!sourceInfo || !targetInfo) return [];
      const source = sourceInfo.endpoint;
      const target = targetInfo.endpoint;
      if (source.kind === "existing" && target.kind === "existing") {
        return [];
      }
      const directSources = [
        ...(sourceInfo.originalIndex !== null
          ? (items[sourceInfo.originalIndex]?.sourceMessageIndexes ?? [])
          : []),
        ...(targetInfo.originalIndex !== null
          ? (items[targetInfo.originalIndex]?.sourceMessageIndexes ?? [])
          : []),
      ];
      const sourceMessageIndexes = [
        ...new Set(
          directSources.length > 0
            ? directSources
            : selectedItems.flatMap((item) => item.sourceMessageIndexes),
        ),
      ].slice(0, 20);
      if (sourceMessageIndexes.length === 0) return [];
      return [
        {
          source,
          target,
          type: relation.type,
          sourceMessageIndexes,
          ...(relation.statement ? { statement: relation.statement } : {}),
        },
      ];
    });

  return {
    items: selectedItems.map((item) => ({
      type: item.type,
      title: item.title.trim(),
      body: item.body.trim(),
      sourceMessageIndexes: item.sourceMessageIndexes,
    })),
    relations: chosenRelations,
    openQuestions: [],
  };
}
