import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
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
import { cn } from "@/lib/utils";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type SemanticFieldsLayout = "stacked" | "rows";

interface SemanticFieldsProps {
  objectType: KnowledgeObjectType;
  details: KnowledgeObjectDetails | null;
  disabled?: boolean;
  layout?: SemanticFieldsLayout;
  onChange: (details: KnowledgeObjectDetails) => void;
}

function FieldRow({
  label,
  children,
  alignStart = false,
}: {
  label: ReactNode;
  children: ReactNode;
  alignStart?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex gap-2.5 border-b border-[color:var(--panel-border)]/60 py-1.5",
        alignStart ? "items-start" : "min-h-9 items-center",
      )}
    >
      <span className="w-[88px] shrink-0 text-[11px] leading-5 text-muted-foreground">
        {label}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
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
  layout = "stacked",
  onChange,
}: SemanticFieldsProps) {
  const { t } = useI18n();

  if (!hasSemanticFields(objectType) || !details) return null;

  return (
    <div className={layout === "rows" ? "grid gap-0" : "grid gap-3"}>
      {details.kind === "question" && (
        <StatusSelect
          label={t("card.fieldStatus")}
          layout={layout}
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
            layout={layout}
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
            layout={layout}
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
          layout={layout}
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
          layout={layout}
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
  layout,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  layout: SemanticFieldsLayout;
  value: string;
  options: Array<{ value: string; label: string }>;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const select = (
    <Select value={value} disabled={disabled} onValueChange={onChange}>
      <SelectTrigger
        size="sm"
        className={cn(
          layout === "rows"
            ? "h-7 w-full border-transparent bg-transparent px-1 text-[12px] text-foreground hover:border-[color:var(--panel-border)]"
            : "h-9 w-full rounded-md",
        )}
      >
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
  );

  if (layout === "rows") {
    return <FieldRow label={label}>{select}</FieldRow>;
  }

  return (
    <div className="grid gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {select}
    </div>
  );
}

function VerificationPlanFields({
  value,
  layout,
  disabled,
  onChange,
}: {
  value: HypothesisVerificationPlan | undefined;
  layout: SemanticFieldsLayout;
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

  const inputClass = cn(
    "resize-none",
    layout === "rows" ? "min-h-14 text-xs" : "min-h-14 text-sm",
  );
  const fieldLabelClass = cn(
    "font-medium text-muted-foreground",
    layout === "rows" ? "text-[10.5px]" : "text-xs",
  );
  const fields = (
    <>
      <p className="text-[10.5px] leading-relaxed text-muted-foreground">
        {t("card.verificationPlanHint")}
      </p>
      <div className="grid gap-1.5">
        <span className={fieldLabelClass}>
          {t("card.verificationQuestion")}
        </span>
        <Textarea
          value={value?.question ?? ""}
          disabled={disabled}
          rows={2}
          className={inputClass}
          onChange={(event) => emit({ question: event.target.value })}
        />
      </div>
      <div className="grid gap-1.5">
        <span className={fieldLabelClass}>
          {t("card.verificationMethod")}
        </span>
        <Textarea
          value={value?.method ?? ""}
          disabled={disabled}
          rows={2}
          className={inputClass}
          onChange={(event) => emit({ method: event.target.value })}
        />
      </div>
      <div className="grid gap-1.5">
        <span className={fieldLabelClass}>
          {t("card.verificationMeasures")}
        </span>
        <Textarea
          value={measuresText}
          disabled={disabled}
          rows={2}
          className={inputClass}
          placeholder={t("card.verificationMeasuresPlaceholder")}
          onChange={(event) => {
            setMeasuresText(event.target.value);
            emit({ measures: event.target.value.split("\n") });
          }}
        />
      </div>
      <div className="grid gap-1.5">
        <span className={fieldLabelClass}>
          {t("card.verificationSupport")}
        </span>
        <Textarea
          value={value?.supportCriteria ?? ""}
          disabled={disabled}
          rows={2}
          className={inputClass}
          onChange={(event) => emit({ supportCriteria: event.target.value })}
        />
      </div>
      <div className="grid gap-1.5">
        <span className={fieldLabelClass}>
          {t("card.verificationRefute")}
        </span>
        <Textarea
          value={value?.refuteCriteria ?? ""}
          disabled={disabled}
          rows={2}
          className={inputClass}
          onChange={(event) => emit({ refuteCriteria: event.target.value })}
        />
      </div>
    </>
  );

  if (layout === "rows") {
    return (
      <FieldRow label={t("card.verificationPlan")} alignStart>
        <details
          open={open}
          onToggle={(event) => setOpen(event.currentTarget.open)}
          className="group/plan min-w-0"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 py-0.5 text-[12px] leading-5 text-foreground/85">
            <span className={cn("truncate", !value && "text-muted-foreground")}>
              {value
                ? t("card.verificationPlanFilled")
                : t("card.verificationPlanOptional")}
            </span>
            <ChevronDown className="size-3 shrink-0 text-muted-foreground transition-transform group-open/plan:rotate-180" />
          </summary>
          <div className="mt-2 mb-1 grid gap-2.5">{fields}</div>
        </details>
      </FieldRow>
    );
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
      <div className="mt-2 grid gap-3">{fields}</div>
    </details>
  );
}

function EvidenceFields({
  value,
  layout,
  disabled,
  onChange,
}: {
  value: EvidenceDetails;
  layout: SemanticFieldsLayout;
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
  const kindSelect = (
    <StatusSelect
      label={t("card.fieldSourceKind")}
      layout={layout}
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
  );

  if (layout === "rows") {
    return (
      <>
        {kindSelect}
        <FieldRow label={t("card.fieldSourceTitle")}>
          <Input
            value={value.sourceTitle ?? ""}
            disabled={disabled}
            className="h-7 rounded-md bg-card text-xs"
            onChange={(e) =>
              onChange({ ...value, sourceTitle: e.target.value || undefined })
            }
          />
        </FieldRow>
        <FieldRow label={t("card.fieldSourceUrl")}>
          <Input
            value={value.sourceUrl ?? ""}
            disabled={disabled}
            className="h-7 rounded-md bg-card text-xs"
            placeholder="https://"
            onChange={(e) =>
              onChange({ ...value, sourceUrl: e.target.value || undefined })
            }
          />
        </FieldRow>
        <FieldRow label={t("card.fieldAuthor")}>
          <Input
            value={value.author ?? ""}
            disabled={disabled}
            className="h-7 rounded-md bg-card text-xs"
            onChange={(e) =>
              onChange({ ...value, author: e.target.value || undefined })
            }
          />
        </FieldRow>
      </>
    );
  }

  return (
    <div className="grid gap-3">
      {kindSelect}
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
