import { useEffect, useMemo, useState } from "react";
import type {
  BoardSnapshot,
  Decision,
  DecisionFrameInput,
  DecisionFrameRole,
  Discussion,
  KnowledgeObject,
  KnowledgeObjectType,
  OptionComposition,
} from "@thinking/core";
import { AlertCircle, Scale, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { dispatch } from "../../app/commands";
import { describeCommandError } from "../../app/command-result";
import { useI18n } from "../../i18n";
import { objectTypeLabelKey } from "../knowledge/object-type-meta";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const ROLE_NONE = "ignore";
type RoleValue = DecisionFrameRole | typeof ROLE_NONE;

const ROLE_ORDER: DecisionFrameRole[] = [
  "question",
  "option",
  "criterion",
  "scenario",
  "evidence",
];

const ROLE_LABEL_KEYS = {
  question: "decision.role.question",
  option: "decision.role.option",
  criterion: "decision.role.criterion",
  scenario: "decision.role.scenario",
  evidence: "decision.role.evidence",
} as const;

function rolesForType(type: KnowledgeObjectType): DecisionFrameRole[] {
  switch (type) {
    case "question":
      return ["question", "scenario"];
    case "evidence":
      return ["evidence"];
    case "note":
    case "claim":
      return ["option", "criterion", "scenario"];
    case "hypothesis":
    case "conclusion":
      return ["option"];
    default:
      return [];
  }
}

const LIMITS = {
  maxOptions: 4,
  minOptions: 2,
  maxCriteria: 5,
  maxScenarios: 5,
  maxEvidence: 8,
  maxTotal: 23,
} as const;

interface DecisionFrameDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boardId: string | null;
  discussion: Discussion | null;
  decision: Decision | null;
  snapshot: BoardSnapshot | null | undefined;
  selectedObjectIds: string[];
}

function roleFor(
  roles: Record<string, RoleValue>,
  role: DecisionFrameRole,
): string[] {
  return Object.entries(roles)
    .filter(([, value]) => value === role)
    .map(([id]) => id);
}

function suggestionRoles(
  objects: KnowledgeObject[],
  selectedObjectIds: string[],
): Record<string, RoleValue> {
  const selected = new Set(selectedObjectIds);
  const ordered = [...objects].sort(
    (a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)),
  );
  const roles: Record<string, RoleValue> = {};
  const question = ordered.find((object) => object.type === "question");
  if (question) roles[question.id] = "question";

  let options = 0;
  let criteria = 0;
  let scenarios = 0;
  let evidence = 0;
  for (const object of ordered) {
    if (object.id === question?.id) continue;
    const tags = object.tags.map((tag) => tag.toLowerCase());
    const allowedRoles = rolesForType(object.type);
    if (object.type === "evidence") {
      if (evidence < LIMITS.maxEvidence) {
        roles[object.id] = "evidence";
        evidence += 1;
      }
      continue;
    }
    if (
      tags.includes("option") &&
      allowedRoles.includes("option") &&
      options < LIMITS.maxOptions
    ) {
      roles[object.id] = "option";
      options += 1;
      continue;
    }
    if (
      tags.includes("criterion") &&
      allowedRoles.includes("criterion") &&
      criteria < LIMITS.maxCriteria
    ) {
      roles[object.id] = "criterion";
      criteria += 1;
      continue;
    }
    if (
      tags.includes("scenario") &&
      allowedRoles.includes("scenario") &&
      scenarios < LIMITS.maxScenarios
    ) {
      roles[object.id] = "scenario";
      scenarios += 1;
    }
  }
  return roles;
}

function rolesFromDecision(decision: Decision): Record<string, RoleValue> {
  const roles: Record<string, RoleValue> = {};
  const frame = decision.frame;
  roles[frame.questionObjectId] = "question";
  for (const id of frame.optionObjectIds) roles[id] = "option";
  for (const id of frame.criterionObjectIds) roles[id] = "criterion";
  for (const id of frame.scenarioObjectIds) roles[id] = "scenario";
  for (const id of frame.evidenceObjectIds) roles[id] = "evidence";
  return roles;
}

export function DecisionFrameDialog({
  open,
  onOpenChange,
  boardId,
  discussion,
  decision,
  snapshot,
  selectedObjectIds,
}: DecisionFrameDialogProps) {
  const { t } = useI18n();
  const [roles, setRoles] = useState<Record<string, RoleValue>>({});
  const [title, setTitle] = useState("");
  const [composition, setComposition] =
    useState<OptionComposition>("alternatives");
  const [compositionNotes, setCompositionNotes] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const objects = useMemo(
    () => (snapshot?.placements ?? []).map(({ object }) => object),
    [snapshot],
  );
  const objectById = useMemo(
    () => new Map(objects.map((object) => [object.id, object])),
    [objects],
  );

  useEffect(() => {
    if (!open) return;
    const initialRoles = decision
      ? rolesFromDecision(decision)
      : suggestionRoles(objects, selectedObjectIds);
    setRoles(initialRoles);
    const question =
      decision?.frame.questionObjectId
        ? objectById.get(decision.frame.questionObjectId)
        : objects.find((object) => object.type === "question");
    setTitle(decision?.title ?? question?.title ?? "");
    setComposition(decision?.frame.composition ?? "alternatives");
    setCompositionNotes(decision?.frame.compositionNotes ?? "");
    setQuery("");
    setBusy(false);
    setError(null);
    // Reinitialize only when the dialog opens, the decision changes, or the
    // board snapshot version changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, decision?.id, decision?.revision, snapshot?.board.revision]);

  const counts = useMemo(
    () => ({
      question: roleFor(roles, "question").length,
      option: roleFor(roles, "option").length,
      criterion: roleFor(roles, "criterion").length,
      scenario: roleFor(roles, "scenario").length,
      evidence: roleFor(roles, "evidence").length,
    }),
    [roles],
  );
  const total =
    counts.question +
    counts.option +
    counts.criterion +
    counts.scenario +
    counts.evidence;

  const roleCountsValid =
    counts.question === 1 &&
    counts.option >= LIMITS.minOptions &&
    counts.option <= LIMITS.maxOptions &&
    counts.criterion >= 1 &&
    counts.criterion <= LIMITS.maxCriteria &&
    counts.scenario <= LIMITS.maxScenarios &&
    counts.evidence <= LIMITS.maxEvidence &&
    total <= LIMITS.maxTotal;
  const notesValid =
    composition !== "mixed" || compositionNotes.trim().length > 0;
  const archived = Boolean(decision?.archivedAt);
  const canSave =
    Boolean(boardId && discussion) &&
    !busy &&
    !archived &&
    roleCountsValid &&
    notesValid;

  const filteredObjects = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const selected = new Set(selectedObjectIds);
    const ordered = [...objects].sort(
      (a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)),
    );
    if (!normalized) return ordered;
    return ordered.filter((object) => {
      const haystack = [
        object.title,
        object.type,
        ...object.tags,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalized);
    });
  }, [objects, query, selectedObjectIds]);

  function setRole(id: string, value: RoleValue) {
    setRoles((current) => {
      const next = { ...current };
      if (value === ROLE_NONE) {
        delete next[id];
        return next;
      }
      if (value === "question") {
        for (const [otherId, role] of Object.entries(next)) {
          if (role === "question" && otherId !== id) delete next[otherId];
        }
      }
      next[id] = value;
      return next;
    });
    setError(null);
  }

  function applySuggestions() {
    setRoles(suggestionRoles(objects, selectedObjectIds));
    setError(null);
  }

  async function save() {
    if (!canSave || !boardId || !discussion) return;
    const questionIds = roleFor(roles, "question");
    const optionIds = roleFor(roles, "option");
    const criterionIds = roleFor(roles, "criterion");
    const scenarioIds = roleFor(roles, "scenario");
    const evidenceIds = roleFor(roles, "evidence");
    if (questionIds.length !== 1) return;

    const frame: DecisionFrameInput = {
      questionObjectId: questionIds[0]!,
      optionObjectIds: optionIds,
      criterionObjectIds: criterionIds,
      scenarioObjectIds: scenarioIds,
      evidenceObjectIds: evidenceIds,
      composition,
      ...(compositionNotes.trim()
        ? { compositionNotes: compositionNotes.trim() }
        : {}),
    };

    setBusy(true);
    setError(null);
    try {
      const result = decision
        ? await dispatch({
            type: "update_decision_frame",
            decisionId: decision.id,
            expectedRevision: decision.revision,
            ...(title.trim() ? { title: title.trim() } : {}),
            frame,
          })
        : await dispatch({
            type: "create_decision",
            boardId,
            primaryDiscussionId: discussion.id,
            ...(title.trim() ? { title: title.trim() } : {}),
            frame,
          });
      if (!result.ok) {
        setError(
          describeCommandError(result.error) ||
            t(
              decision
                ? "decision.updateFailed"
                : "decision.createFailed",
            ),
        );
        return;
      }
      toast.success(t("decision.saved"));
      onOpenChange(false);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t(
              decision
                ? "decision.updateFailed"
                : "decision.createFailed",
            ),
      );
    } finally {
      setBusy(false);
    }
  }

  const countChip = (
    label: string,
    count: number,
    valid: boolean,
  ) => (
    <span
      key={label}
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[0.62rem]",
        valid
          ? "border-border/70 bg-muted/30 text-muted-foreground"
          : "border-destructive/30 bg-destructive/5 text-destructive",
      )}
    >
      {label} {count}
    </span>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scale className="size-4 text-primary" />
            {t("decision.title")}
          </DialogTitle>
          <DialogDescription>{t("decision.hint")}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="decision-title">{t("decision.name")}</Label>
            <Input
              id="decision-title"
              value={title}
              maxLength={160}
              placeholder={t("decision.titlePlaceholder")}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {countChip(
              t("decision.role.question"),
              counts.question,
              counts.question === 1,
            )}
            {countChip(
              t("decision.role.option"),
              counts.option,
              counts.option >= LIMITS.minOptions &&
                counts.option <= LIMITS.maxOptions,
            )}
            {countChip(
              t("decision.role.criterion"),
              counts.criterion,
              counts.criterion >= 1 &&
                counts.criterion <= LIMITS.maxCriteria,
            )}
            {countChip(
              t("decision.role.scenario"),
              counts.scenario,
              counts.scenario <= LIMITS.maxScenarios,
            )}
            {countChip(
              t("decision.role.evidence"),
              counts.evidence,
              counts.evidence <= LIMITS.maxEvidence,
            )}
            <span className="text-[0.62rem] text-muted-foreground">
              {t("decision.totalCount", {
                count: total,
                max: LIMITS.maxTotal,
              })}
            </span>
          </div>

          <div className="grid gap-2">
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t("decision.filter")}
                  className="h-8 pl-7 text-xs"
                />
              </div>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={applySuggestions}
              >
                <Sparkles data-icon="inline-start" />
                {t("decision.suggest")}
              </Button>
            </div>

            <div className="max-h-[42vh] overflow-y-auto rounded-lg border border-border/70">
              {filteredObjects.length === 0 ? (
                <p className="p-3 text-xs text-muted-foreground">
                  {t("decision.noCards")}
                </p>
              ) : (
                filteredObjects.map((object) => {
                  const value = roles[object.id] ?? ROLE_NONE;
                  const selected = selectedObjectIds.includes(object.id);
                  return (
                    <div
                      key={object.id}
                      className="flex items-center gap-2 border-b border-border/50 px-2.5 py-2 last:border-b-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium">
                            {object.title}
                          </span>
                          {selected && (
                            <span className="shrink-0 rounded bg-primary/10 px-1 py-0.5 text-[0.55rem] text-primary">
                              {t("decision.selectedHint")}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[0.6rem] text-muted-foreground">
                          <span>{t(objectTypeLabelKey(object.type))}</span>
                          {object.tags.map((tag) => (
                            <span key={tag} className="text-muted-foreground/80">
                              #{tag}
                            </span>
                          ))}
                        </div>
                      </div>
                      <Select
                        value={value}
                        onValueChange={(next) =>
                          setRole(object.id, next as RoleValue)
                        }
                      >
                        <SelectTrigger className="h-7 w-28 shrink-0 text-[0.68rem]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={ROLE_NONE}>
                            {t("decision.roleIgnore")}
                          </SelectItem>
                          {ROLE_ORDER.filter((role) =>
                            rolesForType(object.type).includes(role),
                          ).map((role) => (
                            <SelectItem key={role} value={role}>
                              {t(ROLE_LABEL_KEYS[role])}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_1fr]">
            <div className="grid gap-1.5">
              <Label>{t("decision.composition")}</Label>
              <Select
                value={composition}
                onValueChange={(value) =>
                  setComposition(value as OptionComposition)
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="alternatives">
                    {t("decision.composition.alternatives")}
                  </SelectItem>
                  <SelectItem value="composable">
                    {t("decision.composition.composable")}
                  </SelectItem>
                  <SelectItem value="mixed">
                    {t("decision.composition.mixed")}
                  </SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[0.62rem] text-muted-foreground">
                {t("decision.compositionHint")}
              </p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="decision-notes">
                {t("decision.compositionNotes")}
              </Label>
              <Textarea
                id="decision-notes"
                value={compositionNotes}
                rows={3}
                disabled={composition !== "mixed"}
                placeholder={t("decision.compositionNotesPlaceholder")}
                onChange={(event) =>
                  setCompositionNotes(event.target.value)
                }
                className="min-h-20 resize-y text-xs"
              />
            </div>
          </div>

          {archived && (
            <p className="rounded-md border border-border/70 bg-muted/30 px-2.5 py-2 text-xs text-muted-foreground">
              {t("decision.archivedHint")}
            </p>
          )}
          {!discussion && (
            <p className="rounded-md border border-destructive/25 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
              {t("decision.noDiscussion")}
            </p>
          )}
          {!roleCountsValid && (
            <p className="flex items-start gap-1.5 rounded-md border border-destructive/25 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              {t("decision.invalid")}
            </p>
          )}
          {!notesValid && (
            <p className="flex items-start gap-1.5 rounded-md border border-destructive/25 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              {t("decision.mixedNotesRequired")}
            </p>
          )}
          {error && (
            <p className="rounded-md border border-destructive/25 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={!canSave}
            onClick={() => void save()}
          >
            {busy ? t("decision.saving") : t("decision.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
