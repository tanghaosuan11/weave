import type {
  ConclusionStatus,
  EvidenceDetails,
  HypothesisStatus,
  KnowledgeObjectDetails,
  KnowledgeObjectType,
  QuestionStatus,
} from "@thinking/core";
import { useI18n } from "../../../../i18n";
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

export function hasSemanticFields(objectType: KnowledgeObjectType): boolean {
  return (
    objectType === "evidence" ||
    objectType === "question" ||
    objectType === "hypothesis" ||
    objectType === "conclusion"
  );
}

/** Typed attribute form body — used inside the attributes dialog. */
export function SemanticFields({
  objectType,
  details,
  disabled,
  onChange,
}: SemanticFieldsProps) {
  const { t } = useI18n();

  if (!hasSemanticFields(objectType) || !details) return null;

  return (
    <div className="grid gap-3">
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
            ["untested", "testing", "supported", "refuted"] as HypothesisStatus[]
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
          options={(["draft", "tentative", "settled"] as ConclusionStatus[]).map(
            (status) => ({
              value: status,
              label: t(`conclusionStatus.${status}`),
            }),
          )}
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
    <div className="grid gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <Select value={value} disabled={disabled} onValueChange={onChange}>
        <SelectTrigger size="sm" className="h-9 w-full rounded-md">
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
    <div className="grid gap-3">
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
      <div className="grid gap-1.5">
        <span className="text-xs font-medium text-muted-foreground">
          {t("card.fieldSourceTitle")}
        </span>
        <Input
          value={value.sourceTitle ?? ""}
          disabled={disabled}
          className="h-9 rounded-md"
          onChange={(e) =>
            onChange({ ...value, sourceTitle: e.target.value || undefined })
          }
        />
      </div>
      <div className="grid gap-1.5">
        <span className="text-xs font-medium text-muted-foreground">
          {t("card.fieldSourceUrl")}
        </span>
        <Input
          value={value.sourceUrl ?? ""}
          disabled={disabled}
          className="h-9 rounded-md"
          placeholder="https://"
          onChange={(e) =>
            onChange({ ...value, sourceUrl: e.target.value || undefined })
          }
        />
      </div>
      <div className="grid gap-1.5">
        <span className="text-xs font-medium text-muted-foreground">
          {t("card.fieldAuthor")}
        </span>
        <Input
          value={value.author ?? ""}
          disabled={disabled}
          className="h-9 rounded-md"
          onChange={(e) =>
            onChange({ ...value, author: e.target.value || undefined })
          }
        />
      </div>
    </div>
  );
}
