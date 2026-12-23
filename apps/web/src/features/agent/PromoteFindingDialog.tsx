import { useEffect, useState } from "react";
import type { KnowledgeObjectType } from "@thinking/core";
import { LoaderCircle, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { useCanvasUI } from "../../state/canvas-ui";
import { useI18n } from "../../i18n";
import { deriveShortTitle } from "../../lib/short-title";
import { AgentApiError, agentApi } from "./agent-gateway";
import { describeAgentEvidenceRef } from "./agent-evidence";
import type {
  AgentEvidenceRecordDto,
  AgentResearchFindingDto,
  PromoteAgentFindingResponseDto,
} from "./agent-types";
import {
  OBJECT_TYPES,
  objectTypeLabelKey,
} from "../knowledge/object-type-meta";
import { Badge } from "@/components/ui/badge";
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

export interface PromoteFindingDialogProps {
  runId: string;
  finding: AgentResearchFindingDto | null;
  evidenceRecords?: AgentEvidenceRecordDto[];
  onOpenChange: (open: boolean) => void;
  onCreated?: (created: PromoteAgentFindingResponseDto) => void;
}

export function PromoteFindingDialog({
  runId,
  finding,
  evidenceRecords,
  onOpenChange,
  onCreated,
}: PromoteFindingDialogProps) {
  const { t } = useI18n();
  const [type, setType] = useState<KnowledgeObjectType>("claim");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!finding) return;
    setType("claim");
    setTitle(deriveShortTitle(finding.statement, t("agent.promote.untitled")));
    setBody(finding.statement);
    setBusy(false);
    setError(null);
  }, [finding?.id, t]);

  const recordsByRef = new Map(
    (evidenceRecords ?? []).map((record) => [record.ref, record]),
  );
  const evidenceLinks = finding
    ? finding.evidenceLinks.filter(
        (link, index, links) =>
          links.findIndex((item) => item.ref === link.ref) === index,
      )
    : [];

  async function promote() {
    if (!finding || busy) return;
    const nextTitle = title.trim();
    if (!nextTitle) return;
    setBusy(true);
    setError(null);
    try {
      const created = await agentApi.promoteFinding(runId, finding.id, {
        type,
        title: nextTitle,
        body,
      });
      useCanvasUI.getState().bumpDataVersion();
      toast.success(t("agent.promote.ready"));
      onCreated?.(created);
      onOpenChange(false);
    } catch (cause) {
      setError(
        cause instanceof AgentApiError
          ? cause.message || t("agent.promote.failed")
          : t("agent.promote.failed"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={Boolean(finding)}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[88vh] gap-3 overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TrendingUp className="size-4 text-primary" />
            {t("agent.promote.title", { findingId: finding?.id ?? "" })}
          </DialogTitle>
          <DialogDescription>{t("agent.promote.hint")}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>{t("agent.promote.type")}</Label>
            <Select
              value={type}
              onValueChange={(value) =>
                setType(value as KnowledgeObjectType)
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OBJECT_TYPES.map((objectType) => (
                  <SelectItem key={objectType} value={objectType}>
                    {t(objectTypeLabelKey(objectType))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="finding-promote-title">
              {t("agent.promote.cardTitle")}
            </Label>
            <Input
              id="finding-promote-title"
              value={title}
              maxLength={160}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="finding-promote-body">
              {t("agent.promote.cardBody")}
            </Label>
            <Textarea
              id="finding-promote-body"
              value={body}
              rows={6}
              className="min-h-28 resize-y text-sm"
              onChange={(event) => setBody(event.target.value)}
            />
          </div>

          <div className="grid gap-1.5 rounded-lg border border-border/70 bg-muted/20 p-2.5">
            <h4 className="text-[0.68rem] font-semibold">
              {t("agent.promote.dependencies", {
                count: evidenceLinks.length,
              })}
            </h4>
            <p className="text-[0.62rem] leading-relaxed text-muted-foreground">
              {t("agent.promote.dependenciesHint")}
            </p>
            {evidenceLinks.length === 0 ? (
              <p className="text-[0.65rem] text-muted-foreground">
                {t("agent.promote.noDependencies")}
              </p>
            ) : (
              <ul className="grid gap-1.5">
                {evidenceLinks.map((link) => {
                  const record = recordsByRef.get(link.ref);
                  const description = describeAgentEvidenceRef(link.ref);
                  const version = record?.revision ?? description.version;
                  return (
                    <li
                      key={link.ref}
                      className="grid gap-0.5 rounded-md border border-border/60 bg-background/60 p-1.5"
                    >
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge
                          variant="outline"
                          className="text-[0.58rem]"
                        >
                          {description.label}
                        </Badge>
                        {version && (
                          <code
                            className="rounded bg-muted px-1 py-0.5 text-[0.58rem] text-muted-foreground"
                            title={version}
                          >
                            {version.slice(0, 16)}
                          </code>
                        )}
                      </div>
                      <code className="break-all text-[0.58rem] text-muted-foreground">
                        {link.ref}
                      </code>
                      {record?.excerpt && (
                        <p className="whitespace-pre-wrap break-words rounded bg-muted/40 px-1.5 py-1 font-mono text-[0.58rem] text-muted-foreground">
                          {record.excerpt.length > 240
                            ? `${record.excerpt.slice(0, 239)}…`
                            : record.excerpt}
                          {record.excerptTruncated
                            ? ` (${t("agent.result.excerptTruncated")})`
                            : ""}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-md border border-destructive/25 bg-destructive/5 px-2.5 py-2 text-xs text-destructive"
            >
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
            disabled={busy || !title.trim()}
            onClick={() => void promote()}
          >
            {busy ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <TrendingUp className="size-4" />
            )}
            {busy ? t("agent.promote.creating") : t("agent.promote.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
