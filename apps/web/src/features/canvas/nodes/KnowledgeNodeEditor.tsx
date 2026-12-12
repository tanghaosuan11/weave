import { useEffect, useRef } from "react";
import { Check, LoaderCircle } from "lucide-react";
import type { KnowledgeObjectType } from "@thinking/core";
import { useObjectSaveController } from "../../knowledge/editor/use-object-save-controller";
import { MarkdownEditor } from "../../knowledge/editor/MarkdownEditor";
import { useI18n } from "../../../i18n";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface KnowledgeNodeEditorProps {
  objectId: string;
  objectType: KnowledgeObjectType;
  onClose: () => void;
}

export function KnowledgeNodeEditor({
  objectId,
  objectType,
  onClose,
}: KnowledgeNodeEditorProps) {
  const { t } = useI18n();
  const {
    title,
    body,
    revision,
    conflict,
    editorSession,
    loading,
    saving,
    setTitle,
    setBody,
    flushSave,
    keepLocalAndRebase,
    reloadRemote,
  } = useObjectSaveController(objectId);

  const flushRef = useRef(flushSave);
  flushRef.current = flushSave;

  useEffect(() => {
    return () => {
      void flushRef.current();
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        void (async () => {
          await flushSave();
          onClose();
        })();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void flushSave();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [flushSave, onClose]);

  async function handleClose() {
    await flushSave();
    onClose();
  }

  if (loading || revision == null) {
    return (
      <div className="knowledge-node knowledge-node--editing nodrag nopan nowheel">
        <div className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
          <LoaderCircle className="size-3.5 animate-spin" />
          {t("editor.loading")}
        </div>
      </div>
    );
  }

  return (
    <div className="knowledge-node knowledge-node--editing nodrag nopan nowheel">
      <header className="flex items-center justify-between gap-2 border-b border-border/70 px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Badge
            variant="secondary"
            className="font-mono text-[0.6rem] uppercase"
          >
            {objectType}
          </Badge>
          <span className="text-[0.65rem] font-medium tracking-wide text-primary uppercase">
            {t("inline.editing")}
          </span>
        </div>
        <div className="flex items-center gap-1 text-[0.65rem] text-muted-foreground">
          {saving ? (
            <>
              <LoaderCircle className="size-3 animate-spin" />
              {t("inline.saving")}
            </>
          ) : (
            <>
              <Check className="size-3 text-primary" />
              {t("inline.saved")}
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="ml-1"
            onClick={() => void handleClose()}
          >
            {t("inline.done")}
          </Button>
        </div>
      </header>

      {conflict && (
        <div
          className="grid gap-1.5 border-b border-destructive/30 bg-destructive/5 px-2.5 py-2"
          role="alert"
        >
          <p className="text-xs">{t("editor.conflictBody")}</p>
          <div className="flex justify-end gap-1">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={reloadRemote}
            >
              {t("editor.loadRemote")}
            </Button>
            <Button type="button" size="xs" onClick={keepLocalAndRebase}>
              {t("editor.keepMine")}
            </Button>
          </div>
        </div>
      )}

      <div className="grid gap-1.5 px-2.5 pt-2">
        <label className="text-[0.65rem] text-muted-foreground">
          {t("editor.fieldTitle")}
        </label>
        <Input
          value={title}
          disabled={Boolean(conflict)}
          className="h-8"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => void flushSave()}
          onMouseDown={(e) => e.stopPropagation()}
        />
      </div>

      <div className="grid min-h-0 flex-1 gap-1.5 px-2.5 pt-2 pb-2">
        <label className="text-[0.65rem] text-muted-foreground">
          {t("editor.fieldBody")}
        </label>
        <div className="knowledge-node__editor-scroll">
          <MarkdownEditor
            editorKey={`${objectId}:${editorSession}`}
            initialMarkdown={body}
            readonly={Boolean(conflict)}
            onMarkdownChange={setBody}
            onBlur={() => void flushSave()}
            className="knowledge-node__milkdown"
          />
        </div>
        <p className="text-[0.65rem] text-muted-foreground">
          {t("inline.hints")}
        </p>
      </div>
    </div>
  );
}
