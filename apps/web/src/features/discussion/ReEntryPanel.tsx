import {
  BookmarkCheck,
  FileDiff,
  GitPullRequest,
  HelpCircle,
  History,
  Link2,
  LocateFixed,
} from "lucide-react";
import { useI18n } from "../../i18n";
import { relationTypeLabelKey } from "../knowledge/object-type-meta";
import { Button } from "@/components/ui/button";
import type { ReEntryState } from "./re-entry";

export interface ReEntryPanelProps {
  state: ReEntryState;
  onLocateObjects: (objectIds: string[]) => void;
}

export function ReEntryPanel({
  state,
  onLocateObjects,
}: ReEntryPanelProps) {
  const { t } = useI18n();
  if (!state.hasContent) return null;

  return (
    <section className="rounded-lg border border-primary/15 bg-primary/[0.025] p-3">
      <div className="flex items-center gap-2">
        <History className="size-3.5 text-primary/80" />
        <span className="text-xs font-medium">
          {t("discussion.reentryTitle")}
        </span>
      </div>
      <p className="mt-1 text-[0.65rem] leading-relaxed text-muted-foreground">
        {t("discussion.reentryHint")}
      </p>

      <div className="mt-2 grid gap-2">
        {state.newOutcomes.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 text-[0.65rem] font-medium text-muted-foreground">
              <BookmarkCheck className="size-3" />
              {t("discussion.reentryNewOutcomes", {
                count: state.newOutcomes.length,
              })}
            </div>
            <ul className="mt-1 grid gap-0.5">
              {state.newOutcomes.slice(0, 3).map((outcome) => (
                <li
                  key={outcome.id}
                  className="line-clamp-2 text-[0.68rem] leading-relaxed text-muted-foreground"
                >
                  • {outcome.text}
                </li>
              ))}
              {state.newOutcomes.length > 3 && (
                <li className="text-[0.62rem] text-muted-foreground/70">
                  {t("discussion.reentryMore", {
                    count: state.newOutcomes.length - 3,
                  })}
                </li>
              )}
            </ul>
          </div>
        )}

        {state.unresolved.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 text-[0.65rem] font-medium text-muted-foreground">
              <HelpCircle className="size-3" />
              {t("discussion.reentryUnresolved", {
                count: state.unresolved.length,
              })}
            </div>
            <ul className="mt-1 grid gap-0.5">
              {state.unresolved.slice(0, 3).map((claim, index) => (
                <li
                  key={`${index}-${claim.text}`}
                  className="line-clamp-2 text-[0.68rem] leading-relaxed text-muted-foreground"
                >
                  • {claim.text}
                </li>
              ))}
              {state.unresolved.length > 3 && (
                <li className="text-[0.62rem] text-muted-foreground/70">
                  {t("discussion.reentryMore", {
                    count: state.unresolved.length - 3,
                  })}
                </li>
              )}
            </ul>
          </div>
        )}

        {state.pendingProposals.length > 0 && (
          <div className="rounded-md border border-border/60 bg-card/60 px-2 py-1.5">
            <div className="flex items-center gap-1.5 text-[0.65rem] font-medium text-muted-foreground">
              <GitPullRequest className="size-3" />
              {t("discussion.reentryPendingProposals", {
                count: state.pendingProposals.length,
              })}
            </div>
            <p className="mt-0.5 text-[0.62rem] leading-relaxed text-muted-foreground/80">
              {t("discussion.reentryPendingProposalsHint")}
            </p>
          </div>
        )}

        {state.objectChanges.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 text-[0.65rem] font-medium text-muted-foreground">
              <FileDiff className="size-3" />
              {t("discussion.reentryChangedObjects", {
                count: state.objectChanges.length,
              })}
            </div>
            <ul className="mt-1 grid gap-0.5">
              {state.objectChanges.slice(0, 5).map((change) => (
                <li
                  key={change.objectId}
                  className="flex items-center gap-1.5 text-[0.68rem] text-muted-foreground"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {change.title}
                  </span>
                  <span className="shrink-0 text-[0.62rem] text-muted-foreground/70">
                    {change.kind === "changed"
                      ? t("discussion.reentryChanged")
                      : t("discussion.reentryNotOnBoard")}
                  </span>
                  {change.kind === "changed" && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title={t("discussion.reentryLocate")}
                      aria-label={t("discussion.reentryLocate")}
                      onClick={() => onLocateObjects([change.objectId])}
                    >
                      <LocateFixed />
                    </Button>
                  )}
                </li>
              ))}
              {state.objectChanges.length > 5 && (
                <li className="text-[0.62rem] text-muted-foreground/70">
                  {t("discussion.reentryMore", {
                    count: state.objectChanges.length - 5,
                  })}
                </li>
              )}
            </ul>
          </div>
        )}

        {state.relationChanges.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 text-[0.65rem] font-medium text-muted-foreground">
              <Link2 className="size-3" />
              {t("discussion.reentryChangedRelations", {
                count: state.relationChanges.length,
              })}
            </div>
            <ul className="mt-1 grid gap-0.5">
              {state.relationChanges.slice(0, 5).map((change) => (
                <li
                  key={change.relationId}
                  className="flex items-center gap-1.5 text-[0.68rem] text-muted-foreground"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {change.sourceTitle} → {change.targetTitle} ·{" "}
                    {t(relationTypeLabelKey(change.type))}
                  </span>
                  <span className="shrink-0 text-[0.62rem] text-muted-foreground/70">
                    {change.kind === "changed"
                      ? t("discussion.reentryChanged")
                      : t("discussion.reentryNotVisible")}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    title={t("discussion.reentryLocate")}
                    aria-label={t("discussion.reentryLocate")}
                    onClick={() =>
                      onLocateObjects([
                        change.sourceObjectId,
                        change.targetObjectId,
                      ])
                    }
                  >
                    <LocateFixed />
                  </Button>
                </li>
              ))}
              {state.relationChanges.length > 5 && (
                <li className="text-[0.62rem] text-muted-foreground/70">
                  {t("discussion.reentryMore", {
                    count: state.relationChanges.length - 5,
                  })}
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
