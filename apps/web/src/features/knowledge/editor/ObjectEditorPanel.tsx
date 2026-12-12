import { useEffect, useRef, useState } from "react";
import type { KnowledgeObject } from "@thinking/core";
import { Paperclip, X } from "lucide-react";
import { api } from "../../../infrastructure/http/api";
import { dispatch } from "../../../app/commands";
import { describeCommandError } from "../../../app/command-result";
import { useCanvasUI } from "../../../state/canvas-ui";
import { useI18n } from "../../../i18n";
import { httpAttachmentPort } from "../attachments/port";
import { MarkdownEditor } from "./MarkdownEditor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";

const DEBOUNCE_MS = 700;

export function ObjectEditorPanel() {
  const { t } = useI18n();
  const editingObjectId = useCanvasUI((s) => s.editingObjectId);
  const workspaceId = useCanvasUI((s) => s.workspaceId);
  const dataVersion = useCanvasUI((s) => s.dataVersion);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setLastError = useCanvasUI((s) => s.setLastError);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [object, setObject] = useState<KnowledgeObject | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [revision, setRevision] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{
    remote: KnowledgeObject;
  } | null>(null);
  const [session, setSession] = useState(0);

  const timer = useRef<number | null>(null);
  const dirty = useRef(false);
  const titleRef = useRef(title);
  const bodyRef = useRef(body);
  const revisionRef = useRef(revision);
  titleRef.current = title;
  bodyRef.current = body;
  revisionRef.current = revision;

  useEffect(() => {
    let cancelled = false;
    if (!editingObjectId) {
      setObject(null);
      setConflict(null);
      dirty.current = false;
      return;
    }
    void api.getObject(editingObjectId).then((data) => {
      if (cancelled) return;
      setObject(data);
      if (!dirty.current) {
        setTitle(data.title);
        setBody(data.body.text);
        setRevision(data.revision);
        setConflict(null);
        setSession((n) => n + 1);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [editingObjectId, dataVersion]);

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  if (!editingObjectId) {
    return (
      <aside className="flex min-h-0 flex-col justify-center border-l border-border bg-card/70 p-6 text-sm text-muted-foreground backdrop-blur-md max-[1100px]:max-h-[40vh] max-[1100px]:border-t max-[1100px]:border-l-0">
        <p>{t("editor.empty")}</p>
      </aside>
    );
  }

  if (!object || revision == null) {
    return (
      <aside className="flex min-h-0 flex-col border-l border-border bg-card/70 p-6 text-muted-foreground backdrop-blur-md">
        {t("editor.loading")}
      </aside>
    );
  }

  async function save(nextTitle: string, nextBody: string, rev: string) {
    const result = await dispatch({
      type: "update_object",
      objectId: object!.id,
      expectedRevision: rev,
      patch: {
        title: nextTitle,
        body: { format: "markdown", text: nextBody },
      },
    });
    if (!result.ok) {
      if (result.error.code === "REVISION_CONFLICT") {
        const remote = await api.getObject(object!.id);
        setConflict({ remote });
        setLastError(t("editor.conflictToast"));
        return;
      }
      setLastError(describeCommandError(result.error));
      return;
    }
    dirty.current = false;
    setConflict(null);
    const fresh = await api.getObject(object!.id);
    setRevision(fresh.revision);
    setObject(fresh);
  }

  function scheduleSave(nextTitle: string, nextBody: string) {
    if (conflict) return;
    dirty.current = true;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const rev = revisionRef.current;
      if (rev) void save(nextTitle, nextBody, rev);
    }, DEBOUNCE_MS);
  }

  function flushSave() {
    if (!revisionRef.current || !dirty.current || conflict) return;
    if (timer.current) window.clearTimeout(timer.current);
    void save(titleRef.current, bodyRef.current, revisionRef.current);
  }

  function keepLocalAndRebase() {
    if (!conflict) return;
    setRevision(conflict.remote.revision);
    revisionRef.current = conflict.remote.revision;
    setConflict(null);
    dirty.current = true;
    void save(titleRef.current, bodyRef.current, conflict.remote.revision);
  }

  function reloadRemote() {
    if (!conflict) return;
    dirty.current = false;
    setTitle(conflict.remote.title);
    setBody(conflict.remote.body.text);
    setRevision(conflict.remote.revision);
    setObject(conflict.remote);
    setConflict(null);
    setSession((n) => n + 1);
  }

  async function attachFile(file: File) {
    if (!workspaceId || conflict) return;
    try {
      const meta = await httpAttachmentPort.upload(file, workspaceId);
      const snippet = httpAttachmentPort.toMarkdownRef(meta);
      const nextBody = body.trim().length > 0 ? `${body}\n\n${snippet}` : snippet;
      setBody(nextBody);
      scheduleSave(title, nextBody);
    } catch (error) {
      setLastError(error instanceof Error ? error.message : t("editor.uploadFailed"));
    }
  }

  return (
    <aside className="flex min-h-0 flex-col gap-3 border-l border-border bg-card/80 p-4 backdrop-blur-md max-[1100px]:max-h-[40vh] max-[1100px]:border-t max-[1100px]:border-l-0">
      <header className="flex items-start justify-between gap-3">
        <div>
          <Badge variant="secondary" className="mb-1 font-mono text-[0.65rem] uppercase">
            {object.type}
          </Badge>
          <h2 className="text-base font-semibold tracking-tight">
            {t("editor.titleHeading")}
          </h2>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={Boolean(conflict)}
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip data-icon="inline-start" />
            {t("editor.attach")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => setEditingObject(null)}
          >
            <X />
            <span className="sr-only">{t("editor.close")}</span>
          </Button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void attachFile(file);
            e.currentTarget.value = "";
          }}
        />
      </header>

      {conflict && (
        <div
          className="grid gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3"
          role="alert"
        >
          <p className="text-sm">{t("editor.conflictBody")}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={reloadRemote}>
              {t("editor.loadRemote")}
            </Button>
            <Button type="button" size="sm" onClick={keepLocalAndRebase}>
              {t("editor.keepMine")}
            </Button>
          </div>
        </div>
      )}

      <div className="grid gap-2">
        <Label htmlFor="object-title">{t("editor.fieldTitle")}</Label>
        <Input
          id="object-title"
          value={title}
          disabled={Boolean(conflict)}
          onChange={(e) => {
            const value = e.target.value;
            setTitle(value);
            scheduleSave(value, body);
          }}
          onBlur={flushSave}
        />
      </div>

      <Separator />

      <div className="grid min-h-0 flex-1 gap-2">
        <Label>{t("editor.fieldBody")}</Label>
        <ScrollArea className="min-h-0 flex-1 rounded-xl border border-border">
          <div className="p-1">
            <MarkdownEditor
              editorKey={`${object.id}:${session}`}
              initialMarkdown={body}
              readonly={Boolean(conflict)}
              onMarkdownChange={(markdown) => {
                setBody(markdown);
                scheduleSave(titleRef.current, markdown);
              }}
              onBlur={flushSave}
            />
          </div>
        </ScrollArea>
      </div>
    </aside>
  );
}
