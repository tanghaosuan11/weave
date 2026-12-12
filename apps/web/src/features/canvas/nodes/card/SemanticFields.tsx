import { useState } from "react";
import type {
  ConclusionStatus,
  EvidenceDetails,
  HypothesisStatus,
  KnowledgeObjectDetails,
  KnowledgeObjectType,
  QuestionStatus,
} from "@thinking/core";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useI18n } from "../../../../i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface SemanticFieldsProps {
  objectType: KnowledgeObjectType;
  details: KnowledgeObjectDetails | null;
  disabled?: boolean;
  onChange: (details: KnowledgeObjectDetails) => void;
}

/** Expandable typed attribute editors — not shown as a wall of form fields by default. */
export function SemanticFields({
  objectType,
  details,
  disabled,
  onChange,
}: SemanticFieldsProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  if (
    objectType !== "evidence" &&
    objectType !== "question" &&
    objectType !== "hypothesis" &&
    objectType !== "conclusion"
  ) {
    return null;
  }

  return (
    <div className="knowledge-node__semantic nodrag nopan nowheel">
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="h-6 justify-start gap-1 px-1 text-[0.68rem] text-muted-foreground"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? (
          <ChevronDown className="size-3" />
        ) : (
          <ChevronRight className="size-3" />
        )}
        {t("card.semanticFields")}
      </Button>

      {open && details && (
        <div className="mt-1 grid gap-2 rounded-lg border border-border/70 bg-background/50 p-2">
          {details.kind === "question" && (
            <StatusSelect
              label={t("card.fieldStatus")}
              value={details.status}
              disabled={disabled}
              options={(["open", "answered", "parked"] as QuestionStatus[]).map(
                (status) => ({
                  value: status,
                  label: t(`questionStatus.${status}`),
                }),
              )}
              onChange={(status) =>
                onChange({ kind: "question", status: status as QuestionStatus })
              }
            />
          )}

          {details.kind === "hypothesis" && (
            <StatusSelect
              label={t("card.fieldStatus")}
              value={details.status}
              disabled={disabled}
              options={(
                [
                  "untested",
                  "testing",
                  "supported",
                  "refuted",
                ] as HypothesisStatus[]
              ).map((status) => ({
                value: status,
                label: t(`hypothesisStatus.${status}`),
              }))}
              onChange={(status) =>
                onChange({
                  kind: "hypothesis",
                  status: status as HypothesisStatus,
                })
              }
            />
          )}

          {details.kind === "conclusion" && (
            <StatusSelect
              label={t("card.fieldStatus")}
              value={details.status}
              disabled={disabled}
              options={
                (["draft", "tentative", "settled"] as ConclusionStatus[]).map(
                  (status) => ({
                    value: status,
                    label: t(`conclusionStatus.${status}`),
                  }),
                )
              }
              onChange={(status) =>
                onChange({
                  kind: "conclusion",
                  status: status as ConclusionStatus,
                })
              }
            />
          )}

          {details.kind === "evidence" && (
            <EvidenceFields
              value={details.evidence}
              disabled={disabled}
              onChange={(evidence) => onChange({ kind: "evidence", evidence })}
            />
          )}
        </div>
      )}
    </div>
  );
}

function StatusSelect({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid gap-1">
      <span className="text-[0.65rem] font-medium text-muted-foreground">
        {label}
      </span>
      <Select value={value} disabled={disabled} onValueChange={onChange}>
        <SelectTrigger size="sm" className="h-7 w-full rounded-lg text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function EvidenceFields({
  value,
  disabled,
  onChange,
}: {
  value: EvidenceDetails;
  disabled?: boolean;
  onChange: (value: EvidenceDetails) => void;
}) {
  const { t } = useI18n();
  const kinds: EvidenceDetails["sourceKind"][] = [
    "url",
    "document",
    "dataset",
    "quote",
    "other",
  ];

  return (
    <div className="grid gap-2">
      <StatusSelect
        label={t("card.fieldSourceKind")}
        value={value.sourceKind}
        disabled={disabled}
        options={kinds.map((kind) => ({
          value: kind,
          label: t(`evidenceSource.${kind}`),
        }))}
        onChange={(sourceKind) =>
          onChange({
            ...value,
            sourceKind: sourceKind as EvidenceDetails["sourceKind"],
          })
        }
      />
      <div className="grid gap-1">
        <span className="text-[0.65rem] font-medium text-muted-foreground">
          {t("card.fieldSourceTitle")}
        </span>
        <Input
          value={value.sourceTitle ?? ""}
          disabled={disabled}
          className="h-7 rounded-lg text-xs"
          onChange={(e) =>
            onChange({ ...value, sourceTitle: e.target.value || undefined })
          }
        />
      </div>
      <div className="grid gap-1">
        <span className="text-[0.65rem] font-medium text-muted-foreground">
          {t("card.fieldSourceUrl")}
        </span>
        <Input
          value={value.sourceUrl ?? ""}
          disabled={disabled}
          className="h-7 rounded-lg text-xs"
          placeholder="https://"
          onChange={(e) =>
            onChange({ ...value, sourceUrl: e.target.value || undefined })
          }
        />
      </div>
      <div className="grid gap-1">
        <span className="text-[0.65rem] font-medium text-muted-foreground">
          {t("card.fieldAuthor")}
        </span>
        <Input
          value={value.author ?? ""}
          disabled={disabled}
          className="h-7 rounded-lg text-xs"
          onChange={(e) =>
            onChange({ ...value, author: e.target.value || undefined })
          }
        />
      </div>
    </div>
  );
}
