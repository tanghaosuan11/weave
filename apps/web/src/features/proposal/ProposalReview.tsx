import { useEffect, useMemo, useState } from "react";
import {
  buildProposalDependencyGraph,
  expandDependencyClosure,
  type AIProposalRecord,
} from "@thinking/core";
import { api } from "../../infrastructure/http/api";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function ProposalReview({ proposalId }: { proposalId: string }) {
  const { t } = useI18n();
  const dataVersion = useCanvasUI((s) => s.dataVersion);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const [proposal, setProposal] = useState<AIProposalRecord | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [staleMessage, setStaleMessage] = useState<string | null>(null);

  async function reloadProposal() {
    const data = await api.getProposal(proposalId);
    setProposal(data);
    setSelected([]);
  }

  useEffect(() => {
    let cancelled = false;
    void api.getProposal(proposalId).then((data) => {
      if (!cancelled) {
        setProposal(data);
        setStaleMessage(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [proposalId, dataVersion]);

  const graph = useMemo(() => {
    if (!proposal) return null;
    return buildProposalDependencyGraph(proposal.draft);
  }, [proposal]);

  if (!proposal) return null;

  const pendingOps = proposal.draft.operations.filter((op) => {
    const state = proposal.operationStates.find((s) => s.opId === op.opId);
    return state?.status === "pending";
  });

  function toggle(opId: string) {
    setSelected((prev) =>
      prev.includes(opId) ? prev.filter((id) => id !== opId) : [...prev, opId],
    );
  }

  async function applySelected() {
    if (!proposal || selected.length === 0) return;
    const closure = expandDependencyClosure(proposal.draft, selected);
    const missing = closure.filter((id) => !selected.includes(id));
    const operationIds =
      missing.length > 0
        ? window.confirm(
            t("proposal.includeDeps", { deps: missing.join(", ") }),
          )
          ? closure
          : null
        : selected;
    if (!operationIds) return;
    if (missing.length > 0) setSelected(closure);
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
    await reloadProposal();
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
    await reloadProposal();
  }

  return (
    <section className="grid gap-3 rounded-xl border border-border bg-card p-3 shadow-xs">
      <header className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{t("proposal.title")}</h3>
          <Badge variant="outline">{proposal.status}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">{proposal.draft.summary}</p>
      </header>

      {staleMessage && (
        <div
          className="grid gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-2.5"
          role="alert"
        >
          <p className="text-sm">{staleMessage}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="justify-self-start"
            onClick={() => void reloadProposal()}
          >
            {t("proposal.reload")}
          </Button>
        </div>
      )}

      <ul className="grid gap-2">
        {pendingOps.map((op) => {
          const deps =
            graph?.dependencies.find((d) => d.operationId === op.opId)
              ?.dependsOn ?? [];
          return (
            <li key={op.opId} className="rounded-lg bg-muted/50 p-2">
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={selected.includes(op.opId)}
                  onChange={() => toggle(op.opId)}
                />
                <span className="min-w-0">
                  <span className="mr-2 font-mono text-[0.7rem] text-primary">
                    {op.type}
                  </span>
                  <span>
                    {"title" in op &&
                    typeof (op as { title?: string }).title === "string"
                      ? (op as { title: string }).title
                      : "object" in op &&
                          op.object &&
                          typeof op.object === "object" &&
                          "title" in op.object
                        ? String((op.object as { title: string }).title)
                        : op.opId}
                  </span>
                </span>
              </label>
              {deps.length > 0 && (
                <div className="ml-6 text-xs text-muted-foreground">
                  {t("proposal.dependsOn", { deps: deps.join(", ") })}
                </div>
              )}
              {"rationale" in op && op.rationale ? (
                <div className="ml-6 text-xs text-muted-foreground">
                  {op.rationale}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => void rejectSelected()}>
          {t("proposal.reject")}
        </Button>
        <Button type="button" size="sm" onClick={() => void applySelected()}>
          {t("proposal.apply")}
        </Button>
      </div>
    </section>
  );
}
