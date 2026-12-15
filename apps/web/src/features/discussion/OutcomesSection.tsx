import { useMemo, useState } from "react";
import {
  DISCUSSION_OUTCOME_KINDS,
  type DiscussionOutcome,
  type DiscussionOutcomeKind,
  type DiscussionOutcomeStatus,
  type OutcomeCapturedFromCategory,
} from "@thinking/core";
import {
  Archive,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Lightbulb,
  ListChecks,
  LoaderCircle,
  Pencil,
  RotateCcw,
} from "lucide-react";
import { useI18n, type MessageKey } from "../../i18n";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SourceMessagesButton } from "../provenance/SourceMessagesButton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export interface OutcomesSectionProps {
  outcomes: DiscussionOutcome[];
  pendingId: string | null;
  onUpdate: (
    outcome: DiscussionOutcome,
    patch: { text?: string; kind?: DiscussionOutcomeKind },
  ) => Promise<boolean>;
  onDismiss: (outcome: DiscussionOutcome) => Promise<boolean>;
  onRestore: (outcome: DiscussionOutcome) => Promise<boolean>;
  onPromote: (outcome: DiscussionOutcome) => void;
}

function outcomeKindIcon(kind: DiscussionOutcomeKind) {
  switch (kind) {
    case "finding":
      return Lightbulb;
    case "decision":
      return CheckCircle2;
    case "open_question":
      return HelpCircle;
    case "next_step":
      return ArrowRight;
  }
}

function outcomeKindLabelKey(kind: DiscussionOutcomeKind): MessageKey {
  switch (kind) {
    case "finding":
      return "discussion.outcomeKind.finding";
    case "decision":
      return "discussion.outcomeKind.decision";
    case "open_question":
      return "discussion.outcomeKind.open_question";
    case "next_step":
      return "discussion.outcomeKind.next_step";
  }
}

function outcomeCategoryLabelKey(
  category: OutcomeCapturedFromCategory,
): MessageKey {
  switch (category) {
    case "userAsserted":
      return "discussion.outcomeCategory.userAsserted";
    case "aiSuggested":
      return "discussion.outcomeCategory.aiSuggested";
    case "unresolved":
      return "discussion.outcomeCategory.unresolved";
  }
}

function outcomeStatusLabelKey(status: DiscussionOutcomeStatus): MessageKey {
  switch (status) {
    case "kept":
      return "discussion.outcomeKept";
    case "dismissed":
      return "discussion.outcomeDismissed";
    case "promoted":
      return "discussion.outcomePromoted";
  }
}

function statusRank(status: DiscussionOutcomeStatus): number {
  switch (status) {
    case "kept":
      return 0;
    case "dismissed":
      return 1;
    case "promoted":
      return 2;
  }
}

export function OutcomesSection({
  outcomes,
  pendingId,
  onUpdate,
  onDismiss,
  onRestore,
  onPromote,
}: OutcomesSectionProps) {
  const { t } = useI18n();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [draftKind, setDraftKind] =
    useState<DiscussionOutcomeKind>("finding");

  const sorted = useMemo(
    () =>
      [...outcomes].sort(
        (a, b) =>
          statusRank(a.status) - statusRank(b.status) ||
          a.keptAt - b.keptAt,
      ),
    [outcomes],
  );
  const keptCount = outcomes.filter(
    (outcome) => outcome.status === "kept",
  ).length;

  if (outcomes.length === 0) return null;

  function beginEdit(outcome: DiscussionOutcome) {
    setEditingId(outcome.id);
    setDraftText(outcome.text);
    setDraftKind(outcome.kind);
  }

  async function saveEdit(outcome: DiscussionOutcome) {
    const text = draftText.trim();
    if (!text) return;
    const ok = await onUpdate(outcome, { text, kind: draftKind });
    if (ok) setEditingId(null);
  }

  return (
    <section className="rounded-lg border border-primary/15 bg-primary/[0.025] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <ListChecks className="size-3.5 text-primary/80" />
        <span className="text-xs font-medium">
          {t("discussion.outcomesTitle")}
        </span>
        <span className="text-[0.62rem] text-muted-foreground">
          {t("discussion.outcomesCount", { count: keptCount })}
        </span>
      </div>
      <p className="mt-1 text-[0.65rem] leading-relaxed text-muted-foreground">
        {t("discussion.outcomesHint")}
      </p>

      <div className="mt-2 grid gap-2">
        {sorted.map((outcome) => {
          const Icon = outcomeKindIcon(outcome.kind);
          const editing = editingId === outcome.id;
          const pending = pendingId === outcome.id;
          const actionsBlocked = pendingId !== null;
          const provenanceKey =
            outcome.origin.type === "ai"
              ? "discussion.outcomeProvenanceAi"
              : "discussion.outcomeProvenanceUser";

          return (
            <article
              key={outcome.id}
              className={cn(
                "rounded-md border border-border/70 bg-card/70 p-2.5",
                outcome.status !== "kept" && "opacity-80",
              )}
            >
              <div className="flex items-start gap-2">
                <Icon className="mt-0.5 size-3.5 shrink-0 text-primary/70" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant="secondary"
                      className="h-auto rounded px-1.5 py-0 text-[0.6rem] font-medium"
                    >
                      {t(outcomeKindLabelKey(outcome.kind))}
                    </Badge>
                    <span className="text-[0.6rem] text-muted-foreground">
                      {t(provenanceKey)}
                    </span>
                    {outcome.status !== "kept" && (
                      <Badge
                        variant="outline"
                        className="h-auto rounded px-1.5 py-0 text-[0.6rem] font-normal"
                      >
                        {t(outcomeStatusLabelKey(outcome.status))}
                      </Badge>
                    )}
                    {outcome.editedAt && (
                      <span className="text-[0.6rem] text-muted-foreground/70">
                        {t("discussion.outcomeEdited")}
                      </span>
                    )}
                  </div>

                  {editing ? (
                    <div className="mt-2 grid gap-1.5">
                      <span className="text-[0.6rem] font-medium text-muted-foreground">
                        {t("discussion.outcomeKindLabel")}
                      </span>
                      <Select
                        value={draftKind}
                        onValueChange={(value) =>
                          setDraftKind(value as DiscussionOutcomeKind)
                        }
                      >
                        <SelectTrigger
                          size="sm"
                          className="h-7 w-full text-xs"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {DISCUSSION_OUTCOME_KINDS.map((kind) => (
                            <SelectItem key={kind} value={kind}>
                              {t(outcomeKindLabelKey(kind))}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Textarea
                        value={draftText}
                        onChange={(event) =>
                          setDraftText(event.target.value)
                        }
                        rows={4}
                        className="min-h-20 resize-y text-xs"
                        disabled={pending}
                      />
                    </div>
                  ) : (
                    <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed">
                      {outcome.text}
                    </p>
                  )}

                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[0.62rem] text-muted-foreground">
                    <SourceMessagesButton
                      sources={outcome.sourceMessageIds.map((messageId) => ({
                        kind: "discussion_message",
                        discussionId: outcome.discussionId,
                        messageId,
                      }))}
                      variant="ghost"
                      className="h-5 px-1 text-[0.6rem] text-muted-foreground"
                    />
                    <span className="text-border">·</span>
                    <span>
                      {outcome.capturedFrom.kind === "summary_claim"
                        ? t(
                            outcomeCategoryLabelKey(
                              outcome.capturedFrom.category,
                            ),
                          )
                        : t(
                            "discussion.outcomeCategory.decisionAnalysis",
                          )}
                    </span>
                  </div>

                  {!editing && outcome.originalText && (
                    <details className="mt-1.5">
                      <summary className="cursor-pointer text-[0.62rem] text-muted-foreground">
                        {t("discussion.outcomeOriginal")}
                      </summary>
                      <p className="mt-1 whitespace-pre-wrap text-[0.68rem] text-muted-foreground">
                        {outcome.originalText}
                      </p>
                    </details>
                  )}
                </div>
              </div>

              <div className="mt-2 flex items-center justify-end gap-1">
                {editing ? (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={pending}
                      onClick={() => setEditingId(null)}
                    >
                      {t("discussion.outcomeCancel")}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      disabled={pending || !draftText.trim()}
                      onClick={() => void saveEdit(outcome)}
                    >
                      {pending ? (
                        <LoaderCircle className="size-3 animate-spin" />
                      ) : null}
                      {t("discussion.outcomeSave")}
                    </Button>
                  </>
                ) : outcome.status === "kept" ? (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={actionsBlocked}
                      onClick={() => beginEdit(outcome)}
                    >
                      <Pencil className="size-3" />
                      {t("discussion.outcomeEdit")}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={actionsBlocked}
                      onClick={() => onPromote(outcome)}
                    >
                      <ArrowUpRight className="size-3" />
                      {t("discussion.outcomePromote")}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={actionsBlocked}
                      onClick={() => void onDismiss(outcome)}
                    >
                      {pending ? (
                        <LoaderCircle className="size-3 animate-spin" />
                      ) : (
                        <Archive className="size-3" />
                      )}
                      {t("discussion.outcomeDismiss")}
                    </Button>
                  </>
                ) : outcome.status === "dismissed" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={actionsBlocked}
                    onClick={() => void onRestore(outcome)}
                  >
                    {pending ? (
                      <LoaderCircle className="size-3 animate-spin" />
                    ) : (
                      <RotateCcw className="size-3" />
                    )}
                    {t("discussion.outcomeRestore")}
                  </Button>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
