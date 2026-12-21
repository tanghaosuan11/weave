import {
  resolveBranchPath,
  type BoardSnapshot,
  type Discussion,
  type DiscussionBranchStatus,
  type KnowledgeObjectType,
} from "@thinking/core";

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
  type: KnowledgeObjectType;
  placementId: string | null;
  discussions: Discussion[];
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
        a.placement.y - b.placement.y ||
        a.placement.x - b.placement.x ||
        a.object.title.localeCompare(b.object.title),
    )
    .map((item) => ({
      objectId: item.object.id,
      title: item.object.title,
      type: item.object.type,
      placementId: item.placement.id,
      discussions: [...(discussionsByAnchor.get(item.object.id) ?? [])].sort(
        (a, b) =>
          b.updatedAt - a.updatedAt || a.title.localeCompare(b.title),
      ),
    }));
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
}): string {
  const { snapshot, discussions, labels } = input;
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
  const rootIds = sortObjectIds(
    snapshot.placements
      .map((item) => item.object.id)
      .filter((id) => !parentByChild.has(id)),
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
    lines.push(
      `${indent}${listMarker}${labels.discussion}: **${inlineText(discussion.title)}** (${status})`,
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
    }
    const overview = discussion.summary?.overview.trim();
    if (overview) {
      lines.push(`${detailIndent}- ${labels.summary}: ${inlineText(overview)}`);
    }
    lines.push(
      `${detailIndent}- ${labels.discussionId}: \`${discussion.id}\``,
    );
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
    lines.push(
      `${indent}- **${inlineText(item.object.title)}** · ${inlineText(typeLabel)}`,
    );
    const body = inlineText(item.object.body.text, 240);
    if (body) {
      lines.push(`${indent}  - ${labels.body}: ${body}`);
    }
    for (const discussion of discussionsByAnchor.get(objectId) ?? []) {
      renderDiscussion(discussion, `${indent}  `, "- ");
    }
    for (const childId of sortObjectIds(childrenByParent.get(objectId) ?? [])) {
      renderCard(childId, depth + 1);
    }
  };
  for (const rootId of rootIds) renderCard(rootId, 0);
  // Safety net for part_of cycles: render every remaining card as a root.
  for (const objectId of sortObjectIds(
    snapshot.placements.map((item) => item.object.id),
  )) {
    renderCard(objectId, 0);
  }

  const remaining = discussions
    .filter((discussion) => !renderedDiscussionIds.has(discussion.id))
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
