import { useEffect, useMemo, useState } from "react";
import type {
  BoardSnapshot,
  Discussion,
  DiscussionContextSnapshot,
  DiscussionScope,
} from "@thinking/core";
import { BoxSelect, CircleHelp, Globe2, Pin, X } from "lucide-react";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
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

interface DiscussionContextDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  discussion: Discussion | null;
  selectedObjectIds: string[];
  snapshot: BoardSnapshot | null | undefined;
  lastSnapshot?: DiscussionContextSnapshot | null;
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
            {t("discussion.lastTurn")}
          </p>
          {!lastSnapshot?.includedObjects?.length ? (
            <p className="text-[0.68rem] text-muted-foreground">
              {t("discussion.lastTurnEmpty")}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap gap-1">
                {lastSnapshot.includedObjects.map((item) => (
                  <span
                    key={`${item.objectId}-${item.includedAs}`}
                    className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/70 bg-muted/30 px-1.5 py-0.5 text-[0.68rem]"
                  >
                    <span className="shrink-0 text-[0.58rem] font-medium tracking-wide text-muted-foreground uppercase">
                      {includedAsLabel(item.includedAs)}
                    </span>
                    <span className="max-w-48 truncate">
                      {titleFor(item.objectId)}
                    </span>
                  </span>
                ))}
              </div>
              {(lastSnapshot.budget?.truncatedObjectIds.length ?? 0) > 0 && (
                <p className="text-[0.68rem] text-muted-foreground">
                  {t("discussion.lastTurnTruncated", {
                    count:
                      lastSnapshot.budget?.truncatedObjectIds.length ?? 0,
                  })}
                </p>
              )}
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
