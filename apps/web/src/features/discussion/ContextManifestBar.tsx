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

  const warningCount = truncatedCount + manifest.omittedEvidenceCount;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t("discussion.contextManifestOpen")}
      title={t("discussion.contextManifestOpen")}
      className={cn(
        "group inline-flex w-fit max-w-full items-center gap-1 rounded-full border px-2 py-1 text-left text-[0.62rem] text-muted-foreground transition-colors",
        hasWarnings
          ? "border-amber-500/35 bg-amber-500/[0.05] hover:bg-amber-500/[0.1]"
          : "border-border/60 bg-muted/20 hover:bg-muted/40",
      )}
    >
      <Layers className="size-3 shrink-0 opacity-70" />
      <span className="shrink-0">
        {t("discussion.contextManifest", {
          focus: manifest.focusCount,
          related: manifest.relatedCount,
        })}
      </span>
      {warningCount > 0 && (
        <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[0.55rem] font-medium text-amber-700 dark:text-amber-300">
          {warningCount}
        </span>
      )}
      {manifest.unresolvedCount > 0 && (
        <span className="shrink-0 text-muted-foreground/80">
          +{manifest.unresolvedCount}
        </span>
      )}
      <ChevronRight className="size-3 shrink-0 opacity-40 group-hover:opacity-80" />
    </button>
  );
}
