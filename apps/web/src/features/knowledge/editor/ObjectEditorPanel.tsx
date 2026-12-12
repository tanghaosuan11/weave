import { useEffect, useRef, useState } from "react";
import type { KnowledgeObject } from "@thinking/core";
import { api } from "../../../infrastructure/http/api";
import { dispatch } from "../../../app/commands";
import { useCanvasUI } from "../../../state/canvas-ui";
import { MarkdownEditor } from "./MarkdownEditor";

const DEBOUNCE_MS = 700;

export function ObjectEditorPanel() {
  const editingObjectId = useCanvasUI((s) => s.editingObjectId);
  const dataVersion = useCanvasUI((s) => s.dataVersion);
  const setEditingObject = useCanvasUI((s) => s.setEditingObject);
  const setLastError = useCanvasUI((s) => s.setLastError);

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
      <aside className="editor-panel editor-panel--empty">
        <p>Select a card and click Edit to open the knowledge editor.</p>
      </aside>
    );
  }

  if (!object || revision == null) {
    return <aside className="editor-panel">Loading…</aside>;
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
        setLastError("Content changed elsewhere — resolve the conflict before saving.");
        return;
      }
      setLastError(`${result.error.code}: ${result.error.message}`);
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
    // Take remote revision token but keep local draft; next save overwrites intentionally.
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

  return (
    <aside className="editor-panel">
      <header className="editor-panel__header">
        <div>
          <span className="pill">{object.type}</span>
          <h2>Edit knowledge</h2>
        </div>
        <button type="button" className="ghost" onClick={() => setEditingObject(null)}>
          Close
        </button>
      </header>

      {conflict && (
        <div className="editor-conflict" role="alert">
          <p>
            Remote revision changed. Your local draft was kept — choose how to
            continue.
          </p>
          <div className="editor-conflict__actions">
            <button type="button" onClick={reloadRemote}>
              Load remote
            </button>
            <button type="button" className="primary" onClick={keepLocalAndRebase}>
              Keep mine &amp; overwrite
            </button>
          </div>
        </div>
      )}

      <label className="field">
        <span>Title</span>
        <input
          value={title}
          disabled={Boolean(conflict)}
          onChange={(e) => {
            const value = e.target.value;
            setTitle(value);
            scheduleSave(value, body);
          }}
          onBlur={flushSave}
        />
      </label>

      <div className="field field--grow">
        <span>Body</span>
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
    </aside>
  );
}
