import { useEffect, useState } from "react";
import { Bot, LoaderCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useI18n, type MessageKey } from "../../i18n";
import { agentApi } from "./agent-gateway";
import type {
  AgentResearchEvidenceRelation,
  AgentResearchEvidenceSufficiency,
  AgentResearchFindingBasis,
  AgentResearchResultDto,
} from "./agent-types";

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

export function AgentResearchResultView({
  result,
}: {
  result: AgentResearchResultDto;
}) {
  const { t } = useI18n();
  return (
    <div className="grid gap-2 text-xs">
      <p className="whitespace-pre-wrap break-words leading-relaxed">
        {result.summary}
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
                    <ul className="grid gap-0.5">
                      {finding.evidenceLinks.map((link, index) => (
                        <li
                          key={`${link.ref}:${index}`}
                          className="flex min-w-0 flex-wrap items-center gap-1"
                        >
                          <code className="break-all rounded bg-muted px-1 py-0.5 text-[0.6rem]">
                            {link.ref}
                          </code>
                          <Badge
                            variant="outline"
                            className="text-[0.56rem]"
                          >
                            {t(relationKey(link.relation))}
                          </Badge>
                          {link.note && (
                            <span className="break-words text-[0.6rem] text-muted-foreground">
                              {link.note}
                            </span>
                          )}
                        </li>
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
    </div>
  );
}

/**
 * Discussion-message entry pointing at the Run's immutable Research Result.
 * Message content is only a readable projection; the Run payload is loaded
 * from the Run API rather than duplicated in the message.
 */
export function AgentResearchResultMessage({ runId }: { runId: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState<
    Awaited<ReturnType<typeof agentApi.getRun>> | null
  >(null);

  useEffect(() => {
    setOpen(false);
    setLoading(false);
    setFailed(false);
    setRun(null);
  }, [runId]);

  useEffect(() => {
    if (!open || run || loading || failed) return;
    let cancelled = false;
    setLoading(true);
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
  }, [open, run, loading, failed, runId]);

  const result = run?.resultRefs.researchResult;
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
        ) : failed || (run && !result) ? (
          <p className="text-[0.65rem] text-muted-foreground">
            {t("agent.result.unavailable")}
          </p>
        ) : result ? (
          <AgentResearchResultView result={result} />
        ) : null}
      </div>
    </details>
  );
}
