import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  expandDependencyClosure,
  type AIProposalOperation,
  type AIProposalRecord,
  type BoardSnapshot,
  type ProposalDependencyStaleReason,
  type ProposalFreshnessReport,
} from "@thinking/core";
import {
  AlertTriangle,
  ArrowRightLeft,
  Bot,
  Eye,
  FileText,
  GitCompare,
  Link2,
  LocateFixed,
  MapPin,
  MessageCircleQuestion,
  SquareStack,
} from "lucide-react";
import { api } from "../../infrastructure/http/api";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useDraftPreview } from "../canvas/draft-preview-store";
import { useConfirm } from "../../components/confirm-dialog";
import { useI18n } from "../../i18n";
import {
  objectTypeIcon,
  objectTypeLabelKey,
  relationReviewStatusKey,
  relationTypeLabelKey,
} from "../knowledge/object-type-meta";
import {
  buildProposalLookup,
  describeObjectAnnotation,
  describeObjectUpdate,
  describeReclassification,
  describeRelationUpdate,
  groupProposalOperations,
  resolveAppliedProposalObjects,
  resolveObjectRefTitle,
  resolveSectionRefTitle,
  type ProposalLookup,
} from "./proposal-display";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ProposalReviewProps {
  proposalId: string;
  /** Reuse the board snapshot already loaded by the discussion panel. */
  snapshot?: BoardSnapshot | null;
  /** Called after apply with the objects created by the selected operations. */
  onApplied?: (objectIds: string[]) => void;
}

export function ProposalReview({
  proposalId,
  snapshot,
  onApplied,
}: ProposalReviewProps) {
  const { t } = useI18n();
  const confirmDialog = useConfirm();
  const dataVersion = useCanvasUI((s) => s.dataVersion);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const requestFocusObjects = useCanvasUI((s) => s.requestFocusObjects);
  const previewProposal = useDraftPreview((s) => s.proposal);
  const setPreviewProposal = useDraftPreview((s) => s.setProposal);
  const clearPreview = useDraftPreview((s) => s.clear);
  const isPreviewing = previewProposal?.id === proposalId;
  const [proposal, setProposal] = useState<AIProposalRecord | null>(null);
  const [freshness, setFreshness] = useState<ProposalFreshnessReport | null>(
    null,
  );
  const [localSnapshot, setLocalSnapshot] = useState<BoardSnapshot | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [staleMessage, setStaleMessage] = useState<string | null>(null);

  const boardSnapshot = snapshot !== undefined ? snapshot : localSnapshot;

  async function loadFreshness(
    id: string,
  ): Promise<ProposalFreshnessReport | null> {
    return api.getProposalFreshness(id).catch(() => null);
  }

  async function reloadProposal(): Promise<AIProposalRecord> {
    const [data, fresh] = await Promise.all([
      api.getProposal(proposalId),
      loadFreshness(proposalId),
    ]);
    setProposal(data);
    setFreshness(fresh);
    if (snapshot === undefined) {
      const board = await api.getBoardSnapshot(data.boardId).catch(() => null);
      setLocalSnapshot(board);
    }
    setSelected([]);
    return data;
  }

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      api.getProposal(proposalId),
      loadFreshness(proposalId),
    ]).then(async ([data, fresh]) => {
      if (cancelled) return;
      setProposal(data);
      setFreshness(fresh);
      setStaleMessage(null);
      if (snapshot === undefined) {
        const board = await api.getBoardSnapshot(data.boardId).catch(() => null);
        if (!cancelled) setLocalSnapshot(board);
      }
    });
    return () => {
      cancelled = true;
    };
    // Snapshot is optional; when provided it updates through the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposalId, dataVersion]);

  const lookup = useMemo(() => {
    if (!proposal) return null;
    return buildProposalLookup(proposal.draft, boardSnapshot);
  }, [proposal, boardSnapshot]);
  const sourceMessageCount = useMemo(() => {
    if (!proposal?.operationSources) return 0;
    const ids = new Set<string>();
    for (const sources of Object.values(proposal.operationSources)) {
      for (const source of sources) ids.add(source.messageId);
    }
    return ids.size;
  }, [proposal]);
  const appliedObjects = useMemo(() => {
    if (!proposal || !lookup) return [];
    return resolveAppliedProposalObjects(proposal, lookup);
  }, [proposal, lookup]);

  if (!proposal || !lookup) return null;

  const pendingOps = proposal.draft.operations.filter((op) => {
    const state = proposal.operationStates.find((s) => s.opId === op.opId);
    return state?.status === "pending";
  });
  const grouped = groupProposalOperations(pendingOps);
  const openQuestions = proposal.draft.openQuestions ?? [];
  const inputDependencies = proposal.inputDependencies ?? [];
  const freshnessByKey = new Map(
    (freshness?.dependencies ?? []).map((item) => [
      `${item.kind}:${item.ref}`,
      item,
    ]),
  );
  const staleDependencyCount = (freshness?.dependencies ?? []).filter(
    (item) => item.status === "stale",
  ).length;
  const proposalStale = Boolean(freshness && !freshness.fresh);
  const statusLabel = t(proposalStatusKey(proposal.status));

  function toggle(opId: string) {
    setSelected((prev) =>
      prev.includes(opId) ? prev.filter((id) => id !== opId) : [...prev, opId],
    );
  }

  async function applySelected() {
    if (!proposal || selected.length === 0) return;
    const closure = expandDependencyClosure(proposal.draft, selected);
    const missing = closure.filter((id) => !selected.includes(id));
    if (missing.length > 0) {
      const include = await confirmDialog({
        title: t("proposal.includeDependencyCount", {
          count: missing.length,
        }),
        confirmLabel: t("common.include"),
      });
      if (!include) return;
      setSelected(closure);
    }
    const operationIds = missing.length > 0 ? closure : selected;
    const result = await dispatch({
      type: "apply_proposal",
      proposalId: proposal.id,
      operationIds,
    });
    if (!result.ok) {
      if (result.error.code === "PROPOSAL_STALE") {
        setStaleMessage(describeCommandError(result.error));
        await reloadProposal();
        return;
      }
      setLastError(describeCommandError(result.error));
      return;
    }
    setStaleMessage(null);
    if (isPreviewing) clearPreview();
    const updated = await reloadProposal();
    if (onApplied) {
      const appliedIds = new Set(operationIds);
      const objectIds = updated.draft.operations
        .filter((op) => op.type === "create_object" && appliedIds.has(op.opId))
        .map((op) => {
          const state = updated.operationStates.find(
            (item) => item.opId === op.opId,
          );
          return state?.resolvedObjectId ?? state?.resolvedEntityId;
        })
        .filter((id): id is string => Boolean(id));
      onApplied(objectIds);
    }
  }

  async function rejectSelected() {
    if (!proposal || selected.length === 0) return;
    const result = await dispatch({
      type: "reject_proposal_operations",
      proposalId: proposal.id,
      operationIds: selected,
    });
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      return;
    }
    setStaleMessage(null);
    if (isPreviewing) clearPreview();
    await reloadProposal();
  }

  return (
    <section className="grid gap-4 rounded-2xl border border-primary/15 bg-primary/[0.035] p-4 shadow-xs">
      <header className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-heading text-sm font-semibold tracking-tight">
            {t("proposal.title")}
          </h3>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant={isPreviewing ? "secondary" : "outline"}
              className="rounded-md"
              disabled={pendingOps.length === 0}
              onClick={() =>
                isPreviewing
                  ? clearPreview()
                  : setPreviewProposal(proposal)
              }
            >
              <Eye data-icon="inline-start" />
              {isPreviewing
                ? t("draftPreview.exit")
                : t("draftPreview.preview")}
            </Button>
            <Badge variant="outline" className="rounded-full">
              {statusLabel}
            </Badge>
          </div>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {proposal.draft.summary}
        </p>
        <p className="text-[0.7rem] leading-relaxed text-muted-foreground/80">
          {t("proposal.reviewHint")}
        </p>
        {sourceMessageCount > 0 && (
          <p className="text-[0.7rem] leading-relaxed text-muted-foreground/80">
            {t("proposal.synthesisSources", {
              count: sourceMessageCount,
            })}
          </p>
        )}
      </header>

      {appliedObjects.length > 0 && (
        <div className="grid gap-1.5 rounded-xl border border-border/70 bg-card/60 p-2.5">
          <div className="text-[0.68rem] font-semibold tracking-wide text-muted-foreground uppercase">
            {t("proposal.appliedObjects", {
              count: appliedObjects.length,
            })}
          </div>
          <ul className="grid gap-1">
            {appliedObjects.map((item) => {
              const onBoard =
                boardSnapshot?.placements.some(
                  (placement) => placement.object.id === item.objectId,
                ) ?? false;
              return (
                <li
                  key={item.objectId}
                  className="flex min-w-0 items-center gap-1.5 text-[0.68rem]"
                >
                  <Badge variant="outline" className="shrink-0 text-[0.6rem]">
                    {t(
                      item.change === "created"
                        ? "proposal.appliedAction.created"
                        : "proposal.appliedAction.updated",
                    )}
                  </Badge>
                  <span
                    className="min-w-0 flex-1 truncate"
                    title={item.title}
                  >
                    {item.title}
                  </span>
                  {onBoard && (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      className="shrink-0 text-muted-foreground hover:text-foreground"
                      aria-label={t("proposal.locateAppliedObject")}
                      title={t("proposal.locateAppliedObject")}
                      onClick={() => requestFocusObjects([item.objectId])}
                    >
                      <LocateFixed className="size-3" />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {proposalStale && (
        <div
          className="grid gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-2.5"
          role="alert"
        >
          <p className="flex items-start gap-1.5 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
            {t("proposal.freshnessStale", {
              count: staleDependencyCount,
            })}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="justify-self-start rounded-lg"
            onClick={() => void reloadProposal()}
          >
            {t("proposal.reload")}
          </Button>
        </div>
      )}

      {inputDependencies.length > 0 && (
        <div className="grid gap-1.5 rounded-xl border border-border/70 bg-card/60 p-2.5">
          <div className="text-[0.68rem] font-semibold tracking-wide text-muted-foreground uppercase">
            {t("proposal.inputDependencies")}
          </div>
          <ul className="grid gap-1">
            {inputDependencies.map((dependency, index) => {
              const state = freshnessByKey.get(
                `${dependency.kind}:${dependency.ref}`,
              );
              return (
                <li
                  key={`${dependency.kind}:${dependency.ref}:${index}`}
                  className="flex flex-wrap items-center gap-1.5 text-[0.68rem]"
                >
                  <Badge variant="outline" className="text-[0.6rem]">
                    {t(proposalDependencyKindKey(dependency.kind))}
                  </Badge>
                  {dependency.kind === "evidence" &&
                    dependency.sourceRunId &&
                    dependency.sourceFindingId && (
                      <Badge
                        variant="secondary"
                        className="text-[0.6rem]"
                      >
                        {t("proposal.dependency.findingOrigin", {
                          runId: dependency.sourceRunId.slice(0, 8),
                          findingId: dependency.sourceFindingId,
                        })}
                      </Badge>
                    )}
                  <code className="break-all rounded bg-muted px-1.5 py-0.5 text-[0.62rem]">
                    {dependency.ref}
                  </code>
                  {dependency.kind === "evidence" && dependency.revision && (
                    <code
                      className="break-all rounded bg-muted px-1.5 py-0.5 text-[0.58rem] text-muted-foreground"
                      title={dependency.revision}
                    >
                      {dependency.revision.slice(0, 16)}
                    </code>
                  )}
                  {dependency.kind === "evidence" &&
                    dependency.excerpt && (
                      <p className="w-full whitespace-pre-wrap break-words rounded bg-muted/40 px-1.5 py-1 font-mono text-[0.62rem] text-muted-foreground">
                        {dependency.excerpt}
                        {dependency.excerptTruncated
                          ? ` ${t("proposal.dependency.excerptTruncated")}`
                          : ""}
                      </p>
                    )}
                  {state?.status === "stale" && (
                    <Badge variant="destructive" className="text-[0.6rem]">
                      {t("proposal.dependency.stale")}
                      {state.reason
                        ? `: ${t(proposalDependencyReasonKey(state.reason))}`
                        : ""}
                    </Badge>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {staleMessage && (
        <div
          className="grid gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-2.5"
          role="alert"
        >
          <p className="text-sm">{staleMessage}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="justify-self-start rounded-lg"
            onClick={() => void reloadProposal()}
          >
            {t("proposal.reload")}
          </Button>
        </div>
      )}

      {pendingOps.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
          {t("proposal.noPending")}
        </p>
      ) : (
        <div className="grid gap-4">
          <OperationGroup
            title={t("proposal.group.newObjects")}
            count={grouped.newObjects.length}
          >
            {grouped.newObjects.map((op) =>
              op.type === "create_object" ? (
                <NewObjectRow
                  key={op.opId}
                  op={op}
                  checked={selected.includes(op.opId)}
                  onToggle={() => toggle(op.opId)}
                />
              ) : null,
            )}
          </OperationGroup>

          <OperationGroup
            title={t("proposal.group.updates")}
            count={grouped.objectUpdates.length}
          >
            {grouped.objectUpdates.map((op) =>
              op.type === "update_object" ? (
                <ObjectUpdateRow
                  key={op.opId}
                  op={op}
                  lookup={lookup}
                  checked={selected.includes(op.opId)}
                  onToggle={() => toggle(op.opId)}
                />
              ) : null,
            )}
          </OperationGroup>

          <OperationGroup
            title={t("proposal.group.annotations")}
            count={grouped.objectAnnotations.length}
          >
            {grouped.objectAnnotations.map((op) =>
              op.type === "append_object_annotation" ? (
                <ObjectAnnotationRow
                  key={op.opId}
                  op={op}
                  lookup={lookup}
                  checked={selected.includes(op.opId)}
                  onToggle={() => toggle(op.opId)}
                />
              ) : null,
            )}
          </OperationGroup>

          <OperationGroup
            title={t("proposal.group.reclassifications")}
            count={grouped.objectReclassifications.length}
          >
            {grouped.objectReclassifications.map((op) =>
              op.type === "reclassify_object" ? (
                <ReclassificationRow
                  key={op.opId}
                  op={op}
                  lookup={lookup}
                  checked={selected.includes(op.opId)}
                  onToggle={() => toggle(op.opId)}
                />
              ) : null,
            )}
          </OperationGroup>

          <OperationGroup
            title={t("proposal.group.relations")}
            count={grouped.relations.length}
          >
            {grouped.relations.map((op) =>
              op.type === "create_relation" ? (
                <RelationRow
                  key={op.opId}
                  op={op}
                  lookup={lookup}
                  checked={selected.includes(op.opId)}
                  onToggle={() => toggle(op.opId)}
                />
              ) : null,
            )}
          </OperationGroup>

          <OperationGroup
            title={t("proposal.group.relationUpdates")}
            count={grouped.relationUpdates.length}
          >
            {grouped.relationUpdates.map((op) =>
              op.type === "update_relation" ? (
                <RelationUpdateRow
                  key={op.opId}
                  op={op}
                  lookup={lookup}
                  checked={selected.includes(op.opId)}
                  onToggle={() => toggle(op.opId)}
                />
              ) : null,
            )}
          </OperationGroup>

          <OperationGroup
            title={t("proposal.group.layout")}
            count={grouped.layout.length}
          >
            {grouped.layout.map((op) => {
              if (op.type === "create_section") {
                return (
                  <SimpleOperationRow
                    key={op.opId}
                    icon={<SquareStack className="size-3.5" />}
                    title={t("proposal.createSection", { title: op.title })}
                    rationale={op.rationale}
                    checked={selected.includes(op.opId)}
                    onToggle={() => toggle(op.opId)}
                  />
                );
              }
              if (op.type === "place_object") {
                const objectTitle = resolveObjectRefTitle(op.object, lookup);
                const sectionTitle = op.section
                  ? resolveSectionRefTitle(op.section, lookup)
                  : null;
                return (
                  <SimpleOperationRow
                    key={op.opId}
                    icon={<MapPin className="size-3.5" />}
                    title={
                      sectionTitle
                        ? t("proposal.placeObjectInSection", {
                            title: objectTitle,
                            section: sectionTitle,
                          })
                        : t("proposal.placeObject", { title: objectTitle })
                    }
                    rationale={op.rationale}
                    checked={selected.includes(op.opId)}
                    onToggle={() => toggle(op.opId)}
                  />
                );
              }
              return null;
            })}
          </OperationGroup>
        </div>
      )}

      {openQuestions.length > 0 && (
        <div className="grid gap-2 border-t border-border/70 pt-3">
          <div className="flex items-center gap-1.5 text-[0.68rem] font-semibold tracking-wide text-muted-foreground uppercase">
            <MessageCircleQuestion className="size-3.5" />
            {t("proposal.openQuestions")}
          </div>
          <ul className="grid gap-1.5">
            {openQuestions.map((question) => (
              <li
                key={question}
                className="rounded-lg bg-card/70 px-2.5 py-1.5 text-sm leading-relaxed text-muted-foreground"
              >
                {question}
              </li>
            ))}
          </ul>
        </div>
      )}

      {pendingOps.length > 0 && (
        <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-3">
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">
              {t("proposal.selectedCount", { count: selected.length })}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() =>
                setSelected(
                  pendingOps.every((op) => selected.includes(op.opId))
                    ? []
                    : pendingOps.map((op) => op.opId),
                )
              }
            >
              {pendingOps.every((op) => selected.includes(op.opId))
                ? t("proposal.clearSelection")
                : t("proposal.selectAll")}
            </Button>
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-lg"
              disabled={selected.length === 0}
              onClick={() => void rejectSelected()}
            >
              {t("proposal.reject")}
            </Button>
            <Button
              type="button"
              size="sm"
              className="rounded-lg"
              disabled={selected.length === 0 || proposalStale}
              onClick={() => void applySelected()}
            >
              {t("proposal.apply")}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

function OperationGroup({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-[0.68rem] font-semibold tracking-wide text-muted-foreground uppercase">
          {title}
        </h4>
        <span className="text-[0.68rem] text-muted-foreground/70">{count}</span>
      </div>
      <ul className="grid gap-1.5">{children}</ul>
    </div>
  );
}

function OperationRow({
  checked,
  onToggle,
  children,
}: {
  checked: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 text-sm transition-colors",
        checked
          ? "border-primary/30 bg-card"
          : "border-transparent bg-card/70 hover:border-border",
      )}
    >
      <input
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 rounded border-border accent-primary"
        checked={checked}
        onChange={onToggle}
      />
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  );
}

function NewObjectRow({
  op,
  checked,
  onToggle,
}: {
  op: Extract<AIProposalOperation, { type: "create_object" }>;
  checked: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const Icon = objectTypeIcon(op.object.type);
  const body = op.object.body.trim();

  return (
    <OperationRow checked={checked} onToggle={onToggle}>
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 size-3.5 shrink-0 text-primary/70" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant="secondary"
              className="h-auto rounded px-1.5 py-0 text-[0.62rem] font-medium uppercase"
            >
              {t(objectTypeLabelKey(op.object.type))}
            </Badge>
            <span className="font-medium leading-snug">
              {op.object.title}
            </span>
          </div>
          {body && (
            <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
              {body}
            </p>
          )}
          {op.rationale && (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground/80">
              {op.rationale}
            </p>
          )}
          {op.object.revisit && (
            <p className="mt-1 text-[0.65rem] font-medium text-primary/80">
              {t("proposal.revisitAttached")}
            </p>
          )}
        </div>
      </div>
    </OperationRow>
  );
}

function ObjectUpdateRow({
  op,
  lookup,
  checked,
  onToggle,
}: {
  op: Extract<AIProposalOperation, { type: "update_object" }>;
  lookup: ProposalLookup;
  checked: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const info = describeObjectUpdate(op, lookup);
  const Icon = info.currentType ? objectTypeIcon(info.currentType) : FileText;
  const fields = info.changedFields.map((field) =>
    t(fieldLabelKey(field)),
  );

  return (
    <OperationRow checked={checked} onToggle={onToggle}>
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 size-3.5 shrink-0 text-primary/70" />
        <div className="min-w-0 flex-1">
          <div className="font-medium leading-snug">{info.currentTitle}</div>
          <div className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {t("proposal.changedFields", { fields: fields.join(t("proposal.fieldSeparator")) })}
          </div>
          {info.nextTitle && (
            <div className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {t("proposal.updatedTitle", { title: info.nextTitle })}
            </div>
          )}
          {op.rationale && (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground/80">
              {op.rationale}
            </p>
          )}
        </div>
      </div>
    </OperationRow>
  );
}

function ObjectAnnotationRow({
  op,
  lookup,
  checked,
  onToggle,
}: {
  op: Extract<AIProposalOperation, { type: "append_object_annotation" }>;
  lookup: ProposalLookup;
  checked: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const info = describeObjectAnnotation(op, lookup);

  return (
    <OperationRow checked={checked} onToggle={onToggle}>
      <div className="flex items-start gap-2">
        <Bot className="mt-0.5 size-3.5 shrink-0 text-primary/70" />
        <div className="min-w-0 flex-1">
          <div className="font-medium leading-snug">
            {t("proposal.addToObject", { title: info.title })}
          </div>
          <p className="mt-1.5 rounded-md border border-border/70 bg-muted/35 px-2 py-1.5 text-xs leading-relaxed whitespace-pre-wrap">
            {info.text}
          </p>
          <p className="mt-1 text-[0.68rem] leading-relaxed text-muted-foreground/80">
            {t("proposal.annotationHint")}
          </p>
          {op.rationale && (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground/80">
              {op.rationale}
            </p>
          )}
        </div>
      </div>
    </OperationRow>
  );
}

function ReclassificationRow({
  op,
  lookup,
  checked,
  onToggle,
}: {
  op: Extract<AIProposalOperation, { type: "reclassify_object" }>;
  lookup: ProposalLookup;
  checked: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const info = describeReclassification(op, lookup);
  const CurrentIcon = info.currentType
    ? objectTypeIcon(info.currentType)
    : FileText;
  const NextIcon = objectTypeIcon(info.nextType);

  return (
    <OperationRow checked={checked} onToggle={onToggle}>
      <div className="flex items-start gap-2">
        <ArrowRightLeft className="mt-0.5 size-3.5 shrink-0 text-primary/70" />
        <div className="min-w-0 flex-1">
          <div className="font-medium leading-snug">{info.title}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
            <Badge
              variant="outline"
              className="h-auto gap-1 rounded px-1.5 py-0 text-[0.62rem] font-medium"
            >
              <CurrentIcon className="size-2.5" />
              {info.currentType
                ? t(objectTypeLabelKey(info.currentType))
                : t("proposal.unknownType")}
            </Badge>
            <ArrowRightLeft className="size-3 text-muted-foreground" />
            <Badge
              variant="secondary"
              className="h-auto gap-1 rounded px-1.5 py-0 text-[0.62rem] font-medium"
            >
              <NextIcon className="size-2.5" />
              {t(objectTypeLabelKey(info.nextType))}
            </Badge>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {t("proposal.reclassifyWarning")}
          </p>
          {op.rationale && (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground/80">
              {op.rationale}
            </p>
          )}
        </div>
      </div>
    </OperationRow>
  );
}

function RelationRow({
  op,
  lookup,
  checked,
  onToggle,
}: {
  op: Extract<AIProposalOperation, { type: "create_relation" }>;
  lookup: ProposalLookup;
  checked: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const source = resolveObjectRefTitle(op.source, lookup);
  const target = resolveObjectRefTitle(op.target, lookup);

  return (
    <OperationRow checked={checked} onToggle={onToggle}>
      <div className="flex items-start gap-2">
        <Link2 className="mt-0.5 size-3.5 shrink-0 text-primary/70" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 leading-snug">
            <span className="font-medium">{source}</span>
            <Badge
              variant="secondary"
              className="h-auto rounded px-1.5 py-0 text-[0.62rem] font-medium"
            >
              {t(relationTypeLabelKey(op.relationType))}
            </Badge>
            <span className="font-medium">{target}</span>
          </div>
          {op.statement && (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {op.statement}
            </p>
          )}
          {op.rationale && (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground/80">
              {op.rationale}
            </p>
          )}
        </div>
      </div>
    </OperationRow>
  );
}

function RelationUpdateRow({
  op,
  lookup,
  checked,
  onToggle,
}: {
  op: Extract<AIProposalOperation, { type: "update_relation" }>;
  lookup: ProposalLookup;
  checked: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const info = describeRelationUpdate(op, lookup);
  const fields = info.changedFields.map((field) =>
    t(relationFieldLabelKey(field)),
  );

  return (
    <OperationRow checked={checked} onToggle={onToggle}>
      <div className="flex items-start gap-2">
        <GitCompare className="mt-0.5 size-3.5 shrink-0 text-primary/70" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 leading-snug">
            <span className="font-medium">{info.sourceTitle}</span>
            {info.currentType && (
              <Badge
                variant="secondary"
                className="h-auto rounded px-1.5 py-0 text-[0.62rem] font-medium"
              >
                {t(relationTypeLabelKey(info.currentType))}
              </Badge>
            )}
            {info.currentReviewStatus && (
              <Badge
                variant="outline"
                className="h-auto rounded px-1.5 py-0 text-[0.62rem] font-medium"
              >
                {t(relationReviewStatusKey(info.currentReviewStatus))}
              </Badge>
            )}
            <span className="font-medium">{info.targetTitle}</span>
          </div>
          <div className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {t("proposal.changedFields", {
              fields: fields.join(t("proposal.fieldSeparator")),
            })}
          </div>
          {info.nextType && (
            <div className="mt-1 text-xs text-muted-foreground">
              {t("proposal.nextRelationType", {
                type: t(relationTypeLabelKey(info.nextType)),
              })}
            </div>
          )}
          {info.nextReviewStatus && (
            <div className="mt-1 text-xs text-muted-foreground">
              {t("proposal.nextRelationStatus", {
                status: t(relationReviewStatusKey(info.nextReviewStatus)),
              })}
            </div>
          )}
          {typeof op.patch.statement === "string" && op.patch.statement && (
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
              {op.patch.statement}
            </p>
          )}
          {op.rationale && (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground/80">
              {op.rationale}
            </p>
          )}
        </div>
      </div>
    </OperationRow>
  );
}

function SimpleOperationRow({
  icon,
  title,
  rationale,
  checked,
  onToggle,
}: {
  icon: ReactNode;
  title: string;
  rationale?: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <OperationRow checked={checked} onToggle={onToggle}>
      <div className="flex items-start gap-2">
        <span className="mt-0.5 text-primary/70">{icon}</span>
        <div className="min-w-0 flex-1">
          <div className="font-medium leading-snug">{title}</div>
          {rationale && (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground/80">
              {rationale}
            </p>
          )}
        </div>
      </div>
    </OperationRow>
  );
}

function fieldLabelKey(
  field: "title" | "body" | "tags" | "details",
):
  | "proposal.field.title"
  | "proposal.field.body"
  | "proposal.field.tags"
  | "proposal.field.details" {
  switch (field) {
    case "title":
      return "proposal.field.title";
    case "body":
      return "proposal.field.body";
    case "tags":
      return "proposal.field.tags";
    case "details":
      return "proposal.field.details";
  }
}

function relationFieldLabelKey(
  field: "type" | "statement" | "reviewStatus",
):
  | "proposal.field.relationType"
  | "proposal.field.statement"
  | "proposal.field.relationStatus" {
  switch (field) {
    case "type":
      return "proposal.field.relationType";
    case "statement":
      return "proposal.field.statement";
    case "reviewStatus":
      return "proposal.field.relationStatus";
  }
}

function proposalDependencyKindKey(
  kind: NonNullable<AIProposalRecord["inputDependencies"]>[number]["kind"],
):
  | "proposal.dependency.object_revision"
  | "proposal.dependency.relation_revision"
  | "proposal.dependency.decision_revision"
  | "proposal.dependency.evidence" {
  switch (kind) {
    case "object_revision":
      return "proposal.dependency.object_revision";
    case "relation_revision":
      return "proposal.dependency.relation_revision";
    case "decision_revision":
      return "proposal.dependency.decision_revision";
    case "evidence":
      return "proposal.dependency.evidence";
  }
}

function proposalDependencyReasonKey(
  reason: ProposalDependencyStaleReason,
):
  | "proposal.dependency.reason.missing"
  | "proposal.dependency.reason.changed"
  | "proposal.dependency.reason.archived"
  | "proposal.dependency.reason.scope_mismatch" {
  switch (reason) {
    case "missing":
      return "proposal.dependency.reason.missing";
    case "changed":
      return "proposal.dependency.reason.changed";
    case "archived":
      return "proposal.dependency.reason.archived";
    case "scope_mismatch":
      return "proposal.dependency.reason.scope_mismatch";
  }
}

function proposalStatusKey(
  status: AIProposalRecord["status"],
):
  | "proposal.status.pending"
  | "proposal.status.partially_applied"
  | "proposal.status.applied"
  | "proposal.status.rejected"
  | "proposal.status.completed" {
  switch (status) {
    case "pending":
      return "proposal.status.pending";
    case "partially_applied":
      return "proposal.status.partially_applied";
    case "applied":
      return "proposal.status.applied";
    case "rejected":
      return "proposal.status.rejected";
    case "completed":
      return "proposal.status.completed";
  }
}
