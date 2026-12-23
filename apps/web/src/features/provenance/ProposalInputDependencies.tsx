import type { ProposalInputDependency } from "@thinking/core";
import { useI18n, type MessageKey } from "../../i18n";
import { Badge } from "@/components/ui/badge";

function dependencyKindKey(
  kind: ProposalInputDependency["kind"],
): MessageKey {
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

export function ProposalInputDependencies({
  dependencies,
}: {
  dependencies: ProposalInputDependency[] | undefined;
}) {
  const { t } = useI18n();
  if (!dependencies || dependencies.length === 0) return null;
  return (
    <div className="grid gap-1 rounded-md border border-border/60 bg-background/40 p-2">
      <div className="text-[0.6rem] font-semibold tracking-wide text-muted-foreground uppercase">
        {t("trace.inputDependencies")}
      </div>
      <ul className="grid gap-1">
        {dependencies.map((dependency, index) => (
          <li
            key={`${dependency.kind}:${dependency.ref}:${index}`}
            className="flex flex-wrap items-center gap-1.5"
          >
            <Badge
              variant="outline"
              className="rounded-full px-1.5 py-0 text-[0.58rem]"
            >
              {t(dependencyKindKey(dependency.kind))}
            </Badge>
            {dependency.kind === "evidence" &&
              dependency.sourceRunId &&
              dependency.sourceFindingId && (
                <Badge
                  variant="secondary"
                  className="rounded-full px-1.5 py-0 text-[0.58rem]"
                >
                  {t("proposal.dependency.findingOrigin", {
                    runId: dependency.sourceRunId.slice(0, 8),
                    findingId: dependency.sourceFindingId,
                  })}
                </Badge>
              )}
            <code className="break-all rounded bg-muted px-1 py-0.5 text-[0.6rem]">
              {dependency.ref}
            </code>
            {dependency.kind === "evidence" && dependency.revision && (
              <code
                className="break-all rounded bg-muted px-1 py-0.5 text-[0.56rem] text-muted-foreground"
                title={dependency.revision}
              >
                {dependency.revision.slice(0, 16)}
              </code>
            )}
            {dependency.kind === "evidence" && dependency.excerpt && (
              <p className="w-full whitespace-pre-wrap break-words rounded bg-muted/40 px-1 py-0.5 font-mono text-[0.6rem] text-muted-foreground">
                {dependency.excerpt}
                {dependency.excerptTruncated
                  ? ` ${t("proposal.dependency.excerptTruncated")}`
                  : ""}
              </p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
