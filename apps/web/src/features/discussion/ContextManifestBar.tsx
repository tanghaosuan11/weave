import { ChevronRight, Layers } from "lucide-react";
import { useI18n } from "../../i18n";
import { cn } from "@/lib/utils";
import type { ContextManifest } from "./context-builder";

export function ContextManifestBar({
  manifest,
  onOpen,
}: {
  manifest: ContextManifest;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  const truncatedCount = manifest.truncatedCount + manifest.truncatedBodyCount;
  const hasWarnings =
    truncatedCount > 0 || manifest.omittedEvidenceCount > 0;

  if (
    manifest.focusCount === 0 &&
    manifest.relatedCount === 0 &&
    manifest.tagHints.length === 0
  ) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t("discussion.contextManifestOpen")}
      title={t("discussion.contextManifestOpen")}
      className={cn(
        "group flex w-full items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-[0.66rem] text-muted-foreground transition-colors",
        hasWarnings
          ? "border-amber-500/35 bg-amber-500/[0.04] hover:bg-amber-500/[0.08]"
          : "border-border/60 bg-muted/20 hover:bg-muted/40",
      )}
    >
      <Layers className="size-3.5 shrink-0 opacity-70" />
      <span className="shrink-0">
        {t("discussion.contextManifest", {
          focus: manifest.focusCount,
          related: manifest.relatedCount,
        })}
      </span>
      {manifest.decision && (
        <span className="shrink-0 rounded bg-primary/10 px-1 py-0.5 text-primary">
          {t("discussion.contextDecisionBadge", {
            count: manifest.decision.total,
          })}
        </span>
      )}
      {truncatedCount > 0 && (
        <span className="shrink-0 text-amber-600 dark:text-amber-400">
          {t("discussion.contextManifestTruncated", {
            count: truncatedCount,
          })}
        </span>
      )}
      {manifest.omittedEvidenceCount > 0 && (
        <span className="shrink-0 text-amber-600 dark:text-amber-400">
          {t("discussion.contextManifestOmitted", {
            count: manifest.omittedEvidenceCount,
          })}
        </span>
      )}
      {manifest.unresolvedCount > 0 && (
        <span className="shrink-0 text-muted-foreground/80">
          {t("discussion.contextManifestUnresolved", {
            count: manifest.unresolvedCount,
          })}
        </span>
      )}
      {manifest.tagHints.length > 0 && (
        <span className="flex min-w-0 items-center gap-1 overflow-hidden">
          {manifest.tagHints.slice(0, 3).map(({ tag, count }) => (
            <span
              key={tag}
              className="max-w-24 truncate rounded bg-background/70 px-1 py-0.5 text-[0.6rem] text-muted-foreground/90"
            >
              #{tag} {count}
            </span>
          ))}
        </span>
      )}
      <ChevronRight className="ml-auto size-3 shrink-0 opacity-40 group-hover:opacity-80" />
    </button>
  );
}
