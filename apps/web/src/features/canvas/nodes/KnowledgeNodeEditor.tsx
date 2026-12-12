import { useEffect, useRef } from "react";
import { Check, LoaderCircle } from "lucide-react";
import type { KnowledgeObjectType } from "@thinking/core";
import { useObjectSaveController } from "../../knowledge/editor/use-object-save-controller";
import { MarkdownEditor } from "../../knowledge/editor/MarkdownEditor";
import {
  objectTypeIcon,
  objectTypeLabelKey,
} from "../../knowledge/object-type-meta";
import { useI18n } from "../../../i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface KnowledgeNodeEditorProps {
  objectId: string;
  objectType: KnowledgeObjectType;
  onClose: () => void;
}

/** In-card WYSIWYG Markdown editor (temporary expanded size; not persisted). */
export function KnowledgeNodeEditor({
  objectId,
  objectType,
  onClose,
}: KnowledgeNodeEditorProps) {
  const { t } = useI18n();
  const TypeIcon = objectTypeIcon(objectType);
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

  if (loading || revision == null) {
    return (
      <div className="knowledge-node__editor-loading nodrag nopan">
        <LoaderCircle className="size-3.5 animate-spin" />
        {t("editor.loading")}
      </div>
    );
  }

  return (
    <div className="knowledge-node__editor nodrag nopan nowheel">
      <div className="knowledge-node__editor-meta">
        <span className="knowledge-node__type-row">
          <span className="knowledge-node__type-icon" aria-hidden>
            <TypeIcon />
          </span>
          <span className="knowledge-node__type">
            {t(objectTypeLabelKey(objectType))}
          </span>
        </span>
        <span className="knowledge-node__edit-status">
          {saving ? (
            <>
              <LoaderCircle className="size-3 animate-spin" />
              {t("inline.saving")}
            </>
          ) : (
            <>
              <Check className="size-3" />
              {t("inline.saved")}
            </>
          )}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="ml-auto"
          onClick={() => void flushSave().then(onClose)}
        >
          {t("inline.done")}
        </Button>
      </div>

      {conflict && (
        <div className="knowledge-node__conflict" role="alert">
          <p>{t("editor.conflictBody")}</p>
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

      <Input
        value={title}
        disabled={Boolean(conflict)}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => void flushSave()}
        onMouseDown={(e) => e.stopPropagation()}
        placeholder={t("editor.fieldTitle")}
        className="knowledge-node__title-input h-auto border-0 bg-transparent px-0 text-base font-semibold shadow-none focus-visible:ring-0"
      />

      <div className="knowledge-node__editor-body">
        <MarkdownEditor
          editorKey={`${objectId}:${editorSession}`}
          initialMarkdown={body}
          readonly={Boolean(conflict)}
          onMarkdownChange={setBody}
          onBlur={() => void flushSave()}
          variant="card"
          className="knowledge-node__milkdown"
        />
      </div>
    </div>
  );
}
