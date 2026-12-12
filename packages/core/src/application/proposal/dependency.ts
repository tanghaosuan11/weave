import type { AIProposalDraft, AIProposalOperation } from "../../contracts/schemas/proposal.js";

export interface ProposalDependencyGraph {
  dependencies: Array<{ operationId: string; dependsOn: string[] }>;
}

export function buildProposalDependencyGraph(
  draft: AIProposalDraft,
): ProposalDependencyGraph {
  const createObjectByRef = new Map<string, string>();
  const createSectionByRef = new Map<string, string>();

  for (const op of draft.operations) {
    if (op.type === "create_object") {
      createObjectByRef.set(op.ref, op.opId);
    }
    if (op.type === "create_section") {
      createSectionByRef.set(op.ref, op.opId);
    }
  }

  const dependencies: ProposalDependencyGraph["dependencies"] = [];

  for (const op of draft.operations) {
    const dependsOn: string[] = [];
    if (op.type === "create_relation") {
      for (const ref of [op.source, op.target]) {
        if (ref.kind === "new") {
          const dep = createObjectByRef.get(ref.ref);
          if (dep) dependsOn.push(dep);
        }
      }
    }
    if (op.type === "place_object") {
      if (op.object.kind === "new") {
        const dep = createObjectByRef.get(op.object.ref);
        if (dep) dependsOn.push(dep);
      }
      if (op.section?.kind === "new") {
        const dep = createSectionByRef.get(op.section.ref);
        if (dep) dependsOn.push(dep);
      }
    }
    dependencies.push({
      operationId: op.opId,
      dependsOn: [...new Set(dependsOn)],
    });
  }

  return { dependencies };
}

export function expandDependencyClosure(
  draft: AIProposalDraft,
  selectedOpIds: string[],
): string[] {
  const graph = buildProposalDependencyGraph(draft);
  const depMap = new Map(
    graph.dependencies.map((d) => [d.operationId, d.dependsOn]),
  );
  const result = new Set(selectedOpIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const opId of [...result]) {
      for (const dep of depMap.get(opId) ?? []) {
        if (!result.has(dep)) {
          result.add(dep);
          changed = true;
        }
      }
    }
  }
  // Preserve draft order
  return draft.operations
    .map((op) => op.opId)
    .filter((id) => result.has(id));
}

export function getOperation(
  draft: AIProposalDraft,
  opId: string,
): AIProposalOperation | undefined {
  return draft.operations.find((op) => op.opId === opId);
}
