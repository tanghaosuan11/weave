import { memo, useEffect, useMemo, useRef } from "react";
import {
  Handle,
  Position,
  useUpdateNodeInternals,
  type NodeProps,
  type Node,
} from "@xyflow/react";
import { Check, LoaderCircle } from "lucide-react";
import type { KnowledgeNodeData } from "../adapter/projector";
import {
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
} from "../../knowledge/object-type-meta";
import { MarkdownEditor } from "../../knowledge/editor/MarkdownEditor";
import { useObjectSaveController } from "../../knowledge/editor/use-object-save-controller";
import { useCanvasUI } from "../../../state/canvas-ui";
import { useI18n } from "../../../i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function KnowledgeNodeComponent({
  data,
  selected,
}: NodeProps<Node<KnowledgeNodeData, "knowledge">>) {
  const { t } = useI18n();
  const setFocusedPlacement = useCanvasUI((s) => s.setEditingPlacement);
  const focusedPlacementId = useCanvasUI((s) => s.editingPlacementId);
  const focused = focusedPlacementId === data.placementId;
  const Icon = objectTypeIcon(data.objectType);
  const accent = objectTypeAccent(data.objectType);
  const rootRef = useRef<HTMLDivElement>(null);
  const updateNodeInternals = useUpdateNodeInternals();

  const seed = useMemo(
    () => ({
      title: data.title,
      body: data.body,
      revision: data.objectRevision,
    }),
    [data.title, data.body, data.objectRevision],
  );

  const {
    title,
    body,
    conflict,
    editorSession,
    saving,
    setTitle,
    setBody,
    flushSave,
    keepLocalAndRebase,
    reloadRemote,
  } = useObjectSaveController(data.objectId, seed, { remoteSync: false });

  // Keep edge handles aligned as Markdown content grows/shrinks.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      updateNodeInternals(data.placementId);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [data.placementId, updateNodeInternals, body, title]);

  return (
    <div
      ref={rootRef}
      className={`knowledge-node type-${data.objectType}${selected ? " selected" : ""}${focused ? " knowledge-node--focused" : ""}`}
      style={{ ["--node-accent" as string]: accent }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="node-handle"
        isConnectable
      />

      <div className="knowledge-node__drag-strip" title={t("inline.dragHint")}>
        <span />
        <span />
        <span />
      </div>

      <div className="knowledge-node__header">
        <div className="knowledge-node__type-row">
          <span className="knowledge-node__type-icon" aria-hidden>
            <Icon />
          </span>
          <span className="knowledge-node__type">
            {t(objectTypeLabelKey(data.objectType))}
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
        </div>
        <Input
          value={title}
          disabled={Boolean(conflict)}
          onChange={(e) => setTitle(e.target.value)}
          onFocus={() => setFocusedPlacement(data.placementId)}
          onBlur={() => void flushSave()}
          onMouseDown={(e) => e.stopPropagation()}
          placeholder={t("editor.fieldTitle")}
          className="knowledge-node__title-input nodrag nopan h-auto border-0 bg-transparent px-0 font-heading text-base font-semibold shadow-none focus-visible:ring-0"
        />
      </div>

      {conflict && (
        <div className="knowledge-node__conflict nodrag nopan" role="alert">
          <p>{t("editor.conflictBody")}</p>
          <div className="flex justify-end gap-1">
            <Button type="button" variant="outline" size="xs" onClick={reloadRemote}>
              {t("editor.loadRemote")}
            </Button>
            <Button type="button" size="xs" onClick={keepLocalAndRebase}>
              {t("editor.keepMine")}
            </Button>
          </div>
        </div>
      )}

      {!data.collapsed && (
        <div
          className="knowledge-node__body knowledge-node__body--editor"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <MarkdownEditor
            editorKey={`${data.objectId}:${editorSession}`}
            initialMarkdown={body}
            readonly={Boolean(conflict)}
            onMarkdownChange={setBody}
            onFocus={() => setFocusedPlacement(data.placementId)}
            onBlur={() => void flushSave()}
            variant="card"
            className="knowledge-node__cm"
          />
        </div>
      )}

      <Handle
        type="source"
        position={Position.Right}
        className="node-handle"
        isConnectable
      />
    </div>
  );
}

export const KnowledgeNode = memo(KnowledgeNodeComponent);
