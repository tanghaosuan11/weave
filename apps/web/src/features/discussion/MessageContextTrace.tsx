import type { ReactNode } from "react";
import type {
  DiscussionContextSnapshot,
  OutcomeCapturedFrom,
} from "@thinking/core";
import {
  objectTypeLabelKey,
  relationTypeLabelKey,
} from "../knowledge/object-type-meta";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n, type MessageKey } from "../../i18n";

interface MessageContextTraceProps {
  snapshot: DiscussionContextSnapshot;
  discussionId: string;
  onLocateObjects?: (objectIds: string[]) => void;
}

type IncludedAs = NonNullable<
  DiscussionContextSnapshot["includedObjects"]
>[number]["includedAs"];

const INCLUDED_AS_LABEL_KEYS: Record<IncludedAs, MessageKey> = {
  root: "discussion.includedAs.root",
  pinned: "discussion.includedAs.pinned",
  turn_reference: "discussion.includedAs.turnReference",
  related: "discussion.includedAs.related",
  search_result: "discussion.includedAs.searchResult",
};

function includedAsLabelKey(role: IncludedAs): MessageKey {
  return INCLUDED_AS_LABEL_KEYS[role];
}

function shortRevision(revision: string | undefined): string {
  return revision ? revision.slice(0, 8) : "—";
}

function outcomeCategoryLabelKey(
  capturedFrom: OutcomeCapturedFrom,
): MessageKey {
  if (capturedFrom.kind === "decision_analysis") {
    return "discussion.outcomeCategory.decisionAnalysis";
  }
  switch (capturedFrom.category) {
    case "userAsserted":
      return "discussion.outcomeCategory.userAsserted";
    case "aiSuggested":
      return "discussion.outcomeCategory.aiSuggested";
    case "unresolved":
      return "discussion.outcomeCategory.unresolved";
  }
}

/**
 * Review the exact application-side context recorded for one AI turn.
 * Inclusion is not proof that the model used an object, and it is never proof
 * that the object supports the answer.
 */
export function MessageContextTrace({
  snapshot,
  discussionId,
  onLocateObjects,
}: MessageContextTraceProps) {
  const { t } = useI18n();
  const requestDiscussionFocus = useCanvasUI(
    (s) => s.requestDiscussionFocus,
  );
  const objectById = new Map(
    (snapshot.objects ?? []).map((object) => [object.objectId, object]),
  );
  const included = snapshot.includedObjects ?? [];
  const relations = snapshot.relations ?? [];
  const messages = snapshot.recentMessages ?? [];
  const outcomes = snapshot.outcomes ?? [];
  const summary = snapshot.summary;
  const budget = snapshot.budget;
  const truncatedObjectCount =
    budget?.truncatedObjectIds?.length ?? 0;
  const truncatedMessageCount =
    budget?.truncatedMessageIds?.length ?? 0;
  const truncatedFieldCount = budget?.truncatedFields?.length ?? 0;
  const truncatedOutcomeCount = budget?.truncatedOutcomeIds?.length ?? 0;
  const truncatedCount =
    truncatedObjectCount +
    truncatedMessageCount +
    truncatedFieldCount +
    truncatedOutcomeCount;
  const omittedEvidenceCount =
    budget?.omittedEvidenceObjectIds?.length ?? 0;
  const scopeLabel =
    snapshot.scope?.kind === "inquiry"
      ? t("discussion.scope.inquiry")
      : snapshot.scope?.kind === "selection"
        ? t("discussion.scope.selection")
        : t("discussion.scope.open");
  const titleFor = (objectId: string) =>
    objectById.get(objectId)?.title ?? t("discussion.contextTraceMissingTitle");

  return (
    <details className="mt-2 rounded-md border border-border/60 bg-muted/20 px-2.5 py-2">
      <summary className="flex cursor-pointer flex-wrap items-center gap-1.5 text-[0.68rem] font-medium text-muted-foreground">
        <span>{t("discussion.basis")}</span>
        <span className="font-normal">
          ·{" "}
          {t("discussion.contextTraceSummary", {
            objects: snapshot.objects?.length ?? 0,
            messages: messages.length,
          })}
        </span>
        {truncatedCount > 0 && (
          <span className="rounded bg-amber-500/10 px-1 py-0.5 text-[0.58rem] font-normal text-amber-700 dark:text-amber-400">
            {t("discussion.contextTraceTruncated", {
              count: truncatedCount,
            })}
          </span>
        )}
      </summary>

      <div className="mt-1.5 grid gap-2 text-[0.66rem] leading-relaxed text-muted-foreground">
        <p className="rounded-md border border-border/60 bg-background/60 px-2 py-1.5 text-[0.62rem]">
          {t("discussion.contextTraceHint")}
        </p>

        <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
          <span>
            {t("discussion.basisScope")}：{scopeLabel}
          </span>
          <span>{t("discussion.contextTraceCounts", {
            objects: snapshot.objects?.length ?? 0,
            messages: messages.length,
            relations: relations.length,
          })}</span>
          {snapshot.contextBuilderVersion && (
            <span className="col-span-2 text-[0.58rem] text-muted-foreground/60">
              {t("discussion.contextTraceBuilder", {
                version: snapshot.contextBuilderVersion,
              })}
            </span>
          )}
        </div>

        <TraceSection
          title={t("discussion.contextTraceIncluded")}
          count={included.length}
        >
          {included.length === 0 ? (
            <p>{t("discussion.contextTraceNone")}</p>
          ) : (
            <ul className="grid min-w-0 max-h-56 gap-0.5 overflow-x-hidden overflow-y-auto pr-0.5">
              {included.map((item) => {
                const object = objectById.get(item.objectId);
                return (
                  <li key={`${item.objectId}-${item.includedAs}`} className="min-w-0">
                    <button
                      type="button"
                      className="flex w-full min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-background/70"
                      onClick={() => onLocateObjects?.([item.objectId])}
                      title={t("discussion.contextTraceLocate")}
                    >
                      <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[0.54rem] font-medium">
                        {t(includedAsLabelKey(item.includedAs))}
                      </span>
                      {object && (
                        <span className="shrink-0 text-[0.55rem] text-muted-foreground/70">
                          {t(objectTypeLabelKey(object.type))}
                        </span>
                      )}
                      <span className="min-w-0 flex-1 truncate text-foreground/80">
                        {object?.title ?? titleFor(item.objectId)}
                      </span>
                      {object && (
                        <span className="shrink-0 text-[0.55rem] text-muted-foreground/60">
                          {shortRevision(object.revision)}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </TraceSection>

        {relations.length > 0 && (
          <TraceSection
            title={t("discussion.contextTraceRelations")}
            count={relations.length}
          >
            <ul className="grid min-w-0 max-h-40 gap-0.5 overflow-x-hidden overflow-y-auto pr-0.5">
              {relations.map((relation) => (
                <li key={relation.relationId} className="min-w-0">
                  <button
                    type="button"
                    className="flex w-full min-w-0 items-center gap-1 rounded px-1 py-0.5 text-left hover:bg-background/70"
                    onClick={() =>
                      onLocateObjects?.([
                        relation.sourceObjectId,
                        relation.targetObjectId,
                      ])
                    }
                    title={t("discussion.contextTraceLocate")}
                  >
                    <span className="min-w-0 flex-1 truncate text-foreground/80">
                      {titleFor(relation.sourceObjectId)} →{" "}
                      {titleFor(relation.targetObjectId)}
                    </span>
                    <span className="shrink-0 text-[0.58rem]">
                      {t(relationTypeLabelKey(relation.type))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </TraceSection>
        )}

        {messages.length > 0 && (
          <TraceSection
            title={t("discussion.contextTraceMessages")}
            count={messages.length}
          >
            <ul className="grid min-w-0 max-h-48 gap-1 overflow-x-hidden overflow-y-auto pr-0.5">
              {messages.map((message) => (
                <li key={message.messageId} className="min-w-0">
                  <button
                    type="button"
                    className="grid w-full min-w-0 gap-0.5 rounded border border-border/50 bg-background/40 px-1.5 py-1 text-left hover:bg-background/70"
                    onClick={() =>
                      requestDiscussionFocus(discussionId, message.messageId)
                    }
                    title={t("discussion.contextTraceOpenMessage")}
                  >
                    <span className="text-[0.56rem] font-medium text-foreground/70">
                      {message.role === "user"
                        ? t("discussion.roleUser")
                        : t("discussion.roleAssistant")}
                    </span>
                    <span className="min-w-0 break-words text-[0.62rem] [overflow-wrap:anywhere] line-clamp-2">
                      {message.content}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </TraceSection>
        )}

        {outcomes.length > 0 && (
          <TraceSection
            title={t("discussion.contextTraceOutcomes")}
            count={outcomes.length}
          >
            <ul className="grid min-w-0 gap-1">
              {outcomes.map((outcome) => (
                <li
                  key={outcome.outcomeId}
                  className="grid min-w-0 gap-0.5 rounded border border-border/50 bg-background/40 px-1.5 py-1"
                >
                  <span className="text-[0.56rem] font-medium text-foreground/70">
                    {t(outcomeCategoryLabelKey(outcome.capturedFrom))}
                    {" · "}
                    {t("discussion.contextTraceOutcomeSources", {
                      count: outcome.sourceMessageIds.length,
                    })}
                  </span>
                  <span className="min-w-0 break-words text-[0.62rem] [overflow-wrap:anywhere] line-clamp-2">
                    {outcome.text}
                  </span>
                </li>
              ))}
            </ul>
          </TraceSection>
        )}

        {summary && (
          <TraceSection
            title={t("discussion.contextTraceSummaryTitle")}
            count={summary.userAsserted.length +
              summary.aiSuggested.length +
              summary.unresolved.length}
          >
            <div className="grid gap-1 rounded border border-border/50 bg-background/40 px-1.5 py-1">
              <p className="min-w-0 break-words [overflow-wrap:anywhere] line-clamp-2">
                {summary.overview}
              </p>
              <p className="text-[0.58rem]">
                {t("discussion.contextTraceSummaryCounts", {
                  asserted: summary.userAsserted.length,
                  suggested: summary.aiSuggested.length,
                  unresolved: summary.unresolved.length,
                })}
              </p>
            </div>
          </TraceSection>
        )}

        {(budget || truncatedCount > 0 || omittedEvidenceCount > 0) && (
          <TraceSection
            title={t("discussion.contextTraceBudget")}
            count={truncatedCount + omittedEvidenceCount}
          >
            <div className="grid gap-0.5 rounded border border-border/50 bg-background/40 px-1.5 py-1 text-[0.6rem]">
              {budget && (
                <>
                  <span>
                    {t("discussion.contextTraceBudgetObjects", {
                      used: snapshot.objects?.length ?? 0,
                      max: budget.maxObjects,
                    })}
                  </span>
                  <span>
                    {t("discussion.contextTraceBudgetMessages", {
                      used: messages.length,
                      max: budget.maxMessages,
                    })}
                  </span>
                </>
              )}
              {truncatedObjectCount > 0 && (
                <span className="text-amber-700 dark:text-amber-400">
                  {t("discussion.contextTraceTruncatedObjects", {
                    count: truncatedObjectCount,
                  })}
                </span>
              )}
              {truncatedMessageCount > 0 && (
                <span className="text-amber-700 dark:text-amber-400">
                  {t("discussion.contextTraceTruncatedMessages", {
                    count: truncatedMessageCount,
                  })}
                </span>
              )}
              {truncatedFieldCount > 0 && (
                <span className="text-amber-700 dark:text-amber-400">
                  {t("discussion.contextTraceTruncatedFields", {
                    count: truncatedFieldCount,
                  })}
                </span>
              )}
              {truncatedOutcomeCount > 0 && (
                <span className="text-amber-700 dark:text-amber-400">
                  {t("discussion.contextTraceTruncatedOutcomes", {
                    count: truncatedOutcomeCount,
                  })}
                </span>
              )}
              {omittedEvidenceCount > 0 && (
                <span className="text-amber-700 dark:text-amber-400">
                  {t("discussion.basisOmittedEvidence", {
                    count: omittedEvidenceCount,
                  })}
                </span>
              )}
            </div>
          </TraceSection>
        )}
      </div>
    </details>
  );
}

function TraceSection({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-1">
      <div className="flex items-center gap-1.5">
        <span className="text-[0.6rem] font-medium text-foreground/70">
          {title}
        </span>
        <span className="text-[0.56rem] text-muted-foreground/70">
          {count}
        </span>
      </div>
      {children}
    </section>
  );
}
