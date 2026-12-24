import { useEffect, useMemo, useRef, useState } from "react";
import type {
  BoardSnapshot,
  Discussion,
  DiscussionBranchStatus,
  KnowledgeObjectType,
} from "@thinking/core";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Filter,
  List,
  Search,
} from "lucide-react";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n, type TFunction } from "../../i18n";
import { useRemoteQuery } from "../../hooks/use-remote-list";
import { api } from "../../infrastructure/http/api";
import { useBoardSnapshot } from "./hooks/use-board-snapshot";
import { resolveBranchSubtreeObjectIds } from "../discussion/branch-tree";
import { shortLabel } from "../knowledge/card-summary";
import {
  OBJECT_TYPES,
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../knowledge/object-type-meta";
import { cn } from "@/lib/utils";

const MODE_STORAGE_KEY = "weave.card-navigator.mode";

function loadNavigatorMode(): NavigatorMode {
  try {
    const raw = window.localStorage.getItem(MODE_STORAGE_KEY);
    if (raw === "sections" || raw === "tree" || raw === "types") return raw;
  } catch {
    // Best-effort preference.
  }
  return "sections";
}

function saveNavigatorMode(mode: NavigatorMode) {
  try {
    window.localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // Best-effort preference.
  }
}

type PlacementItem = BoardSnapshot["placements"][number];
type NavigatorMode = "sections" | "tree" | "types";

interface NavGroup {
  key: string;
  kind: "section" | "branch" | "free" | "type" | "other";
  title: string;
  color?: string | null;
  /** For branch groups, the branch question card itself is the header. */
  placement?: PlacementItem;
  items: PlacementItem[];
  /** Nested part_of child branches (multi-level tree navigation). */
  children?: NavGroup[];
}

interface NavigatorModel {
  mode: NavigatorMode;
  rootItems: PlacementItem[];
  groups: NavGroup[];
}

const TYPE_RANK: Record<KnowledgeObjectType, number> = {
  question: 0,
  evidence: 1,
  fact: 2,
  hypothesis: 3,
  claim: 4,
  counterargument: 5,
  conclusion: 6,
  note: 7,
};

function sortPlacements(items: PlacementItem[]): PlacementItem[] {
  return [...items].sort(
    (a, b) =>
      TYPE_RANK[a.object.type] - TYPE_RANK[b.object.type] ||
      a.placement.y - b.placement.y ||
      a.placement.x - b.placement.x ||
      a.object.title.localeCompare(b.object.title),
  );
}

function buildSectionModel(
  snapshot: BoardSnapshot,
  t: TFunction,
): NavigatorModel | null {
  if (snapshot.sections.length === 0) return null;
  const sectionIds = new Set(snapshot.sections.map((section) => section.id));
  const orderedSections = [...snapshot.sections].sort(
    (a, b) =>
      a.y - b.y ||
      a.x - b.x ||
      a.title.localeCompare(b.title),
  );
  const groups: NavGroup[] = [];
  for (const section of orderedSections) {
    const items = sortPlacements(
      snapshot.placements.filter(
        (item) => item.placement.sectionId === section.id,
      ),
    );
    if (items.length > 0) {
      groups.push({
        key: `section:${section.id}`,
        kind: "section",
        title: section.title,
        color: section.color,
        items,
      });
    }
  }
  const freeItems = sortPlacements(
    snapshot.placements.filter(
      (item) =>
        !item.placement.sectionId ||
        !sectionIds.has(item.placement.sectionId),
    ),
  );
  if (freeItems.length > 0) {
    groups.push({
      key: "__free__",
      kind: "free",
      title: t("cardNavigator.freeCards"),
      items: freeItems,
    });
  }
  return { mode: "sections", rootItems: [], groups };
}

function buildTreeModel(
  snapshot: BoardSnapshot,
  t: TFunction,
): NavigatorModel | null {
  const byObjectId = new Map(
    snapshot.placements.map((item) => [item.object.id, item]),
  );
  const partOf = snapshot.relations.filter(
    (relation) =>
      relation.type === "part_of" &&
      byObjectId.has(relation.sourceObjectId) &&
      byObjectId.has(relation.targetObjectId),
  );
  if (partOf.length === 0) return null;

  const childrenByParent = new Map<string, string[]>();
  const parentByChild = new Map<string, string>();
  for (const relation of partOf) {
    if (!childrenByParent.has(relation.targetObjectId)) {
      childrenByParent.set(relation.targetObjectId, []);
    }
    const children = childrenByParent.get(relation.targetObjectId)!;
    if (!children.includes(relation.sourceObjectId)) {
      children.push(relation.sourceObjectId);
    }
    parentByChild.set(relation.sourceObjectId, relation.targetObjectId);
  }
  const rootIds = [...childrenByParent.keys()].filter(
    (id) => !parentByChild.has(id),
  );
  if (rootIds.length === 0) return null;
  const rootItems = rootIds
    .map((id) => byObjectId.get(id))
    .filter((item): item is PlacementItem => Boolean(item))
    .sort((a, b) => a.object.title.localeCompare(b.object.title));
  const topBranchIds = rootIds.flatMap(
    (rootId) => childrenByParent.get(rootId) ?? [],
  );
  if (topBranchIds.length === 0) return null;

  const adjacency = new Map<string, Set<string>>();
  const addNeighbor = (a: string, b: string) => {
    if (!adjacency.has(a)) adjacency.set(a, new Set());
    adjacency.get(a)!.add(b);
  };
  for (const relation of snapshot.relations) {
    if (relation.type === "part_of") continue;
    if (
      !byObjectId.has(relation.sourceObjectId) ||
      !byObjectId.has(relation.targetObjectId)
    ) {
      continue;
    }
    addNeighbor(relation.sourceObjectId, relation.targetObjectId);
    addNeighbor(relation.targetObjectId, relation.sourceObjectId);
  }

  // All part_of tree nodes are assigned before direct-neighbor items so a
  // tree node cannot be duplicated as another branch's item.
  const assigned = new Set<string>(rootIds);
  const markTree = (id: string) => {
    if (assigned.has(id)) return;
    assigned.add(id);
    for (const childId of childrenByParent.get(id) ?? []) markTree(childId);
  };
  for (const branchId of topBranchIds) markTree(branchId);

  const buildGroup = (placement: PlacementItem): NavGroup => {
    const childIds = (childrenByParent.get(placement.object.id) ?? [])
      .map((id) => byObjectId.get(id))
      .filter((item): item is PlacementItem => Boolean(item))
      .sort(
        (a, b) =>
          Number(a.placement.createdAt ?? 0) -
            Number(b.placement.createdAt ?? 0) ||
          a.object.title.localeCompare(b.object.title) ||
          a.placement.y - b.placement.y,
      );
    const childGroups = childIds.map(buildGroup);
    const neighborIds = [...(adjacency.get(placement.object.id) ?? [])]
      .filter((id) => !assigned.has(id))
      .map((id) => byObjectId.get(id))
      .filter((item): item is PlacementItem => Boolean(item));
    const items = sortPlacements(neighborIds);
    for (const item of items) assigned.add(item.object.id);
    return {
      key: `branch:${placement.object.id}`,
      kind: "branch",
      title: placement.object.title || placement.object.title,
      placement,
      items,
      ...(childGroups.length > 0 ? { children: childGroups } : {}),
    };
  };

  const sortedTop = topBranchIds
    .map((id) => byObjectId.get(id))
    .filter((item): item is PlacementItem => Boolean(item))
    .sort((a, b) => a.object.title.localeCompare(b.object.title));
  const groups = sortedTop.map(buildGroup);
  const remaining = sortPlacements(
    snapshot.placements.filter((item) => !assigned.has(item.object.id)),
  );
  if (remaining.length > 0) {
    groups.push({
      key: "__other__",
      kind: "other",
      title: t("cardNavigator.otherCards"),
      items: remaining,
    });
  }
  return { mode: "tree", rootItems, groups };
}

function buildTypeModel(
  snapshot: BoardSnapshot,
  t: TFunction,
): NavigatorModel {
  const groups: NavGroup[] = [];
  for (const type of OBJECT_TYPES) {
    const items = sortPlacements(
      snapshot.placements.filter((item) => item.object.type === type),
    );
    if (items.length === 0) continue;
    groups.push({
      key: `type:${type}`,
      kind: "type",
      title: t(objectTypeLabelKey(type)),
      color: objectTypeAccent(type),
      items,
    });
  }
  return { mode: "types", rootItems: [], groups };
}

function buildNavigatorModel(
  snapshot: BoardSnapshot,
  t: TFunction,
  mode: NavigatorMode,
): NavigatorModel {
  if (mode === "sections") {
    return (
      buildSectionModel(snapshot, t) ??
      buildTreeModel(snapshot, t) ??
      buildTypeModel(snapshot, t)
    );
  }
  if (mode === "tree") {
    return buildTreeModel(snapshot, t) ?? buildTypeModel(snapshot, t);
  }
  return buildTypeModel(snapshot, t);
}

export function CardNavigator({ className }: { className?: string }) {
  const { t } = useI18n();
  const boardId = useCanvasUI((s) => s.activeBoardId);
  const { snapshot } = useBoardSnapshot(boardId);
  const discussions = useRemoteQuery<Discussion[]>(
    boardId,
    () => api.listDiscussions(boardId!),
    [],
  );
  const selectedPlacementIds = useCanvasUI((s) => s.selectedPlacementIds);
  const setSelection = useCanvasUI((s) => s.setSelection);
  const requestFocusPlacements = useCanvasUI(
    (s) => s.requestFocusPlacements,
  );
  const requestFocusObjects = useCanvasUI((s) => s.requestFocusObjects);
  const setBranchSubtreeFilter = useCanvasUI(
    (s) => s.setBranchSubtreeFilter,
  );
  const [mode, setMode] = useState<NavigatorMode>(loadNavigatorMode);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | DiscussionBranchStatus | "undiscussed"
  >("all");
  const [collapsedOverrides, setCollapsedOverrides] = useState<
    Record<string, boolean>
  >({});
  const listRef = useRef<HTMLDivElement | null>(null);

  const model = useMemo(
    () => (snapshot ? buildNavigatorModel(snapshot, t, mode) : null),
    [snapshot, t, mode],
  );

  const branchInfoByObjectId = useMemo(() => {
    const priority: Record<DiscussionBranchStatus, number> = {
      active: 1,
      concluded: 2,
      backtracked: 3,
    };
    const map = new Map<
      string,
      { status: DiscussionBranchStatus; reason?: string; count: number }
    >();
    for (const discussion of discussions) {
      const branch = discussion.branch;
      if (!branch) continue;
      const existing = map.get(branch.anchorObjectId);
      if (!existing) {
        map.set(branch.anchorObjectId, {
          status: branch.status,
          reason: branch.backtrackReason,
          count: 1,
        });
      } else {
        map.set(branch.anchorObjectId, {
          status:
            priority[branch.status] > priority[existing.status]
              ? branch.status
              : existing.status,
          reason: branch.backtrackReason ?? existing.reason,
          count: existing.count + 1,
        });
      }
    }
    return map;
  }, [discussions]);

  const normalizedQuery = query.trim().toLowerCase();

  const visible = useMemo(() => {
    if (!model) return { rootItems: [], groups: [] };
    const q = normalizedQuery;
    const hasQuery = q.length > 0;
    const hasStatusFilter = statusFilter !== "all";
    const matchesStatus = (item: PlacementItem) => {
      if (statusFilter === "all") return true;
      const info = branchInfoByObjectId.get(item.object.id);
      if (statusFilter === "undiscussed") return !info;
      return info?.status === statusFilter;
    };
    const matchesItem = (item: PlacementItem) => {
      if (!matchesStatus(item)) return false;
      if (!hasQuery) return true;
      const title = (item.object.title || t("card.untitled")).toLowerCase();
      const typeLabel = t(objectTypeLabelKey(item.object.type)).toLowerCase();
      return title.includes(q) || typeLabel.includes(q);
    };
    const filterGroup = (
      group: NavGroup,
      inheritAll = false,
    ): NavGroup | null => {
      const headerMatchesQuery =
        hasQuery &&
        (group.title.toLowerCase().includes(q) ||
          (group.placement ? matchesItem(group.placement) : false));
      const headerMatchesStatus =
        !hasStatusFilter ||
        !group.placement ||
        matchesStatus(group.placement);
      const includeAll =
        inheritAll ||
        (!hasQuery && !hasStatusFilter) ||
        (headerMatchesQuery && headerMatchesStatus);
      const items = includeAll
        ? group.items
        : group.items.filter(matchesItem);
      const children = (group.children ?? [])
        .map((child) => filterGroup(child, includeAll))
        .filter((child): child is NavGroup => Boolean(child));
      const headerVisible =
        !hasStatusFilter && !hasQuery
          ? true
          : !hasStatusFilter
            ? headerMatchesQuery || items.length > 0 || children.length > 0
            : headerMatchesStatus
              ? true
              : items.length > 0 || children.length > 0;
      if (headerVisible || items.length > 0 || children.length > 0) {
        const { children: _children, ...rest } = group;
        return {
          ...rest,
          items,
          ...(children.length > 0 ? { children } : {}),
        };
      }
      return null;
    };
    const rootItems = model.rootItems.filter(matchesItem);
    const groups = model.groups
      .map((group) => filterGroup(group))
      .filter((group): group is NavGroup => Boolean(group));
    return { rootItems, groups };
  }, [model, normalizedQuery, statusFilter, branchInfoByObjectId, t]);

  const defaultBranchCollapsed =
    model?.mode === "tree" && model.groups.length > 2;

  function groupCollapsed(group: NavGroup): boolean {
    if (normalizedQuery || statusFilter !== "all") return false;
    const override = collapsedOverrides[group.key];
    if (override !== undefined) return override;
    if (group.kind !== "branch") return false;
    if ((group.children?.length ?? 0) > 0) return true;
    return defaultBranchCollapsed;
  }

  function flattenGroups(groups: NavGroup[]): NavGroup[] {
    return groups.flatMap((group) => [
      group,
      ...flattenGroups(group.children ?? []),
    ]);
  }

  function findGroupPath(
    groups: NavGroup[],
    targetId: string,
  ): NavGroup[] | null {
    for (const group of groups) {
      if (
        group.placement?.placement.id === targetId ||
        group.items.some((item) => item.placement.id === targetId)
      ) {
        return [group];
      }
      const childPath = group.children
        ? findGroupPath(group.children, targetId)
        : null;
      if (childPath) return [group, ...childPath];
    }
    return null;
  }

  const selectedId = selectedPlacementIds[0] ?? null;

  // Expand the group path containing the selected card and scroll it into view.
  useEffect(() => {
    if (!selectedId || !model) return;
    const path = findGroupPath(model.groups, selectedId);
    if (path) {
      const toExpand = path.filter((group) => groupCollapsed(group));
      if (toExpand.length > 0) {
        setCollapsedOverrides((current) => {
          const next = { ...current };
          for (const group of toExpand) next[group.key] = false;
          return next;
        });
      }
    }
    const frame = requestAnimationFrame(() => {
      const node = listRef.current?.querySelector<HTMLElement>(
        `[data-nav-id="${selectedId}"]`,
      );
      node?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, model, normalizedQuery]);

  const allGroups = flattenGroups(visible.groups);
  const allCollapsed =
    allGroups.length > 0 &&
    allGroups.every((group) => groupCollapsed(group));

  function updateMode(next: NavigatorMode) {
    setMode(next);
    saveNavigatorMode(next);
  }

  function toggleGroup(group: NavGroup) {
    const next = !groupCollapsed(group);
    setCollapsedOverrides((current) => ({
      ...current,
      [group.key]: next,
    }));
  }

  function toggleAllGroups() {
    const next = !allCollapsed;
    const nextOverrides: Record<string, boolean> = {};
    for (const group of allGroups) {
      nextOverrides[group.key] = next;
    }
    setCollapsedOverrides((current) => ({
      ...current,
      ...nextOverrides,
    }));
  }

  function locate(placementId: string) {
    setSelection([placementId]);
    requestFocusPlacements([placementId]);
  }

  function focusSubtree(objectId: string) {
    if (!snapshot) return;
    const ids = resolveBranchSubtreeObjectIds({
      snapshot,
      rootObjectId: objectId,
    });
    if (ids.length === 0) return;
    setBranchSubtreeFilter(ids);
    requestFocusObjects(ids);
  }

  function renderTypeChip(type: KnowledgeObjectType) {
    const Icon = objectTypeIcon(type);
    const accent = objectTypeAccent(type);
    return (
      <span
        className="grid size-[18px] shrink-0 place-items-center rounded-[6px]"
        style={{
          backgroundColor: `color-mix(in srgb, ${accent} 12%, var(--card))`,
          color: accent,
        }}
        aria-hidden
      >
        <Icon className="size-3" />
      </span>
    );
  }

  function branchStatusLabel(status: DiscussionBranchStatus): string {
    if (status === "backtracked") return t("branch.status.backtracked");
    if (status === "concluded") return t("branch.status.concluded");
    return t("branch.status.active");
  }

  function renderBranchBadge(objectId: string) {
    const info = branchInfoByObjectId.get(objectId);
    if (!info) return null;
    return (
      <span
        title={info.reason}
        className={cn(
          "shrink-0 rounded-full px-1 py-0.5 text-[0.52rem] font-medium",
          info.status === "backtracked"
            ? "bg-amber-500/12 text-amber-700 dark:text-amber-300"
            : info.status === "concluded"
              ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
              : "bg-primary/10 text-primary",
        )}
      >
        {branchStatusLabel(info.status)}
        {info.count > 1 ? ` ${info.count}` : ""}
      </span>
    );
  }

  function renderItem(item: PlacementItem, isRoot = false) {
    const selected = selectedPlacementIds.includes(item.placement.id);
    const title = item.object.title || t("card.untitled");
    const compactTitle = shortLabel(title);
    const typeLabel = t(objectTypeLabelKey(item.object.type));
    const branchInfo = branchInfoByObjectId.get(item.object.id);
    return (
      <button
        key={item.placement.id}
        data-nav-id={item.placement.id}
        type="button"
        onClick={() => locate(item.placement.id)}
        title={`${title} · ${typeLabel}`}
        className={cn(
          "flex w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-left text-[0.72rem] leading-snug transition-colors",
          selected
            ? "bg-muted/75 font-medium text-foreground ring-1 ring-[color:var(--canvas-selection-ring)]"
            : isRoot
              ? "font-medium text-foreground/90 hover:bg-muted/60"
              : "text-foreground/80 hover:bg-muted/60 hover:text-foreground",
          branchInfo?.status === "backtracked" && "opacity-70",
        )}
      >
        {renderTypeChip(item.object.type)}
        <span className="min-w-0 flex-1 truncate">{compactTitle}</span>
        {renderBranchBadge(item.object.id)}
        {selected && (
          <span
            className="size-1.5 shrink-0 rounded-full bg-[color:var(--canvas-selection)]"
            aria-hidden
          />
        )}
      </button>
    );
  }

  function renderGroup(group: NavGroup, nested = false) {
    const isCollapsed = groupCollapsed(group);
    const headerSelected = Boolean(
      group.placement &&
        selectedPlacementIds.includes(group.placement.placement.id),
    );
    const childGroups = group.children ?? [];
    const contentCount = group.items.length + childGroups.length;
    const hasContent = contentCount > 0;
    return (
      <div
        key={group.key}
        className={cn(
          nested
            ? "mb-0.5"
            : "mb-2 border-b border-border/45 pb-2 last:mb-0 last:border-b-0 last:pb-0",
        )}
      >
        <div
          className={cn(
            "flex min-w-0 items-center gap-0.5 rounded-md px-0.5 py-0.5",
            group.kind === "branch" && "bg-muted/35",
          )}
        >
          {hasContent ? (
            <button
              type="button"
              className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label={
                isCollapsed
                  ? t("cardNavigator.expandGroup", { title: group.title })
                  : t("cardNavigator.collapseGroup", { title: group.title })
              }
              title={
                isCollapsed
                  ? t("cardNavigator.expandGroup", { title: group.title })
                  : t("cardNavigator.collapseGroup", { title: group.title })
              }
              onClick={() => toggleGroup(group)}
            >
              {isCollapsed ? (
                <ChevronRight className="size-3" />
              ) : (
                <ChevronDown className="size-3" />
              )}
            </button>
          ) : (
            <span className="size-5 shrink-0" aria-hidden />
          )}
          {group.placement ? (
            <button
              type="button"
              data-nav-id={group.placement.placement.id}
              onClick={() => {
                locate(group.placement!.placement.id);
                if ((group.children?.length ?? 0) > 0) {
                  focusSubtree(group.placement!.object.id);
                }
              }}
              title={`${group.title} · ${t(
                objectTypeLabelKey(group.placement.object.type),
              )}`}
              className={cn(
                "flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-1 text-left transition-colors",
                headerSelected
                  ? "bg-muted/75 text-foreground ring-1 ring-[color:var(--canvas-selection-ring)]"
                  : "text-foreground/90 hover:bg-muted/60",
              )}
            >
              {renderTypeChip(group.placement.object.type)}
              <span className="min-w-0 flex-1 truncate text-[0.72rem] font-semibold">
                {shortLabel(group.title, 24)}
              </span>
              {renderBranchBadge(group.placement.object.id)}
              <button
                type="button"
                className="grid size-4 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-background/80 hover:text-foreground"
                title={t("cardNavigator.focusSubtree")}
                aria-label={t("cardNavigator.focusSubtree")}
                onClick={(event) => {
                  event.stopPropagation();
                  focusSubtree(group.placement!.object.id);
                }}
              >
                <Filter className="size-2.5" />
              </button>
              {contentCount > 0 && (
                <span className="shrink-0 rounded-full bg-background/70 px-1.5 py-0.5 text-[0.55rem] tabular-nums text-muted-foreground">
                  {contentCount}
                </span>
              )}
            </button>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-1.5 px-1 py-1 text-[0.6rem] font-semibold tracking-[0.06em] text-muted-foreground/85 uppercase">
              {group.color && (
                <span
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ background: group.color }}
                  aria-hidden
                />
              )}
              <span className="min-w-0 flex-1 truncate">{group.title}</span>
              {contentCount > 0 && (
                <span className="shrink-0 tabular-nums text-[0.58rem]">
                  {contentCount}
                </span>
              )}
            </div>
          )}
        </div>
        {!isCollapsed && hasContent && (
          <div
            className={cn(
              "mt-0.5 grid min-w-0 gap-0.5",
              group.kind === "branch"
                ? "ml-3 border-l border-border/50 pl-2"
                : "pl-1",
            )}
          >
            {group.items.map((item) => renderItem(item))}
            {childGroups.map((child) => renderGroup(child, true))}
          </div>
        )}
      </div>
    );
  }

  if (!boardId || snapshot === null) return null;

  const totalCount = snapshot?.placements.length ?? 0;
  const visibleCount =
    visible.rootItems.length +
    visible.groups.reduce((count, group) => count + group.items.length, 0);

  return (
    <div
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden",
        className,
      )}
    >
      <div className="flex h-8 shrink-0 items-center gap-1.5 px-3">
        <List className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-[0.68rem] font-semibold tracking-[0.01em] text-foreground/85">
          {t("cardNavigator.title")}
        </span>
        <span className="shrink-0 text-[0.6rem] tabular-nums text-muted-foreground">
          {normalizedQuery
            ? `${visibleCount}/${totalCount}`
            : t("cardNavigator.count", { count: totalCount })}
        </span>
        {allGroups.length > 0 && (
          <button
            type="button"
            className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label={
              allCollapsed
                ? t("cardNavigator.expandAll")
                : t("cardNavigator.collapseAll")
            }
            title={
              allCollapsed
                ? t("cardNavigator.expandAll")
                : t("cardNavigator.collapseAll")
            }
            onClick={toggleAllGroups}
          >
            {allCollapsed ? (
              <ChevronsUpDown className="size-3.5" />
            ) : (
              <ChevronsDownUp className="size-3.5" />
            )}
          </button>
        )}
      </div>

      <div className="shrink-0 px-3 pb-1.5">
        <div
          className="flex items-center gap-0.5 rounded-md bg-muted/55 p-0.5"
          role="tablist"
          aria-label={t("cardNavigator.modeLabel")}
        >
          {(["sections", "tree", "types"] as const).map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={(model?.mode ?? mode) === item}
              onClick={() => updateMode(item)}
              className={cn(
                "h-6 min-w-0 flex-1 rounded px-1 text-[0.62rem] font-medium transition-colors",
                (model?.mode ?? mode) === item
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(
                item === "sections"
                  ? "cardNavigator.modeSections"
                  : item === "tree"
                    ? "cardNavigator.modeTree"
                    : "cardNavigator.modeTypes",
              )}
            </button>
          ))}
        </div>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground/70" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("cardNavigator.searchPlaceholder")}
            aria-label={t("cardNavigator.searchPlaceholder")}
            className="h-7 w-full min-w-0 rounded-md border border-border/70 bg-background/70 pr-2 pl-6 text-xs outline-none placeholder:text-muted-foreground/60 focus:border-primary/40 focus:ring-2 focus:ring-primary/15"
          />
        </div>
        <div className="mt-1.5 flex items-center gap-1">
          <Filter className="size-3 shrink-0 text-muted-foreground/70" />
          <select
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(
                event.target.value as
                  | "all"
                  | DiscussionBranchStatus
                  | "undiscussed",
              )
            }
            aria-label={t("cardNavigator.statusFilter")}
            className="h-6 min-w-0 flex-1 rounded border border-border/70 bg-background/70 px-1.5 text-[0.62rem] text-muted-foreground outline-none focus:border-primary/40"
          >
            <option value="all">{t("cardNavigator.statusAll")}</option>
            <option value="active">{t("branch.status.active")}</option>
            <option value="backtracked">
              {t("branch.status.backtracked")}
            </option>
            <option value="concluded">{t("branch.status.concluded")}</option>
            <option value="undiscussed">
              {t("cardNavigator.statusUndiscussed")}
            </option>
          </select>
        </div>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {visible.rootItems.length === 0 && visible.groups.length === 0 ? (
          <p className="px-1.5 py-2 text-[0.68rem] text-muted-foreground">
            {normalizedQuery
              ? t("cardNavigator.empty")
              : t("cardNavigator.noCards")}
          </p>
        ) : (
          <>
            {visible.rootItems.length > 0 && (
              <div className="mb-2 border-b border-border/50 pb-2">
                <div className="px-1.5 pb-1 text-[0.58rem] font-semibold tracking-[0.08em] text-muted-foreground/70 uppercase">
                  {t("cardNavigator.root")}
                </div>
                <div className="grid gap-0.5">
                  {visible.rootItems.map((item) => renderItem(item, true))}
                </div>
              </div>
            )}
            {visible.groups.map((group) => renderGroup(group))}
          </>
        )}
      </div>
    </div>
  );
}
