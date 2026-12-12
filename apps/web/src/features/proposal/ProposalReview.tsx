import { useEffect, useMemo, useState } from "react";
import {
  buildProposalDependencyGraph,
  expandDependencyClosure,
  type AIProposalRecord,
} from "@thinking/core";
import { api } from "../../infrastructure/http/api";
import { dispatch } from "../../app/commands";
import { useCanvasUI } from "../../state/canvas-ui";

export function ProposalReview({ proposalId }: { proposalId: string }) {
  const dataVersion = useCanvasUI((s) => s.dataVersion);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const [proposal, setProposal] = useState<AIProposalRecord | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    void api.getProposal(proposalId).then((data) => {
      if (!cancelled) setProposal(data);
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
    const operationIds = missing.length > 0
      ? (window.confirm(`Also include dependency operations: ${missing.join(", ")}?`)
          ? closure
          : null)
      : selected;
    if (!operationIds) return;
    if (missing.length > 0) setSelected(closure);
    const result = await dispatch({
      type: "apply_proposal",
      proposalId: proposal.id,
      operationIds,
    });
    if (!result.ok) setLastError(`${result.error.code}: ${result.error.message}`);
  }

  async function rejectSelected() {
    if (!proposal || selected.length === 0) return;
    const result = await dispatch({
      type: "reject_proposal_operations",
      proposalId: proposal.id,
      operationIds: selected,
    });
    if (!result.ok) setLastError(result.error.message);
  }

  return (
    <section className="proposal-review">
      <header>
        <h3>Proposal</h3>
        <p>{proposal.draft.summary}</p>
        <span className="pill">{proposal.status}</span>
      </header>
      <ul className="proposal-ops">
        {pendingOps.map((op) => {
          const deps =
            graph?.dependencies.find((d) => d.operationId === op.opId)
              ?.dependsOn ?? [];
          return (
            <li key={op.opId}>
              <label>
                <input
                  type="checkbox"
                  checked={selected.includes(op.opId)}
                  onChange={() => toggle(op.opId)}
                />
                <span className="op-type">{op.type}</span>
                <span className="op-detail">
                  {"title" in op && typeof (op as { title?: string }).title === "string"
                    ? (op as { title: string }).title
                    : "object" in op &&
                        op.object &&
                        typeof op.object === "object" &&
                        "title" in op.object
                      ? String((op.object as { title: string }).title)
                      : op.opId}
                </span>
              </label>
              {deps.length > 0 && (
                <div className="op-deps">depends on: {deps.join(", ")}</div>
              )}
              {"rationale" in op && op.rationale ? (
                <div className="op-rationale">{op.rationale}</div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className="proposal-actions">
        <button type="button" onClick={() => void rejectSelected()}>
          Reject
        </button>
        <button type="button" className="primary" onClick={() => void applySelected()}>
          Apply
        </button>
      </div>
    </section>
  );
}
