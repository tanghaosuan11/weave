import { useState } from "react";
import type {
  ConclusionStatus,
  EvidenceDetails,
  HypothesisStatus,
  HypothesisVerificationPlan,
  KnowledgeObjectDetails,
  KnowledgeObjectType,
  QuestionStatus,
} from "@thinking/core";
import { useI18n } from "../../../../i18n";
import { normalizeVerificationPlan } from "../../../knowledge/verification-plan";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
        <>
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
                ...details,
                status: status as HypothesisStatus,
              })
            }
          />
          <VerificationPlanFields
            value={details.verificationPlan}
            disabled={disabled}
            onChange={(verificationPlan) =>
              onChange({ ...details, verificationPlan })
            }
          />
        </>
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

function VerificationPlanFields({
  value,
  disabled,
  onChange,
}: {
  value: HypothesisVerificationPlan | undefined;
  disabled?: boolean;
  onChange: (
    value: HypothesisVerificationPlan | undefined,
  ) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(Boolean(value));
  const [measuresText, setMeasuresText] = useState(
    (value?.measures ?? []).join("\n"),
  );

  function emit(patch: Partial<HypothesisVerificationPlan>) {
    onChange(normalizeVerificationPlan({ ...value, ...patch }));
  }

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="rounded-lg border border-border bg-muted/20 px-2.5 py-2"
    >
      <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
        {t("card.verificationPlan")}
        <span className="ml-1.5 font-normal">
          {value
            ? t("card.verificationPlanFilled")
            : t("card.verificationPlanOptional")}
        </span>
      </summary>
      <div className="mt-2 grid gap-3">
        <p className="text-[0.65rem] leading-relaxed text-muted-foreground">
          {t("card.verificationPlanHint")}
        </p>
        <div className="grid gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">
            {t("card.verificationQuestion")}
          </span>
          <Textarea
            value={value?.question ?? ""}
            disabled={disabled}
            rows={2}
            className="min-h-14 resize-none text-sm"
            onChange={(event) => emit({ question: event.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">
            {t("card.verificationMethod")}
          </span>
          <Textarea
            value={value?.method ?? ""}
            disabled={disabled}
            rows={2}
            className="min-h-14 resize-none text-sm"
            onChange={(event) => emit({ method: event.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">
            {t("card.verificationMeasures")}
          </span>
          <Textarea
            value={measuresText}
            disabled={disabled}
            rows={2}
            className="min-h-14 resize-none text-sm"
            placeholder={t("card.verificationMeasuresPlaceholder")}
            onChange={(event) => {
              setMeasuresText(event.target.value);
              emit({ measures: event.target.value.split("\n") });
            }}
          />
        </div>
        <div className="grid gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">
            {t("card.verificationSupport")}
          </span>
          <Textarea
            value={value?.supportCriteria ?? ""}
            disabled={disabled}
            rows={2}
            className="min-h-14 resize-none text-sm"
            onChange={(event) =>
              emit({ supportCriteria: event.target.value })
            }
          />
        </div>
        <div className="grid gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">
            {t("card.verificationRefute")}
          </span>
          <Textarea
            value={value?.refuteCriteria ?? ""}
            disabled={disabled}
            rows={2}
            className="min-h-14 resize-none text-sm"
            onChange={(event) =>
              emit({ refuteCriteria: event.target.value })
            }
          />
        </div>
      </div>
    </details>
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
