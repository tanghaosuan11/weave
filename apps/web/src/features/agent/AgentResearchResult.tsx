import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  LoaderCircle,
  MessageSquarePlus,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useI18n, type MessageKey } from "../../i18n";
import { useCanvasUI } from "../../state/canvas-ui";
import { agentApi } from "./agent-gateway";
import { describeAgentEvidenceRef } from "./agent-evidence";
import { PromoteFindingDialog } from "./PromoteFindingDialog";
import type {
  AgentEvidenceRecordDto,
  AgentResearchEvidenceLinkDto,
  AgentResearchEvidenceRelation,
  AgentResearchEvidenceSufficiency,
  AgentResearchFindingBasis,
  AgentResearchFindingDto,
  AgentResearchResultDto,
} from "./agent-types";

export interface AgentResearchResultContext {
  runId: string;
  discussionId?: string;
  focusMessageId?: string;
  evidenceRecords?: AgentEvidenceRecordDto[];
}

type FindingReviewDecision = "accept" | "challenge" | "need_evidence";

function basisKey(basis: AgentResearchFindingBasis): MessageKey {
  switch (basis) {
    case "source_reported":
      return "agent.result.basis.source_reported";
    case "synthesis":
      return "agent.result.basis.synthesis";
    case "inference":
      return "agent.result.basis.inference";
  }
}

function relationKey(relation: AgentResearchEvidenceRelation): MessageKey {
  switch (relation) {
    case "supports":
      return "agent.result.relation.supports";
    case "challenges":
      return "agent.result.relation.challenges";
    case "qualifies":
      return "agent.result.relation.qualifies";
    case "context":
      return "agent.result.relation.context";
  }
}

function sufficiencyKey(
  sufficiency: AgentResearchEvidenceSufficiency,
): MessageKey {
  switch (sufficiency) {
    case "sufficient":
      return "agent.result.sufficiency.sufficient";
    case "partial":
      return "agent.result.sufficiency.partial";
    case "insufficient":
      return "agent.result.sufficiency.insufficient";
    case "not_assessed":
      return "agent.result.sufficiency.not_assessed";
  }
}

function reviewDecisionKey(decision: FindingReviewDecision): MessageKey {
  switch (decision) {
    case "accept":
      return "agent.review.accept";
    case "challenge":
      return "agent.review.challenge";
    case "need_evidence":
      return "agent.review.needEvidence";
  }
}

function formatObservedAt(timestamp: number, locale: string): string {
  return new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(timestamp));
}

function EvidenceLinkItem({
  link,
  record,
  locale,
}: {
  link: AgentResearchEvidenceLinkDto;
  record: AgentEvidenceRecordDto | undefined;
  locale: string;
}) {
  const { t } = useI18n();
  const description = describeAgentEvidenceRef(link.ref);
  const version = record?.revision ?? description.version;
  return (
    <li className="grid gap-1 rounded-md border border-border/60 bg-muted/15 p-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <Badge variant="outline" className="text-[0.56rem]">
          {t(relationKey(link.relation))}
        </Badge>
        <span className="text-[0.62rem] font-medium text-foreground/80">
          {description.label}
        </span>
        {record && (
          <Badge variant="secondary" className="text-[0.56rem]">
            {t("agent.result.unverifiedObservation")}
          </Badge>
        )}
      </div>
      <code className="break-all rounded bg-muted px-1 py-0.5 text-[0.58rem]">
        {link.ref}
      </code>
      {link.note && (
        <p className="break-words text-[0.62rem] text-muted-foreground">
          {link.note}
        </p>
      )}
      {record ? (
        <>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.6rem] text-muted-foreground">
            <span>
              {t("agent.result.sourceVersion")}:{" "}
              <code title={version}>
                {version
                  ? version.length > 20
                    ? `${version.slice(0, 16)}…`
                    : version
                  : "—"}
              </code>
            </span>
            <span>
              {t("agent.result.observedAt", {
                time: formatObservedAt(record.observedAt, locale),
              })}
            </span>
            <span>{record.toolId}</span>
            <span>{record.sourceType}</span>
            {record.truncated && (
              <Badge variant="outline" className="text-[0.56rem]">
                {t("agent.result.sourceTruncated")}
              </Badge>
            )}
            {record.excerptTruncated && (
              <Badge variant="outline" className="text-[0.56rem]">
                {t("agent.result.excerptTruncated")}
              </Badge>
            )}
          </div>
          {record.excerpt ? (
            <details className="rounded border border-border/50 bg-background/40 px-1.5 py-1">
              <summary className="cursor-pointer text-[0.62rem] font-medium text-muted-foreground">
                {t("agent.result.evidenceExcerpt")}
              </summary>
              <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[0.6rem] text-muted-foreground">
                {record.excerpt}
              </pre>
            </details>
          ) : (
            <p className="text-[0.6rem] text-muted-foreground">
              {t("agent.result.noExcerpt")}
            </p>
          )}
        </>
      ) : (
        <p className="text-[0.62rem] text-amber-700 dark:text-amber-300">
          {t("agent.result.evidenceRecordMissing")}
        </p>
      )}
    </li>
  );
}

export function AgentResearchResultView({
  result,
  context,
  showSummary = true,
}: {
  result: AgentResearchResultDto;
  context?: AgentResearchResultContext;
  showSummary?: boolean;
}) {
  const { t, locale } = useI18n();
  const openDiscussionWithDraft = useCanvasUI(
    (state) => state.openDiscussionWithDraft,
  );
  const [promotingFinding, setPromotingFinding] =
    useState<AgentResearchFindingDto | null>(null);
  const evidenceByRef = useMemo(
    () =>
      new Map(
        (context?.evidenceRecords ?? []).map((record) => [
          record.ref,
          record,
        ]),
      ),
    [context?.evidenceRecords],
  );

  function seedReview(
    finding: AgentResearchFindingDto,
    decision: FindingReviewDecision,
  ) {
    if (!context?.discussionId) return;
    const statement =
      finding.statement.length > 400
        ? `${finding.statement.slice(0, 399)}…`
        : finding.statement;
    const text = t("agent.review.draft", {
      runId: context.runId.slice(0, 8),
      findingId: finding.id,
      decision: t(reviewDecisionKey(decision)),
      statement,
    });
    openDiscussionWithDraft({
      discussionId: context.discussionId,
      text,
      ...(context.focusMessageId
        ? { focusMessageId: context.focusMessageId }
        : {}),
    });
  }

  return (
    <div className="grid gap-2 text-xs">
      {showSummary && (
        <p className="whitespace-pre-wrap break-words leading-relaxed">
          {result.summary}
        </p>
      )}
      <p className="text-[0.62rem] leading-relaxed text-muted-foreground">
        {t("agent.result.notEvidenceHint")}
      </p>
      <div className="grid gap-1.5">
        <h5 className="text-[0.62rem] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
          {t("agent.result.findingsTitle", {
            count: result.findings.length,
          })}
        </h5>
        {result.findings.length === 0 ? (
          <p className="text-[0.65rem] text-muted-foreground">
            {t("agent.result.noFindings")}
          </p>
        ) : (
          <ul className="grid gap-1.5">
            {result.findings.map((finding) => (
              <li
                key={finding.id}
                className="grid gap-1 rounded-md border border-border/70 bg-background/50 p-2"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <code className="rounded bg-muted px-1 py-0.5 text-[0.62rem]">
                    {finding.id}
                  </code>
                  <Badge variant="outline" className="text-[0.58rem]">
                    {t(basisKey(finding.basis))}
                  </Badge>
                  <Badge variant="secondary" className="text-[0.58rem]">
                    {t(sufficiencyKey(finding.evidenceSufficiency))}
                  </Badge>
                </div>
                <p className="whitespace-pre-wrap break-words leading-relaxed">
                  {finding.statement}
                </p>
                <div className="grid gap-0.5">
                  <span className="text-[0.6rem] font-medium text-muted-foreground">
                    {t("agent.result.evidenceLinks")}
                  </span>
                  {finding.evidenceLinks.length === 0 ? (
                    <span className="text-[0.62rem] text-muted-foreground">
                      {t("agent.result.noEvidenceLinks")}
                    </span>
                  ) : (
                    <ul className="grid gap-1">
                      {finding.evidenceLinks.map((link, index) => (
                        <EvidenceLinkItem
                          key={`${link.ref}:${index}`}
                          link={link}
                          record={evidenceByRef.get(link.ref)}
                          locale={locale}
                        />
                      ))}
                    </ul>
                  )}
                </div>
                {finding.limitations && finding.limitations.length > 0 && (
                  <div className="grid gap-0.5">
                    <span className="text-[0.6rem] font-medium text-muted-foreground">
                      {t("agent.result.findingLimitations")}
                    </span>
                    <ul className="list-disc pl-4 text-[0.62rem] text-muted-foreground">
                      {finding.limitations.map((limitation, index) => (
                        <li key={`${finding.id}:limitation:${index}`}>
                          {limitation}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {context?.discussionId && (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => seedReview(finding, "accept")}
                    >
                      <CheckCircle2 data-icon="inline-start" />
                      {t("agent.review.accept")}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => seedReview(finding, "challenge")}
                    >
                      <AlertTriangle data-icon="inline-start" />
                      {t("agent.review.challenge")}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => seedReview(finding, "need_evidence")}
                    >
                      <MessageSquarePlus data-icon="inline-start" />
                      {t("agent.review.needEvidence")}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => setPromotingFinding(finding)}
                    >
                      <TrendingUp data-icon="inline-start" />
                      {t("agent.promote.action")}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {result.limitations.length > 0 && (
        <div className="grid gap-0.5">
          <h5 className="text-[0.62rem] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
            {t("agent.result.limitations")}
          </h5>
          <ul className="list-disc pl-4 text-[0.65rem] text-muted-foreground">
            {result.limitations.map((limitation, index) => (
              <li key={`limitation:${index}`}>{limitation}</li>
            ))}
          </ul>
        </div>
      )}
      {result.openQuestions.length > 0 && (
        <div className="grid gap-0.5">
          <h5 className="text-[0.62rem] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
            {t("agent.result.openQuestions")}
          </h5>
          <ul className="list-disc pl-4 text-[0.65rem]">
            {result.openQuestions.map((question, index) => (
              <li key={`question:${index}`}>{question}</li>
            ))}
          </ul>
        </div>
      )}
      {context?.discussionId && (
        <PromoteFindingDialog
          runId={context.runId}
          finding={promotingFinding}
          evidenceRecords={context.evidenceRecords}
          onOpenChange={(next) => {
            if (!next) setPromotingFinding(null);
          }}
        />
      )}
    </div>
  );
}

/**
 * Discussion-message entry pointing at the Run's immutable Research Result.
 * Message content is only a readable projection; the Run payload is loaded
 * from the Run API rather than duplicated in the message.
 */
export function AgentResearchResultMessage({
  runId,
  messageId,
}: {
  runId: string;
  messageId?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState<
    Awaited<ReturnType<typeof agentApi.getRun>> | null
  >(null);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    setOpen(false);
    setLoading(false);
    setFailed(false);
    setRun(null);
    setLoadAttempt(0);
  }, [runId]);

  useEffect(() => {
    // Do not put `loading` in the dependency list: setting it to true would
    // immediately run the cleanup, mark the request as cancelled, and leave
    // the component stuck on the loading message forever.
    if (!open || run) return;
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    void agentApi
      .getRun(runId)
      .then((loaded) => {
        if (!cancelled) setRun(loaded);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, runId, loadAttempt]);

  function retry() {
    setRun(null);
    setFailed(false);
    setLoadAttempt((value) => value + 1);
  }

  const result = run?.resultRefs.researchResult;
  const discussionId = run?.taskManifest.initialScope.discussionId;
  const focusMessageId =
    messageId ??
    (discussionId
      ? run?.resultRefs.discussionMessages?.find(
          (link) => link.discussionId === discussionId,
        )?.messageId
      : undefined);
  return (
    <details
      className="mt-2 rounded-md border border-primary/20 bg-primary/[0.03] px-2.5 py-2"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="flex cursor-pointer items-center gap-1.5 text-[0.68rem] font-medium text-foreground/80">
        <Bot className="size-3 shrink-0 text-primary" />
        {t("agent.result.entry", { runId: runId.slice(0, 8) })}
      </summary>
      <div className="mt-2">
        {loading ? (
          <p className="flex items-center gap-1.5 text-[0.65rem] text-muted-foreground">
            <LoaderCircle className="size-3 animate-spin" />
            {t("agent.result.loading")}
          </p>
        ) : failed ? (
          <div className="flex flex-wrap items-center gap-2 text-[0.65rem] text-muted-foreground">
            <span>{t("agent.result.unavailable")}</span>
            <Button type="button" size="xs" variant="outline" onClick={retry}>
              {t("agent.result.retry")}
            </Button>
          </div>
        ) : run && !result ? (
          <p className="text-[0.65rem] text-muted-foreground">
            {t("agent.result.unavailable")}
          </p>
        ) : result ? (
          <AgentResearchResultView
            result={result}
            showSummary={false}
            context={{
              runId,
              ...(discussionId ? { discussionId } : {}),
              ...(focusMessageId ? { focusMessageId } : {}),
              ...(run?.resultRefs.evidenceRecords
                ? { evidenceRecords: run.resultRefs.evidenceRecords }
                : {}),
            }}
          />
        ) : null}
      </div>
    </details>
  );
}
