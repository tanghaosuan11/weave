import { useEffect, useMemo, useState } from "react";
import type {
  BoardSnapshot,
  Discussion,
  DiscussionContextSnapshot,
  DiscussionScope,
} from "@thinking/core";
import { BoxSelect, CircleHelp, Globe2, Layers, Pin, Tag, X } from "lucide-react";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import { objectTypeLabelKey } from "../knowledge/object-type-meta";
import type { ContextManifest } from "./context-builder";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type ScopeKind = DiscussionScope["kind"];

const COMPOSITION_LABEL_KEYS = {
  alternatives: "decision.composition.alternatives",
  composable: "decision.composition.composable",
  mixed: "decision.composition.mixed",
} as const;

interface DiscussionContextDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  discussion: Discussion | null;
  selectedObjectIds: string[];
  snapshot: BoardSnapshot | null | undefined;
  lastSnapshot?: DiscussionContextSnapshot | null;
  manifest?: ContextManifest | null;
}

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)];
}

export function DiscussionContextDialog({
  open,
  onOpenChange,
  discussion,
  selectedObjectIds,
  snapshot,
  lastSnapshot,
  manifest,
}: DiscussionContextDialogProps) {
  const { t } = useI18n();
  const setLastError = useCanvasUI((s) => s.setLastError);
  const [scopeKind, setScopeKind] = useState<ScopeKind>("open");
  const [scopeIds, setScopeIds] = useState<string[]>([]);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const objectById = useMemo(
    () =>
      new Map(
        (snapshot?.placements ?? []).map(({ object }) => [object.id, object]),
      ),
    [snapshot],
  );

  useEffect(() => {
    if (!open) return;
    const scope = discussion?.scope ?? { kind: "open" };
    setScopeKind(scope.kind);
    setScopeIds(
      scope.kind === "inquiry"
        ? scope.rootObjectIds
        : scope.kind === "selection"
          ? scope.objectIds
          : [],
    );
    setPinnedIds(discussion?.pinnedObjectIds ?? []);
    setSaving(false);
    setError(null);
  }, [open, discussion?.id, discussion?.revision]);

  const selectedTitles = selectedObjectIds.map(
    (id) => objectById.get(id)?.title ?? `Object ${id.slice(0, 8)}`,
  );
  const lastRevisionById = useMemo(
    () =>
      new Map(
        (lastSnapshot?.includedObjects ?? []).map((item) => [
          item.objectId,
          item.revision,
        ]),
      ),
    [lastSnapshot],
  );
  const snapshotObjectById = useMemo(
    () =>
      new Map(
        (lastSnapshot?.objects ?? []).map((object) => [
          object.objectId,
          object,
        ]),
      ),
    [lastSnapshot],
  );
  const budget = lastSnapshot?.budget;
  const manifestWarnings = manifest
    ? manifest.truncatedCount + manifest.omittedEvidenceCount
    : 0;

  function pinnedChanged(id: string): boolean {
    const object = objectById.get(id);
    const lastRevision = lastRevisionById.get(id);
    return Boolean(
      object && lastRevision !== undefined && lastRevision !== object.revision,
    );
  }

  function titleFor(id: string): string {
    return objectById.get(id)?.title ?? `Object ${id.slice(0, 8)}`;
  }

  function includedAsLabel(
    role: NonNullable<
      DiscussionContextSnapshot["includedObjects"]
    >[number]["includedAs"],
  ): string {
    switch (role) {
      case "root":
        return t("discussion.includedAs.root");
      case "pinned":
        return t("discussion.includedAs.pinned");
      case "turn_reference":
        return t("discussion.includedAs.turnReference");
      case "related":
        return t("discussion.includedAs.related");
      case "search_result":
        return t("discussion.includedAs.searchResult");
    }
  }

  function chooseScope(kind: ScopeKind) {
    setError(null);
    setScopeKind(kind);
    if (kind === "open") {
      setScopeIds([]);
    } else if (kind === "inquiry") {
      setScopeIds(selectedObjectIds.slice(0, 1));
    } else {
      setScopeIds(selectedObjectIds.slice(0, 30));
    }
  }

  function pinSelection() {
    setPinnedIds((current) =>
      uniqueIds([...current, ...selectedObjectIds]).slice(0, 30),
    );
  }

  function unpin(id: string) {
    setPinnedIds((current) => current.filter((item) => item !== id));
  }

  async function save() {
    if (!discussion) return;
    let scope: DiscussionScope;
    if (scopeKind === "open") {
      scope = { kind: "open" };
    } else if (scopeIds.length === 0) {
      setError(t("discussion.scopeEmpty"));
      return;
    } else if (scopeKind === "inquiry") {
      scope = { kind: "inquiry", rootObjectIds: scopeIds.slice(0, 3) };
    } else {
      scope = { kind: "selection", objectIds: scopeIds.slice(0, 30) };
    }

    setSaving(true);
    const result = await dispatch({
      type: "update_discussion",
      discussionId: discussion.id,
      expectedRevision: discussion.revision,
      patch: { scope, pinnedObjectIds: pinnedIds },
    });
    setSaving(false);
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
      return;
    }
    onOpenChange(false);
  }

  const scopeHint =
    scopeKind === "open"
      ? t("discussion.scope.openHint")
      : scopeKind === "inquiry"
        ? t("discussion.scope.inquiryHint")
        : t("discussion.scope.selectionHint");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("discussion.contextTitle")}</DialogTitle>
          <DialogDescription>{t("discussion.contextHint")}</DialogDescription>
        </DialogHeader>

        <section className="grid gap-2">
          <p className="text-[0.65rem] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            {t("discussion.scope")}
          </p>
          <div className="grid grid-cols-3 gap-1.5">
            <Button
              type="button"
              size="xs"
              variant={scopeKind === "open" ? "default" : "outline"}
              className="justify-start gap-1.5"
              onClick={() => chooseScope("open")}
            >
              <Globe2 className="size-3" />
              {t("discussion.scope.open")}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={scopeKind === "inquiry" ? "default" : "outline"}
              className="justify-start gap-1.5"
              disabled={selectedObjectIds.length !== 1}
              onClick={() => chooseScope("inquiry")}
            >
              <CircleHelp className="size-3" />
              {t("discussion.scope.inquiry")}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={scopeKind === "selection" ? "default" : "outline"}
              className="justify-start gap-1.5"
              disabled={selectedObjectIds.length === 0}
              onClick={() => chooseScope("selection")}
            >
              <BoxSelect className="size-3" />
              {t("discussion.scope.selection")}
            </Button>
          </div>
          <p className="text-[0.68rem] leading-relaxed text-muted-foreground">
            {scopeHint}
          </p>
          <p className="text-[0.68rem] text-muted-foreground">
            {t("discussion.selectionCount", {
              count: selectedObjectIds.length,
            })}
          </p>
        </section>

        <section className="grid gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[0.65rem] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
              {t("discussion.pinned")}
            </p>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="gap-1.5"
              disabled={selectedObjectIds.length === 0}
              onClick={pinSelection}
            >
              <Pin className="size-3" />
              {t("discussion.pinSelected")}
            </Button>
          </div>
          {pinnedIds.length === 0 ? (
            <p className="text-[0.68rem] text-muted-foreground">
              {t("discussion.pinnedEmpty")}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1">
              {pinnedIds.map((id) => (
                <span
                  key={id}
                  className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-1.5 py-0.5 text-[0.68rem]"
                >
                  <span className="max-w-48 truncate">{titleFor(id)}</span>
                  {pinnedChanged(id) && (
                    <span className="shrink-0 text-[0.55rem] font-medium text-amber-600 dark:text-amber-400">
                      {t("discussion.contextUpdated")}
                    </span>
                  )}
                  <button
                    type="button"
                    className="shrink-0 rounded-sm text-muted-foreground hover:text-foreground"
                    aria-label={t("discussion.unpin")}
                    title={t("discussion.unpin")}
                    onClick={() => unpin(id)}
                  >
                    <X className="size-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </section>

        <section className="grid gap-2">
          <p className="text-[0.65rem] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            {t("discussion.turnRefs")}
          </p>
          {selectedTitles.length === 0 ? (
            <p className="text-[0.68rem] text-muted-foreground">
              {t("discussion.turnRefsEmpty")}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1">
              {selectedTitles.map((title, index) => (
                <span
                  key={`${selectedObjectIds[index]}-${index}`}
                  className="max-w-full truncate rounded-md border border-primary/20 bg-primary/5 px-1.5 py-0.5 text-[0.68rem] text-primary"
                >
                  {title}
                </span>
              ))}
            </div>
          )}
          <p className="text-[0.68rem] leading-relaxed text-muted-foreground">
            {t("discussion.turnRefsHint")}
          </p>
        </section>

        <section className="grid gap-2">
          <p className="text-[0.65rem] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            {t("discussion.contextNextTurn")}
          </p>
          {!manifest ? (
            <p className="text-[0.68rem] text-muted-foreground">
              {t("discussion.contextManifestUnavailable")}
            </p>
          ) : (
            <div className="grid gap-1.5 rounded-lg border border-border/70 bg-muted/20 p-2.5 text-[0.68rem] leading-relaxed text-muted-foreground">
              <div className="flex flex-wrap items-center gap-1.5">
                <Layers className="size-3.5 shrink-0 opacity-70" />
                <span>
                  {t("discussion.contextManifest", {
                    focus: manifest.focusCount,
                    related: manifest.relatedCount,
                  })}
                </span>
                {manifest.truncatedCount > 0 && (
                  <span className="text-amber-600 dark:text-amber-400">
                    {t("discussion.contextManifestTruncated", {
                      count: manifest.truncatedCount,
                    })}
                  </span>
                )}
                {manifest.omittedEvidenceCount > 0 && (
                  <span className="text-amber-600 dark:text-amber-400">
                    {t("discussion.contextManifestOmitted", {
                      count: manifest.omittedEvidenceCount,
                    })}
                  </span>
                )}
                {manifest.unresolvedCount > 0 && (
                  <span className="text-muted-foreground/80">
                    {t("discussion.contextManifestUnresolved", {
                      count: manifest.unresolvedCount,
                    })}
                  </span>
                )}
              </div>

              {manifest.roles.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[0.62rem] font-medium">
                    {t("discussion.contextManifestRoles")}:
                  </span>
                  {manifest.roles.map((role) => (
                    <span
                      key={role.role}
                      className="rounded bg-background/70 px-1 py-0.5 text-[0.62rem]"
                    >
                      {includedAsLabel(role.role)} {role.count}
                    </span>
                  ))}
                </div>
              )}

              {manifest.decision && (
                <div className="grid gap-1 rounded-md bg-background/60 p-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-[0.62rem] font-medium">
                      {t("discussion.contextDecision")}
                    </span>
                    <span className="text-[0.62rem]">
                      {t("discussion.contextDecisionIncluded", {
                        included: manifest.decision.included,
                        total: manifest.decision.total,
                      })}
                    </span>
                  </div>
                  <p className="text-[0.62rem]">
                    {t("discussion.contextDecisionCounts", {
                      options: manifest.decision.optionCount,
                      criteria: manifest.decision.criterionCount,
                      scenarios: manifest.decision.scenarioCount,
                      evidence: manifest.decision.evidenceCount,
                    })}
                  </p>
                  <p className="text-[0.62rem] text-muted-foreground/80">
                    {t("decision.composition")}:{" "}
                    {t(
                      COMPOSITION_LABEL_KEYS[
                        manifest.decision.composition
                      ],
                    )}
                  </p>
                </div>
              )}

              {manifest.tagHints.length > 0 && (
                <div className="grid gap-1">
                  <div className="flex flex-wrap items-center gap-1">
                    <Tag className="size-3 opacity-70" />
                    <span className="text-[0.62rem] font-medium">
                      {t("discussion.contextManifestTags")}:
                    </span>
                    {manifest.tagHints.map(({ tag, count }) => (
                      <span
                        key={tag}
                        className="rounded bg-background/70 px-1 py-0.5 text-[0.62rem]"
                      >
                        #{tag} {count}
                      </span>
                    ))}
                  </div>
                  <p className="text-[0.62rem] text-muted-foreground/80">
                    {t("discussion.contextManifestTagsHint")}
                  </p>
                </div>
              )}

              {manifestWarnings > 0 && (
                <p className="text-[0.62rem] text-amber-600 dark:text-amber-400">
                  {t("discussion.contextManifestTruncatedHint")}
                </p>
              )}
              {manifest.unresolvedCount > 0 && (
                <p className="text-[0.62rem] text-muted-foreground/80">
                  {t("discussion.contextManifestUnresolvedHint")}
                </p>
              )}
            </div>
          )}
        </section>

        <section className="grid gap-2">
          <p className="text-[0.65rem] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            {t("discussion.lastTurn")}
          </p>
          {!lastSnapshot ? (
            <p className="text-[0.68rem] text-muted-foreground">
              {t("discussion.lastTurnEmpty")}
            </p>
          ) : (
            <>
              <p className="text-[0.68rem] leading-relaxed text-muted-foreground">
                {t("discussion.contextActualSnapshot")}
              </p>
              {lastSnapshot.includedObjects?.length ? (
                <div className="grid gap-1.5">
                  {lastSnapshot.includedObjects.map((item) => {
                    const snapshotObject = snapshotObjectById.get(
                      item.objectId,
                    );
                    return (
                      <details
                        key={`${item.objectId}-${item.includedAs}`}
                        className="rounded-lg border border-border/70 bg-card/70 px-2.5 py-2"
                      >
                        <summary className="flex cursor-pointer items-center gap-1.5 text-[0.7rem]">
                          <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[0.55rem] font-medium tracking-wide text-muted-foreground uppercase">
                            {includedAsLabel(item.includedAs)}
                          </span>
                          {snapshotObject && (
                            <span className="shrink-0 text-[0.55rem] text-muted-foreground/80">
                              {t(objectTypeLabelKey(snapshotObject.type))}
                            </span>
                          )}
                          <span className="min-w-0 flex-1 truncate font-medium">
                            {snapshotObject?.title ?? titleFor(item.objectId)}
                          </span>
                        </summary>
                        {snapshotObject ? (
                          <div className="mt-2 grid gap-1.5 text-[0.66rem] leading-relaxed text-muted-foreground">
                            <p className="max-h-40 overflow-y-auto whitespace-pre-wrap">
                              {snapshotObject.excerpt ||
                                t("discussion.contextEmptyBody")}
                            </p>
                            {snapshotDetailsLabel(snapshotObject.details) && (
                              <p className="text-muted-foreground/80">
                                {snapshotDetailsLabel(snapshotObject.details)}
                              </p>
                            )}
                            {snapshotObject.tags?.length ? (
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="font-medium">
                                  {t("discussion.contextTags")}
                                </span>
                                {snapshotObject.tags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="rounded bg-muted px-1 py-0.5 text-[0.62rem]"
                                  >
                                    #{tag}
                                  </span>
                                ))}
                              </div>
                            ) : null}
                            {snapshotObject.annotations?.length ? (
                              <div className="grid gap-0.5">
                                <span className="font-medium">
                                  {t("discussion.contextAnnotations")}
                                </span>
                                <ul className="grid gap-0.5">
                                  {snapshotObject.annotations.map(
                                    (annotation, index) => (
                                      <li
                                        key={`${index}-${annotation.text}`}
                                        className="line-clamp-3"
                                      >
                                        • {annotation.text}
                                      </li>
                                    ),
                                  )}
                                </ul>
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <p className="mt-2 text-[0.66rem] text-muted-foreground">
                            {t("discussion.contextSnapshotMissingContent")}
                          </p>
                        )}
                      </details>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[0.68rem] text-muted-foreground">
                  {t("discussion.lastTurnEmpty")}
                </p>
              )}

              {budget && (
                <div className="grid gap-1 rounded-lg bg-muted/30 p-2 text-[0.66rem] leading-relaxed text-muted-foreground">
                  <div className="flex justify-between">
                    <span>{t("discussion.contextObjects")}</span>
                    <span>
                      {lastSnapshot.objects?.length ?? 0} / {budget.maxObjects}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>{t("discussion.contextMessages")}</span>
                    <span>
                      {lastSnapshot.recentMessages?.length ?? 0} /{" "}
                      {budget.maxMessages}
                    </span>
                  </div>
                  <div>
                    {t("discussion.contextBodyChars", {
                      used:
                        budget.usedBodyChars !== undefined
                          ? budget.usedBodyChars
                          : t("discussion.contextUnknown"),
                      max: budget.maxBodyChars ?? budget.contextCharLimit,
                    })}
                  </div>
                  {budget.maxAnnotationChars !== undefined && (
                    <div>
                      {t("discussion.contextAnnotationChars", {
                        used:
                          budget.usedAnnotationChars !== undefined
                            ? budget.usedAnnotationChars
                            : t("discussion.contextUnknown"),
                        max: budget.maxAnnotationChars,
                      })}
                    </div>
                  )}
                  {(budget.truncatedObjectIds?.length ?? 0) > 0 && (
                    <p>
                      {t("discussion.contextTruncatedObjects", {
                        count: budget.truncatedObjectIds.length,
                      })}
                    </p>
                  )}
                  {(budget.truncatedMessageIds?.length ?? 0) > 0 && (
                    <p>
                      {t("discussion.contextTruncatedMessages", {
                        count: budget.truncatedMessageIds.length,
                      })}
                    </p>
                  )}
                  {(budget.truncatedFields?.length ?? 0) > 0 && (
                    <p>
                      {t("discussion.contextTruncatedFields", {
                        count: budget.truncatedFields?.length ?? 0,
                      })}
                    </p>
                  )}
                  {(budget.omittedEvidenceObjectIds?.length ?? 0) > 0 && (
                    <p className="text-amber-600 dark:text-amber-400">
                      {t("discussion.basisOmittedEvidence", {
                        count: budget.omittedEvidenceObjectIds?.length ?? 0,
                      })}
                    </p>
                  )}
                </div>
              )}

              {lastSnapshot.recentMessages?.length ? (
                <details className="rounded-lg border border-border/70 bg-card/70 px-2.5 py-2">
                  <summary className="cursor-pointer text-[0.7rem] font-medium">
                    {t("discussion.contextIncludedMessages", {
                      count: lastSnapshot.recentMessages.length,
                    })}
                  </summary>
                  <div className="mt-2 grid gap-2">
                    {lastSnapshot.recentMessages.map((message, index) => (
                      <div
                        key={`${index}-${message.content.slice(0, 24)}`}
                        className="grid gap-0.5 text-[0.66rem] leading-relaxed text-muted-foreground"
                      >
                        <span className="font-medium">
                          {message.role === "user"
                            ? t("discussion.roleUser")
                            : t("discussion.roleAssistant")}
                        </span>
                        <p className="max-h-32 overflow-y-auto whitespace-pre-wrap">
                          {message.content}
                        </p>
                      </div>
                    ))}
                  </div>
                </details>
              ) : null}
            </>
          )}
        </section>

        {error && (
          <p className="rounded-md border border-destructive/25 bg-destructive/5 px-2 py-1.5 text-xs text-destructive">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={saving || !discussion}
            onClick={() => void save()}
          >
            {t("discussion.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function snapshotDetailsLabel(
  details: NonNullable<
    DiscussionContextSnapshot["objects"]
  >[number]["details"],
): string | null {
  if (!details || details.kind === "none") return null;
  if ("status" in details) return `${details.kind} · ${details.status}`;
  if (details.kind === "evidence") {
    return `evidence · ${details.evidence.sourceKind}`;
  }
  return details.kind;
}
