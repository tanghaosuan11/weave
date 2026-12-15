import { useEffect, useState } from "react";
import { Quote } from "lucide-react";
import {
  RELATION_TYPES,
  type KnowledgeObjectType,
  type RelationType,
} from "@thinking/core";
import { useI18n } from "../../i18n";
import {
  OBJECT_TYPES,
  objectTypeIcon,
  objectTypeLabelKey,
  relationTypeLabelKey,
} from "../knowledge/object-type-meta";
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

export interface QuoteCardDraft {
  content: string;
  sourceMessageIds: string[];
}

export interface QuoteRelationTarget {
  objectId: string;
  title: string;
  type: KnowledgeObjectType;
}

export interface QuoteRelationDraft {
  targetObjectId: string;
  type: RelationType;
}

interface QuoteCardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draft: QuoteCardDraft | null;
  discussionTitle: string;
  relationTargets: QuoteRelationTarget[];
  onConfirm: (
    title: string,
    type: KnowledgeObjectType,
    relation?: QuoteRelationDraft,
    groupInSection?: boolean,
  ) => Promise<boolean>;
}

export function QuoteCardDialog({
  open,
  onOpenChange,
  draft,
  discussionTitle,
  relationTargets,
  onConfirm,
}: QuoteCardDialogProps) {
  const { t } = useI18n();
  const [title, setTitle] = useState("");
  const [cardType, setCardType] = useState<KnowledgeObjectType>("note");
  const [relationTargetId, setRelationTargetId] = useState("");
  const [relationType, setRelationType] =
    useState<RelationType>("related_to");
  const [groupInSection, setGroupInSection] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !draft) return;
    const firstLine =
      draft.content
        .split(/\r?\n/)
        .map((line) => line.replace(/^[#>*\-\s]+/, "").trim())
        .find(Boolean) ?? "";
    const base = firstLine || discussionTitle || t("quickCapture.savedTitle");
    setTitle(
      t("quickCapture.quotePrefix", {
        text: base.slice(0, 100),
      }),
    );
    setCardType("note");
    setRelationTargetId(
      relationTargets.find((target) => target.type === "question")
        ?.objectId ??
        relationTargets[0]?.objectId ??
        "",
    );
    setRelationType("related_to");
    setGroupInSection(true);
    setSaving(false);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draft?.content, draft?.sourceMessageIds.join("|")]);

  async function confirm() {
    if (!draft || saving) return;
    const nextTitle = title.trim();
    if (!nextTitle) {
      setError(t("quickCapture.quoteNeedsTitle"));
      return;
    }
    setSaving(true);
    setError(null);
    const relation = relationTargetId
      ? { targetObjectId: relationTargetId, type: relationType }
      : undefined;
    const ok = await onConfirm(
      nextTitle,
      cardType,
      relation,
      groupInSection,
    );
    setSaving(false);
    if (ok) onOpenChange(false);
    else setError(t("quickCapture.quoteSaveFailed"));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Quote className="size-4 text-primary" />
            {t("quickCapture.quoteTitle")}
          </DialogTitle>
          <DialogDescription>
            {t("quickCapture.quoteHint")}
          </DialogDescription>
        </DialogHeader>

        {draft && (
          <div className="grid gap-3">
            <p className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5 text-[0.65rem] leading-relaxed text-muted-foreground">
              {t("quickCapture.quoteSource", {
                title: discussionTitle || t("sourceMessages.untitledDiscussion"),
                count: new Set(draft.sourceMessageIds).size,
              })}
            </p>
            <label className="grid gap-1.5">
              <Label htmlFor="quote-card-title">
                {t("quickCapture.quoteCardTitle")}
              </Label>
              <Input
                id="quote-card-title"
                value={title}
                maxLength={140}
                onChange={(event) => setTitle(event.target.value)}
                disabled={saving}
              />
            </label>
            <label className="grid gap-1.5">
              <span className="text-[0.62rem] font-medium">
                {t("quickCapture.quoteCardType")}
              </span>
              <div className="relative">
                <select
                  value={cardType}
                  disabled={saving}
                  onChange={(event) =>
                    setCardType(
                      event.target.value as KnowledgeObjectType,
                    )
                  }
                  className="h-9 w-full appearance-none rounded-md border border-border bg-transparent pr-8 pl-8 text-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {OBJECT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(objectTypeLabelKey(type))}
                    </option>
                  ))}
                </select>
                {(() => {
                  const Icon = objectTypeIcon(cardType);
                  return (
                    <Icon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  );
                })()}
              </div>
              <span className="text-[0.6rem] text-muted-foreground">
                {t("quickCapture.quoteCardTypeHint")}
              </span>
            </label>
            <label className="flex items-start gap-2 text-[0.62rem] leading-relaxed text-muted-foreground">
              <input
                type="checkbox"
                checked={groupInSection}
                disabled={saving}
                onChange={(event) =>
                  setGroupInSection(event.target.checked)
                }
                className="mt-0.5 size-3 accent-primary"
              />
              <span>
                {t("quickCapture.quoteGroupSection", {
                  title: discussionTitle || t("sourceMessages.untitledDiscussion"),
                })}
              </span>
            </label>
            {relationTargets.length > 0 && (
              <div className="grid grid-cols-[minmax(0,1fr)_9rem] gap-2">
                <label className="grid gap-1.5">
                  <span className="text-[0.62rem] font-medium">
                    {t("quickCapture.quoteRelationTarget")}
                  </span>
                  <select
                    value={relationTargetId}
                    disabled={saving}
                    onChange={(event) =>
                      setRelationTargetId(event.target.value)
                    }
                    className="h-9 w-full rounded-md border border-border bg-transparent px-2.5 text-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    <option value="">
                      {t("quickCapture.quoteNoRelation")}
                    </option>
                    {relationTargets.map((target) => (
                      <option
                        key={target.objectId}
                        value={target.objectId}
                      >
                        {target.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[0.62rem] font-medium">
                    {t("quickCapture.quoteRelationType")}
                  </span>
                  <select
                    value={relationType}
                    disabled={saving || !relationTargetId}
                    onChange={(event) =>
                      setRelationType(event.target.value as RelationType)
                    }
                    className="h-9 w-full rounded-md border border-border bg-transparent px-2.5 text-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    {RELATION_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {t(relationTypeLabelKey(type))}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <div className="grid gap-1.5">
              <span className="text-[0.62rem] font-medium">
                {t("quickCapture.quoteContent")}
              </span>
              <div className="max-h-52 overflow-y-auto rounded-md border border-border/70 bg-muted/20 px-2.5 py-2 text-xs leading-relaxed whitespace-pre-wrap">
                {draft.content}
              </div>
            </div>
            {error && (
              <p className="text-[0.65rem] text-destructive">{error}</p>
            )}
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={saving || !draft}
            onClick={() => void confirm()}
          >
            {saving
              ? t("quickCapture.quoteSaving")
              : t("quickCapture.quoteConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
