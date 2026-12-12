import { memo, useMemo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { Check, LoaderCircle, PanelRight, Trash2 } from "lucide-react";
import type { KnowledgeNodeData } from "../adapter/projector";
import {
  objectTypeAccent,
  objectTypeIcon,
  objectTypeLabelKey,
  objectTypeRoleKey,
} from "../../knowledge/object-type-meta";
import { MarkdownEditor } from "../../knowledge/editor/MarkdownEditor";
import { useObjectSaveController } from "../../knowledge/editor/use-object-save-controller";
import { useCanvasUI } from "../../../state/canvas-ui";
import { useI18n } from "../../../i18n";
import { dispatch } from "../../../app/commands";
import { describeCommandError } from "../../../app/command-result";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { CardShell } from "./card/CardShell";
import { CardSignals } from "./card/CardSignals";
import { SemanticFields } from "./card/SemanticFields";

function KnowledgeNodeComponent({
  id,
  data,
  selected,
}: NodeProps<Node<KnowledgeNodeData, "knowledge">>) {
  const { t } = useI18n();
  const setFocusedPlacement = useCanvasUI((s) => s.setEditingPlacement);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const focusedPlacementId = useCanvasUI((s) => s.editingPlacementId);
  const focused = focusedPlacementId === data.placementId;
  const Icon = objectTypeIcon(data.objectType);
  const accent = objectTypeAccent(data.objectType);

  const seed = useMemo(
    () => ({
      title: data.title,
      body: data.body,
      revision: data.objectRevision,
      details: data.details,
    }),
    [data.title, data.body, data.objectRevision, data.details],
  );

  const {
    title,
    body,
    details,
    conflict,
    editorSession,
    saving,
    setTitle,
    setBody,
    setDetails,
    flushSave,
    keepLocalAndRebase,
    reloadRemote,
  } = useObjectSaveController(data.objectId, seed, { remoteSync: false });

  const resolvedDetails = details ?? data.details;

  async function openInPanel() {
    await flushSave();
    setEditingObject(data.objectId);
  }

  async function removeFromBoard() {
    const ok = window.confirm(t("canvas.removeOne"));
    if (!ok) return;
    await flushSave();
    const result = await dispatch({
      type: "remove_placement",
      placementId: data.placementId,
      expectedRevision: data.placementRevision,
    });
    if (!result.ok) {
      setLastError(describeCommandError(result.error));
    }
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div>
          <CardShell
            objectType={data.objectType}
            accent={accent}
            selected={selected}
            focused={focused}
            data-id={id}
          >
            <Handle
              type="target"
              position={Position.Left}
              className="node-handle"
              isConnectable
            />

            <div className="knowledge-node__header">
              <div className="knowledge-node__type-row">
                <span className="knowledge-node__type-icon" aria-hidden>
                  <Icon />
                </span>
                <div className="min-w-0">
                  <span className="knowledge-node__type">
                    {t(objectTypeLabelKey(data.objectType))}
                  </span>
                  <div className="truncate text-[0.62rem] text-muted-foreground">
                    {t(objectTypeRoleKey(data.objectType))}
                  </div>
                </div>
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

              <CardSignals
                objectType={data.objectType}
                details={resolvedDetails}
                relationStats={data.relationStats}
              />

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

            <SemanticFields
              objectType={data.objectType}
              details={resolvedDetails}
              disabled={Boolean(conflict)}
              onChange={setDetails}
            />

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
          </CardShell>
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent className="min-w-44 rounded-xl">
        <ContextMenuItem
          className="gap-2 rounded-lg"
          onSelect={() => void openInPanel()}
        >
          <PanelRight className="size-3.5" />
          {t("cardMenu.openPanel")}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          variant="destructive"
          className="gap-2 rounded-lg"
          onSelect={() => void removeFromBoard()}
        >
          <Trash2 className="size-3.5" />
          {t("cardMenu.remove")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

export const KnowledgeNode = memo(KnowledgeNodeComponent);
