import { useCallback, useEffect, useRef, useState } from "react";
import type { KnowledgeObject } from "@thinking/core";
import { api } from "../../../infrastructure/http/api";
import { dispatch } from "../../../app/commands";
import { describeCommandError } from "../../../app/command-result";
import { useCanvasUI } from "../../../state/canvas-ui";
import { tNow } from "../../../i18n";

const DEBOUNCE_MS = 700;

export interface ObjectSaveController {
  object: KnowledgeObject | null;
  title: string;
  body: string;
  revision: string | null;
  conflict: { remote: KnowledgeObject } | null;
  /** Bumps only when content must remount Milkdown (load / take remote). */
  editorSession: number;
  loading: boolean;
  saving: boolean;
  setTitle: (value: string) => void;
  setBody: (value: string) => void;
  scheduleSave: (nextTitle: string, nextBody: string) => void;
  flushSave: () => Promise<void>;
  keepLocalAndRebase: () => void;
  reloadRemote: () => void;
  applyAttachmentSnippet: (snippet: string) => void;
}

/**
 * Shared debounce + serial save + revision conflict for panel and inline editors.
 * Local title/body win over snapshot refreshes while dirty.
 */
export function useObjectSaveController(
  objectId: string | null,
): ObjectSaveController {
  const dataVersion = useCanvasUI((s) => s.dataVersion);
  const setLastError = useCanvasUI((s) => s.setLastError);

  const [object, setObject] = useState<KnowledgeObject | null>(null);
  const [title, setTitleState] = useState("");
  const [body, setBodyState] = useState("");
  const [revision, setRevision] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{
    remote: KnowledgeObject;
  } | null>(null);
  const [editorSession, setEditorSession] = useState(0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const timer = useRef<number | null>(null);
  const dirty = useRef(false);
  const savingLock = useRef(false);
  const conflictRef = useRef(conflict);
  const titleRef = useRef(title);
  const bodyRef = useRef(body);
  const revisionRef = useRef(revision);
  conflictRef.current = conflict;
  titleRef.current = title;
  bodyRef.current = body;
  revisionRef.current = revision;

  useEffect(() => {
    let cancelled = false;
    if (!objectId) {
      setObject(null);
      setConflict(null);
      setRevision(null);
      setTitleState("");
      setBodyState("");
      dirty.current = false;
      setLoading(false);
      return;
    }
    setLoading(true);
    void api
      .getObject(objectId)
      .then((data) => {
        if (cancelled) return;
        setObject(data);
        setLoading(false);
        if (!dirty.current) {
          setTitleState(data.title);
          setBodyState(data.body.text);
          setRevision(data.revision);
          setConflict(null);
          setEditorSession((n) => n + 1);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoading(false);
        setLastError(
          error instanceof Error ? error.message : tNow("editor.loading"),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [objectId, dataVersion, setLastError]);

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  const runSaveLoop = useCallback(async () => {
    if (!objectId || savingLock.current) return;
    savingLock.current = true;
    setSaving(true);
    try {
      while (
        dirty.current &&
        revisionRef.current &&
        !conflictRef.current &&
        objectId
      ) {
        dirty.current = false;
        const nextTitle = titleRef.current;
        const nextBody = bodyRef.current;
        const rev = revisionRef.current;
        const result = await dispatch({
          type: "update_object",
          objectId,
          expectedRevision: rev,
          patch: {
            title: nextTitle,
            body: { format: "markdown", text: nextBody },
          },
        });
        if (!result.ok) {
          if (result.error.code === "REVISION_CONFLICT") {
            const remote = await api.getObject(objectId);
            setConflict({ remote });
            conflictRef.current = { remote };
            setLastError(tNow("editor.conflictToast"));
            break;
          }
          dirty.current = true;
          setLastError(describeCommandError(result.error));
          break;
        }
        const fresh = await api.getObject(objectId);
        setRevision(fresh.revision);
        revisionRef.current = fresh.revision;
        setObject(fresh);
        setConflict(null);
        conflictRef.current = null;
      }
    } finally {
      savingLock.current = false;
      setSaving(false);
    }
  }, [objectId, setLastError]);

  const scheduleSave = useCallback(
    (nextTitle: string, nextBody: string) => {
      if (conflictRef.current) return;
      dirty.current = true;
      titleRef.current = nextTitle;
      bodyRef.current = nextBody;
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        void runSaveLoop();
      }, DEBOUNCE_MS);
    },
    [runSaveLoop],
  );

  const flushSave = useCallback(async () => {
    if (timer.current) window.clearTimeout(timer.current);
    if (!dirty.current || conflictRef.current) return;
    await runSaveLoop();
  }, [runSaveLoop]);

  const setTitle = useCallback(
    (value: string) => {
      setTitleState(value);
      scheduleSave(value, bodyRef.current);
    },
    [scheduleSave],
  );

  const setBody = useCallback(
    (value: string) => {
      setBodyState(value);
      scheduleSave(titleRef.current, value);
    },
    [scheduleSave],
  );

  const keepLocalAndRebase = useCallback(() => {
    const remote = conflictRef.current?.remote;
    if (!remote) return;
    setRevision(remote.revision);
    revisionRef.current = remote.revision;
    setConflict(null);
    conflictRef.current = null;
    dirty.current = true;
    void runSaveLoop();
  }, [runSaveLoop]);

  const reloadRemote = useCallback(() => {
    const remote = conflictRef.current?.remote;
    if (!remote) return;
    dirty.current = false;
    setTitleState(remote.title);
    setBodyState(remote.body.text);
    titleRef.current = remote.title;
    bodyRef.current = remote.body.text;
    setRevision(remote.revision);
    revisionRef.current = remote.revision;
    setObject(remote);
    setConflict(null);
    conflictRef.current = null;
    setEditorSession((n) => n + 1);
  }, []);

  const applyAttachmentSnippet = useCallback(
    (snippet: string) => {
      const next =
        bodyRef.current.trim().length > 0
          ? `${bodyRef.current}\n\n${snippet}`
          : snippet;
      setBodyState(next);
      scheduleSave(titleRef.current, next);
    },
    [scheduleSave],
  );

  return {
    object,
    title,
    body,
    revision,
    conflict,
    editorSession,
    loading,
    saving,
    setTitle,
    setBody,
    scheduleSave,
    flushSave,
    keepLocalAndRebase,
    reloadRemote,
    applyAttachmentSnippet,
  };
}
