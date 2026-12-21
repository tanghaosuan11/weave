import {
  resolveBranchPath,
  resolveObjectDetails,
  type BoardSnapshot,
  type Discussion,
  type DiscussionBranchStatus,
  type KnowledgeObjectType,
} from "@thinking/core";
import {
  extractIndicatorHint,
  extractProbabilityHint,
  extractStopLineHint,
  shortLabel,
} from "../knowledge/card-summary";

export interface DiscussionTreeRow {
  discussion: Discussion;
  depth: number;
  childCount: number;
}

/**
 * Flatten branch discussions into a stable tree order for the discussion
 * picker. Roots keep the newest-first board order; children stay under their
 * parent. Cyclic or orphaned parent links fall back to root rows.
 */
export function buildDiscussionTreeRows(
  discussions: Discussion[],
): DiscussionTreeRow[] {
  const byId = new Map(discussions.map((discussion) => [discussion.id, discussion]));
  const childrenByParent = new Map<string, Discussion[]>();
  for (const discussion of discussions) {
    const parentId = discussion.branch?.parentDiscussionId;
    if (!parentId || parentId === discussion.id || !byId.has(parentId)) {
      continue;
    }
    const children = childrenByParent.get(parentId) ?? [];
    children.push(discussion);
    childrenByParent.set(parentId, children);
  }
  const sortDiscussions = (items: Discussion[]) =>
    [...items].sort(
      (a, b) =>
        b.updatedAt - a.updatedAt || a.title.localeCompare(b.title),
    );
  for (const [parentId, children] of childrenByParent) {
    childrenByParent.set(parentId, sortDiscussions(children));
  }
  const roots = sortDiscussions(
    discussions.filter((discussion) => {
      const parentId = discussion.branch?.parentDiscussionId;
      return !parentId || parentId === discussion.id || !byId.has(parentId);
    }),
  );
  const rows: DiscussionTreeRow[] = [];
  const visited = new Set<string>();
  const visit = (discussion: Discussion, depth: number) => {
    if (visited.has(discussion.id)) return;
    visited.add(discussion.id);
    const children = (childrenByParent.get(discussion.id) ?? []).filter(
      (child) => !visited.has(child.id),
    );
    rows.push({
      discussion,
      depth,
      childCount: childrenByParent.get(discussion.id)?.length ?? 0,
    });
    for (const child of children) visit(child, depth + 1);
  };
  for (const root of roots) visit(root, 0);
  // Safety net for cycles: every discussion remains selectable.
  for (const discussion of sortDiscussions(discussions)) visit(discussion, 0);
  return rows;
}

export interface BranchOptionCard {
  objectId: string;
  title: string;
  shortLabel: string;
  type: KnowledgeObjectType;
  placementId: string | null;
  discussions: Discussion[];
  probabilityHint: string | null;
  indicatorHint: string | null;
  stopLineHint: string | null;
}

/**
 * List direct option cards under a parent node and the branch discussions
 * anchored on each card. Cards without a discussion stay visible so the
 * comparison view can offer "start discussion" for an existing option.
 */
export function buildOptionCardsForParent(input: {
  snapshot: BoardSnapshot | null;
  discussions: Discussion[];
  parentObjectId: string | null;
}): BranchOptionCard[] {
  const { snapshot, discussions, parentObjectId } = input;
  if (!snapshot || !parentObjectId) return [];
  const placementByObject = new Map(
    snapshot.placements.map((item) => [item.object.id, item]),
  );
  if (!placementByObject.has(parentObjectId)) return [];
  const path = resolveBranchPath({
    anchorObjectId: parentObjectId,
    availableObjectIds: placementByObject.keys(),
    relations: snapshot.relations,
  });
  const discussionsByAnchor = new Map<string, Discussion[]>();
  for (const discussion of discussions) {
    const anchorId = discussion.branch?.anchorObjectId;
    if (!anchorId) continue;
    const list = discussionsByAnchor.get(anchorId) ?? [];
    list.push(discussion);
    discussionsByAnchor.set(anchorId, list);
  }
  return path.childObjectIds
    .map((objectId) => placementByObject.get(objectId))
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort(
      (a, b) =>
        Number(a.placement.createdAt ?? 0) -
          Number(b.placement.createdAt ?? 0) ||
        a.placement.y - b.placement.y ||
        a.placement.x - b.placement.x ||
        a.object.title.localeCompare(b.object.title),
    )
    .map((item) => {
      const bodyText = item.object.body?.text ?? "";
      const details = resolveObjectDetails(
        item.object.type,
        item.object.details,
      );
      const verificationPlan =
        details.kind === "hypothesis" ? details.verificationPlan : undefined;
      return {
        objectId: item.object.id,
        title: item.object.title,
        shortLabel: shortLabel(item.object.title),
        type: item.object.type,
        placementId: item.placement.id,
        discussions: [...(discussionsByAnchor.get(item.object.id) ?? [])].sort(
          (a, b) =>
            b.updatedAt - a.updatedAt || a.title.localeCompare(b.title),
        ),
        probabilityHint: extractProbabilityHint(bodyText),
        indicatorHint:
          extractIndicatorHint(bodyText) ??
          (verificationPlan?.measures?.length
            ? verificationPlan.measures.join(" · ")
            : null),
        stopLineHint:
          extractStopLineHint(bodyText) ??
          verificationPlan?.refuteCriteria ??
          null,
      };
    });
}

/** All cards in a branch subtree (root + recursive part_of descendants). */
export function resolveBranchSubtreeObjectIds(input: {
  snapshot: BoardSnapshot;
  rootObjectId: string;
}): string[] {
  const { snapshot, rootObjectId } = input;
  const available = new Set(
    snapshot.placements.map((item) => item.object.id),
  );
  if (!available.has(rootObjectId)) return [];
  const childrenByParent = new Map<string, string[]>();
  for (const relation of snapshot.relations) {
    if (relation.type !== "part_of") continue;
    if (
      relation.sourceObjectId === relation.targetObjectId ||
      !available.has(relation.sourceObjectId) ||
      !available.has(relation.targetObjectId)
    ) {
      continue;
    }
    const children = childrenByParent.get(relation.targetObjectId) ?? [];
    if (!children.includes(relation.sourceObjectId)) {
      children.push(relation.sourceObjectId);
    }
    childrenByParent.set(relation.targetObjectId, children);
  }
  const result: string[] = [];
  const visited = new Set<string>();
  const visit = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    result.push(id);
    for (const childId of childrenByParent.get(id) ?? []) visit(childId);
  };
  visit(rootObjectId);
  return result;
}

/** Best available one-line summary for branch comparison. */
export function branchDiscussionSnippet(discussion: Discussion): string {
  if (
    discussion.branch?.status === "backtracked" &&
    discussion.branch.backtrackReason?.trim()
  ) {
    return discussion.branch.backtrackReason.trim();
  }
  if (
    discussion.branch?.status === "concluded" &&
    discussion.branch.conclusionSummary?.trim()
  ) {
    return discussion.branch.conclusionSummary.trim();
  }
  const summary = discussion.summary;
  if (summary?.overview.trim()) return summary.overview.trim();
  for (const claims of [
    summary?.aiSuggested,
    summary?.userAsserted,
    summary?.unresolved,
  ]) {
    for (const claim of claims ?? []) {
      if (claim.text.trim()) return claim.text.trim();
    }
  }
  return "";
}

export interface BranchTreeExportLabels {
  heading: string;
  active: string;
  backtracked: string;
  concluded: string;
  conclusion: string;
  backtrackReason: string;
  summary: string;
  body: string;
  discussion: string;
  discussionId: string;
  otherDiscussions: string;
  evidenceHeading: string;
  supports: string;
  contradicts: string;
  probability?: string;
  indicators?: string;
  stopLine?: string;
  sources?: string;
  sourceMessages?: string;
  typeLabel?: (type: KnowledgeObjectType) => string;
}

function inlineText(value: string, max = Number.POSITIVE_INFINITY): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, max)}…`;
}

function exportStatusLabel(
  status: DiscussionBranchStatus,
  labels: BranchTreeExportLabels,
): string {
  if (status === "backtracked") return labels.backtracked;
  if (status === "concluded") return labels.concluded;
  return labels.active;
}

/**
 * Render the board's card tree with anchored branch discussions, conclusions,
 * backtrack reasons, and discussion memory as a portable Markdown outline.
 */
export function buildBranchTreeMarkdown(input: {
  snapshot: BoardSnapshot;
  discussions: Discussion[];
  title?: string;
  labels: BranchTreeExportLabels;
  mode?: "brief" | "full";
  scopeRootObjectId?: string;
}): string {
  const { snapshot, discussions, labels } = input;
  const brief = input.mode === "brief";
  const placementByObject = new Map(
    snapshot.placements.map((item) => [item.object.id, item]),
  );
  const childrenByParent = new Map<string, string[]>();
  const parentByChild = new Map<string, string>();
  for (const relation of snapshot.relations) {
    if (relation.type !== "part_of") continue;
    const child = relation.sourceObjectId;
    const parent = relation.targetObjectId;
    if (
      child === parent ||
      !placementByObject.has(child) ||
      !placementByObject.has(parent)
    ) {
      continue;
    }
    const children = childrenByParent.get(parent) ?? [];
    if (!children.includes(child)) children.push(child);
    childrenByParent.set(parent, children);
    if (!parentByChild.has(child)) parentByChild.set(child, parent);
  }
  const sortObjectIds = (ids: string[]) =>
    [...ids].sort((a, b) => {
      const pa = placementByObject.get(a)?.placement;
      const pb = placementByObject.get(b)?.placement;
      return (
        (pa?.y ?? 0) - (pb?.y ?? 0) ||
        (pa?.x ?? 0) - (pb?.x ?? 0) ||
        (placementByObject.get(a)?.object.title ?? "").localeCompare(
          placementByObject.get(b)?.object.title ?? "",
        )
      );
    });
  const supportsBySource = new Map<string, string[]>();
  const contradictsBySource = new Map<string, string[]>();
  for (const relation of snapshot.relations) {
    if (
      relation.type !== "supports" &&
      relation.type !== "contradicts"
    ) {
      continue;
    }
    if (
      !placementByObject.has(relation.sourceObjectId) ||
      !placementByObject.has(relation.targetObjectId)
    ) {
      continue;
    }
    const map =
      relation.type === "supports"
        ? supportsBySource
        : contradictsBySource;
    const targets = map.get(relation.sourceObjectId) ?? [];
    if (!targets.includes(relation.targetObjectId)) {
      targets.push(relation.targetObjectId);
    }
    map.set(relation.sourceObjectId, targets);
  }
  const isEvidenceId = (objectId: string) =>
    placementByObject.get(objectId)?.object.type === "evidence";
  const boardObjectIds = snapshot.placements.map((item) => item.object.id);
  const scopeRoot =
    input.scopeRootObjectId &&
    placementByObject.has(input.scopeRootObjectId)
      ? input.scopeRootObjectId
      : null;
  let scopedObjectIds: Set<string> | null = null;
  if (scopeRoot) {
    scopedObjectIds = new Set<string>();
    const visit = (id: string) => {
      if (scopedObjectIds!.has(id)) return;
      scopedObjectIds!.add(id);
      for (const childId of childrenByParent.get(id) ?? []) visit(childId);
    };
    visit(scopeRoot);
  }
  const allObjectIds = scopedObjectIds
    ? boardObjectIds.filter((id) => scopedObjectIds!.has(id))
    : boardObjectIds;
  const rootIds = scopeRoot
    ? [scopeRoot]
    : sortObjectIds(
        allObjectIds.filter((id) => {
          if (parentByChild.has(id)) return false;
          return (
            !isEvidenceId(id) ||
            (childrenByParent.get(id)?.length ?? 0) > 0
          );
        }),
      );
  const discussionsByAnchor = new Map<string, Discussion[]>();
  for (const discussion of discussions) {
    const anchorId = discussion.branch?.anchorObjectId;
    if (!anchorId) continue;
    const list = discussionsByAnchor.get(anchorId) ?? [];
    list.push(discussion);
    discussionsByAnchor.set(anchorId, list);
  }
  for (const [anchorId, list] of discussionsByAnchor) {
    discussionsByAnchor.set(
      anchorId,
      [...list].sort(
        (a, b) =>
          b.updatedAt - a.updatedAt || a.title.localeCompare(b.title),
      ),
    );
  }

  const counts: Record<DiscussionBranchStatus, number> = {
    active: 0,
    backtracked: 0,
    concluded: 0,
  };
  for (const discussion of discussions) {
    if (discussion.branch) counts[discussion.branch.status] += 1;
  }
  const title =
    input.title?.trim() ||
    snapshot.board?.title?.trim() ||
    labels.heading;
  const lines: string[] = [
    `# ${inlineText(title)}`,
    "",
    `> ${labels.active}: ${counts.active} · ${labels.backtracked}: ${counts.backtracked} · ${labels.concluded}: ${counts.concluded}`,
    "",
  ];
  const renderedDiscussionIds = new Set<string>();
  const renderDiscussion = (
    discussion: Discussion,
    indent: string,
    listMarker: string,
  ) => {
    renderedDiscussionIds.add(discussion.id);
    const status = exportStatusLabel(
      discussion.branch?.status ?? "active",
      labels,
    );
    const discussionTitle = brief
      ? shortLabel(discussion.title, 28)
      : inlineText(discussion.title);
    lines.push(
      `${indent}${listMarker}${labels.discussion}: **${discussionTitle}** (${status})`,
    );
    const detailIndent = `${indent}  `;
    if (discussion.branch?.status === "backtracked") {
      const reason = discussion.branch.backtrackReason?.trim();
      if (reason) {
        lines.push(
          `${detailIndent}- ${labels.backtrackReason}: ${inlineText(reason)}`,
        );
      }
    }
    if (discussion.branch?.status === "concluded") {
      const conclusion = discussion.branch.conclusionSummary?.trim();
      if (conclusion) {
        lines.push(
          `${detailIndent}- ${labels.conclusion}: ${inlineText(conclusion)}`,
        );
      }
      const sourceObjects =
        discussion.branch.conclusionSourceObjectIds ?? [];
      if (sourceObjects.length > 0 && labels.sources) {
        const titles = sourceObjects
          .map((id) => placementByObject.get(id)?.object.title)
          .filter((title): title is string => Boolean(title))
          .map((title) =>
            brief ? shortLabel(title, 26) : inlineText(title),
          );
        if (titles.length > 0) {
          lines.push(
            `${detailIndent}- ${labels.sources}: ${titles.join("; ")}`,
          );
        }
      }
      const sourceMessages =
        discussion.branch.conclusionSourceMessageIds ?? [];
      if (
        !brief &&
        sourceMessages.length > 0 &&
        labels.sourceMessages
      ) {
        lines.push(
          `${detailIndent}- ${labels.sourceMessages}: ${sourceMessages.join(", ")}`,
        );
      }
    }
    if (!brief) {
      const overview = discussion.summary?.overview.trim();
      if (overview) {
        lines.push(
          `${detailIndent}- ${labels.summary}: ${inlineText(overview)}`,
        );
      }
      lines.push(
        `${detailIndent}- ${labels.discussionId}: \`${discussion.id}\``,
      );
    }
  };
  const visited = new Set<string>();
  const renderCard = (objectId: string, depth: number) => {
    if (visited.has(objectId)) return;
    visited.add(objectId);
    const item = placementByObject.get(objectId);
    if (!item) return;
    const indent = "  ".repeat(depth);
    const typeLabel = labels.typeLabel
      ? labels.typeLabel(item.object.type)
      : item.object.type;
    const cardTitle = brief
      ? shortLabel(item.object.title, 30)
      : inlineText(item.object.title);
    lines.push(
      `${indent}- **${cardTitle}** · ${inlineText(typeLabel)}`,
    );
    if (!brief) {
      const body = inlineText(item.object.body.text, 240);
      if (body) {
        lines.push(`${indent}  - ${labels.body}: ${body}`);
      }
    } else {
      const bodyText = item.object.body.text;
      const details = resolveObjectDetails(
        item.object.type,
        item.object.details,
      );
      const plan =
        details.kind === "hypothesis" ? details.verificationPlan : undefined;
      const probability = extractProbabilityHint(bodyText);
      const indicators =
        extractIndicatorHint(bodyText) ??
        (plan?.measures?.length ? plan.measures.join(" · ") : null);
      const stopLine =
        extractStopLineHint(bodyText) ?? plan?.refuteCriteria ?? null;
      if (probability && labels.probability) {
        lines.push(`${indent}  - ${labels.probability}: ${probability}`);
      }
      if (indicators && labels.indicators) {
        lines.push(`${indent}  - ${labels.indicators}: ${inlineText(indicators)}`);
      }
      if (stopLine && labels.stopLine) {
        lines.push(`${indent}  - ${labels.stopLine}: ${inlineText(stopLine)}`);
      }
    }
    for (const discussion of discussionsByAnchor.get(objectId) ?? []) {
      renderDiscussion(discussion, `${indent}  `, "- ");
    }
    for (const childId of sortObjectIds(childrenByParent.get(objectId) ?? [])) {
      renderCard(childId, depth + 1);
    }
  };
  for (const rootId of rootIds) renderCard(rootId, 0);
  // Safety net for part_of cycles: render every remaining non-evidence card as
  // a root. Evidence cards are grouped in their own section below so they do
  // not appear before the exploration tree.
  for (const objectId of sortObjectIds(allObjectIds)) {
    if (!isEvidenceId(objectId)) renderCard(objectId, 0);
  }

  const evidenceIds = sortObjectIds(
    boardObjectIds.filter((id) => {
      if (!isEvidenceId(id)) return false;
      if (!scopedObjectIds) return true;
      return (
        (supportsBySource.get(id) ?? []).some((target) =>
          scopedObjectIds!.has(target),
        ) ||
        (contradictsBySource.get(id) ?? []).some((target) =>
          scopedObjectIds!.has(target),
        )
      );
    }),
  );
  if (evidenceIds.length > 0) {
    lines.push("", `## ${labels.evidenceHeading}`, "");
    for (const objectId of evidenceIds) {
      if (visited.has(objectId)) continue;
      visited.add(objectId);
      const item = placementByObject.get(objectId);
      if (!item) continue;
      const typeLabel = labels.typeLabel
        ? labels.typeLabel(item.object.type)
        : item.object.type;
      const evidenceTitle = brief
        ? shortLabel(item.object.title, 32)
        : inlineText(item.object.title);
      lines.push(
        `- **${evidenceTitle}** · ${inlineText(typeLabel)}`,
      );
      if (!brief) {
        const body = inlineText(item.object.body.text, 240);
        if (body) lines.push(`  - ${labels.body}: ${body}`);
      }
      const targetTitle = (id: string) => {
        const title = placementByObject.get(id)?.object.title;
        if (!title) return null;
        return brief ? shortLabel(title, 26) : inlineText(title);
      };
      const supports = (supportsBySource.get(objectId) ?? [])
        .map(targetTitle)
        .filter((title): title is string => Boolean(title));
      if (supports.length > 0) {
        lines.push(`  - ${labels.supports}: ${supports.join("; ")}`);
      }
      const contradicts = (contradictsBySource.get(objectId) ?? [])
        .map(targetTitle)
        .filter((title): title is string => Boolean(title));
      if (contradicts.length > 0) {
        lines.push(`  - ${labels.contradicts}: ${contradicts.join("; ")}`);
      }
      for (const discussion of discussionsByAnchor.get(objectId) ?? []) {
        renderDiscussion(discussion, "  ", "- ");
      }
    }
  }

  const remaining = discussions
    .filter((discussion) => {
      if (renderedDiscussionIds.has(discussion.id)) return false;
      if (!scopedObjectIds) return true;
      const anchorId = discussion.branch?.anchorObjectId;
      return Boolean(anchorId && scopedObjectIds.has(anchorId));
    })
    .sort(
      (a, b) =>
        b.updatedAt - a.updatedAt || a.title.localeCompare(b.title),
    );
  if (remaining.length > 0) {
    lines.push("", `## ${labels.otherDiscussions}`, "");
    for (const discussion of remaining) {
      renderDiscussion(discussion, "", "- ");
    }
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

/** Parent/child discussion links for the active branch. */
export function resolveBranchDiscussionNeighbors(input: {
  discussions: Discussion[];
  activeDiscussion: Discussion | null;
  parentObjectId: string | null;
  childObjectIds: string[];
}): {
  parentDiscussion: Discussion | null;
  childDiscussions: Discussion[];
} {
  const { discussions, activeDiscussion, parentObjectId, childObjectIds } =
    input;
  if (!activeDiscussion?.branch) {
    return { parentDiscussion: null, childDiscussions: [] };
  }
  const parentId = activeDiscussion.branch.parentDiscussionId;
  const parentDiscussion =
    (parentId
      ? discussions.find((discussion) => discussion.id === parentId)
      : undefined) ??
    (parentObjectId
      ? discussions.find(
          (discussion) =>
            discussion.branch?.anchorObjectId === parentObjectId &&
            discussion.id !== activeDiscussion.id,
        )
      : undefined) ??
    null;
  const childSet = new Set(childObjectIds);
  const childDiscussions = discussions
    .filter(
      (discussion) =>
        discussion.id !== activeDiscussion.id &&
        discussion.branch?.anchorObjectId !== undefined &&
        childSet.has(discussion.branch.anchorObjectId),
    )
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return { parentDiscussion, childDiscussions };
}
