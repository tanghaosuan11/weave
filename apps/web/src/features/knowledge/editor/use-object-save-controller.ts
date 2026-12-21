import { useCallback, useEffect, useRef, useState } from "react";
import type {
  KnowledgeObject,
  KnowledgeObjectDetails,
} from "@thinking/core";
import { api } from "../../../infrastructure/http/api";
import { dispatch } from "../../../app/commands";
import { registerEditorFlusher } from "../../../app/editor-flush";
import { describeCommandError } from "../../../app/command-result";
import { useCanvasUI } from "../../../state/canvas-ui";
import { tNow } from "../../../i18n";

const DEBOUNCE_MS = 700;

export interface ObjectSaveSeed {
  title: string;
  body: string;
  revision: string;
  details?: KnowledgeObjectDetails;
}

export interface ObjectSaveControllerOptions {
  /**
   * When false (canvas cards), skip getObject on dataVersion — seed/snapshot
   * is the source of truth. Panel keeps remote sync enabled.
   */
  remoteSync?: boolean;
}

export interface ObjectSaveController {
  object: KnowledgeObject | null;
  title: string;
  body: string;
  details: KnowledgeObjectDetails | null;
  revision: string | null;
  conflict: { remote: KnowledgeObject } | null;
  /**
   * Bumps only when the editor must remount (object identity change or
   * explicit remote reload). Never bumps on autosave / dataVersion refresh.
   */
  editorSession: number;
  loading: boolean;
  saving: boolean;
  setTitle: (value: string) => void;
  setBody: (value: string) => void;
  setDetails: (value: KnowledgeObjectDetails) => void;
  scheduleSave: (
    nextTitle: string,
    nextBody: string,
    nextDetails?: KnowledgeObjectDetails | null,
  ) => void;
  /** Flush pending edits and return the latest known object revision. */
  flushSave: () => Promise<string | null>;
  /** Re-read the object and update the local revision after external changes. */
  refreshObject: () => Promise<string | null>;
  keepLocalAndRebase: () => void;
  reloadRemote: () => void;
  applyAttachmentSnippet: (snippet: string) => void;
  /** Finish the current undo grouping unit on explicit editor close/blur. */
  endEditSession: () => void;
}

/**
 * Debounced serial save + revision conflict for canvas cards and side panel.
 * Local title/body/details win while dirty; autosave must not remount the editor.
 */
export function useObjectSaveController(
  objectId: string | null,
  seed?: ObjectSaveSeed | null,
  options?: ObjectSaveControllerOptions,
): ObjectSaveController {
  const remoteSync = options?.remoteSync !== false;
  // Canvas cards use the board snapshot as their source of truth. Subscribing
  // them to the global command version would re-render every card on every
  // unrelated command even though the hook deliberately skips remote reads.
  const dataVersion = useCanvasUI((s) => (remoteSync ? s.dataVersion : 0));
  const setLastError = useCanvasUI((s) => s.setLastError);

  const seedRef = useRef(seed);
  seedRef.current = seed;

  const [object, setObject] = useState<KnowledgeObject | null>(null);
  const [title, setTitleState] = useState(seed?.title ?? "");
  const [body, setBodyState] = useState(seed?.body ?? "");
  const [details, setDetailsState] = useState<KnowledgeObjectDetails | null>(
    seed?.details ?? null,
  );
  const [revision, setRevision] = useState<string | null>(seed?.revision ?? null);
  const [conflict, setConflict] = useState<{
    remote: KnowledgeObject;
  } | null>(null);
  const [editorSession, setEditorSession] = useState(0);
  const [loading, setLoading] = useState(Boolean(objectId) && !seed);
  const [saving, setSaving] = useState(false);

  const timer = useRef<number | null>(null);
  const dirty = useRef(false);
  const savePromiseRef = useRef<Promise<void> | null>(null);
  const editSessionIdRef = useRef<string>(crypto.randomUUID());
  const boundObjectId = useRef<string | null>(null);
  const conflictRef = useRef(conflict);
  const titleRef = useRef(title);
  const bodyRef = useRef(body);
  const detailsRef = useRef(details);
  const revisionRef = useRef(revision);
  conflictRef.current = conflict;
  titleRef.current = title;
  bodyRef.current = body;
  detailsRef.current = details;
  revisionRef.current = revision;

  useEffect(() => {
    if (!objectId) {
      boundObjectId.current = null;
      setObject(null);
      setConflict(null);
      setRevision(null);
      setTitleState("");
      setBodyState("");
      setDetailsState(null);
      dirty.current = false;
      setLoading(false);
      return;
    }
    if (boundObjectId.current === objectId) return;
    boundObjectId.current = objectId;
    dirty.current = false;
    editSessionIdRef.current = crypto.randomUUID();
    const initial = seedRef.current;
    if (initial) {
      setTitleState(initial.title);
      setBodyState(initial.body);
      setDetailsState(initial.details ?? null);
      setRevision(initial.revision);
      titleRef.current = initial.title;
      bodyRef.current = initial.body;
      detailsRef.current = initial.details ?? null;
      revisionRef.current = initial.revision;
      setLoading(false);
    } else {
      setLoading(true);
    }
    setEditorSession((n) => n + 1);
  }, [objectId]);

  useEffect(() => {
    if (!objectId || !seed || dirty.current || conflictRef.current) return;
    if (seed.title !== titleRef.current || seed.body !== bodyRef.current) {
      setTitleState(seed.title);
      setBodyState(seed.body);
      titleRef.current = seed.title;
      bodyRef.current = seed.body;
    }
    if (
      seed.details &&
      JSON.stringify(seed.details) !== JSON.stringify(detailsRef.current)
    ) {
      setDetailsState(seed.details);
      detailsRef.current = seed.details;
    }
    if (seed.revision !== revisionRef.current) {
      setRevision(seed.revision);
      revisionRef.current = seed.revision;
    }
  }, [objectId, seed?.title, seed?.body, seed?.revision, seed?.details]);

  useEffect(() => {
    if (!remoteSync) return;
    let cancelled = false;
    if (!objectId) return;

    void api
      .getObject(objectId)
      .then((data) => {
        if (cancelled) return;
        setObject(data);
        setLoading(false);
        if (dirty.current || conflictRef.current) return;
        if (
          data.title !== titleRef.current ||
          data.body.text !== bodyRef.current
        ) {
          setTitleState(data.title);
          setBodyState(data.body.text);
          titleRef.current = data.title;
          bodyRef.current = data.body.text;
        }
        setDetailsState(data.details);
        detailsRef.current = data.details;
        setRevision(data.revision);
        revisionRef.current = data.revision;
        setConflict(null);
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
  }, [objectId, dataVersion, setLastError, remoteSync]);

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  const runSaveLoop = useCallback(async () => {
    if (!objectId) return;
    if (savePromiseRef.current) {
      await savePromiseRef.current;
      return;
    }
    const loop = (async () => {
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
          const nextDetails = detailsRef.current;
          const rev = revisionRef.current;
          const result = await dispatch(
            {
              type: "update_object",
              objectId,
              expectedRevision: rev,
              patch: {
                title: nextTitle,
                body: { format: "markdown", text: nextBody },
                ...(nextDetails ? { details: nextDetails } : {}),
              },
            },
            { historyGroupId: editSessionIdRef.current },
          );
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
          setDetailsState(fresh.details);
          detailsRef.current = fresh.details;
          setObject(fresh);
          setConflict(null);
          conflictRef.current = null;
        }
      } finally {
        setSaving(false);
      }
    })();
    savePromiseRef.current = loop;
    try {
      await loop;
    } finally {
      if (savePromiseRef.current === loop) savePromiseRef.current = null;
    }
  }, [objectId, setLastError]);

  const scheduleSave = useCallback(
    (
      nextTitle: string,
      nextBody: string,
      nextDetails?: KnowledgeObjectDetails | null,
    ) => {
      if (conflictRef.current) return;
      dirty.current = true;
      titleRef.current = nextTitle;
      bodyRef.current = nextBody;
      if (nextDetails !== undefined) {
        detailsRef.current = nextDetails;
      }
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        void runSaveLoop();
      }, DEBOUNCE_MS);
    },
    [runSaveLoop],
  );

  const flushSave = useCallback(async (): Promise<string | null> => {
    if (timer.current) window.clearTimeout(timer.current);
    if (conflictRef.current) return null;
    if (!dirty.current && !savePromiseRef.current) {
      return revisionRef.current;
    }
    await runSaveLoop();
    if (dirty.current && !conflictRef.current) {
      await runSaveLoop();
    }
    if (conflictRef.current) return null;
    return revisionRef.current;
  }, [runSaveLoop]);

  const endEditSession = useCallback(() => {
    editSessionIdRef.current = crypto.randomUUID();
  }, []);

  useEffect(() => {
    if (!objectId) return;
    return registerEditorFlusher(async () => {
      await flushSave();
      return !dirty.current && !conflictRef.current;
    });
  }, [objectId, flushSave]);

  const setTitle = useCallback(
    (value: string) => {
      setTitleState(value);
      scheduleSave(value, bodyRef.current, detailsRef.current);
    },
    [scheduleSave],
  );

  const setBody = useCallback(
    (value: string) => {
      setBodyState(value);
      scheduleSave(titleRef.current, value, detailsRef.current);
    },
    [scheduleSave],
  );

  const setDetails = useCallback(
    (value: KnowledgeObjectDetails) => {
      setDetailsState(value);
      scheduleSave(titleRef.current, bodyRef.current, value);
    },
    [scheduleSave],
  );

  const refreshObject = useCallback(async (): Promise<string | null> => {
    if (!objectId) return null;
    const data = await api.getObject(objectId);
    setObject(data);
    setLoading(false);
    if (!dirty.current) {
      setTitleState(data.title);
      setBodyState(data.body.text);
      titleRef.current = data.title;
      bodyRef.current = data.body.text;
      setDetailsState(data.details);
      detailsRef.current = data.details;
    }
    setRevision(data.revision);
    revisionRef.current = data.revision;
    setConflict(null);
    conflictRef.current = null;
    return data.revision;
  }, [objectId]);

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
    setDetailsState(remote.details);
    titleRef.current = remote.title;
    bodyRef.current = remote.body.text;
    detailsRef.current = remote.details;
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
      scheduleSave(titleRef.current, next, detailsRef.current);
    },
    [scheduleSave],
  );

  return {
    object,
    title,
    body,
    details,
    revision,
    conflict,
    editorSession,
    loading,
    saving,
    setTitle,
    setBody,
    setDetails,
    scheduleSave,
    flushSave,
    refreshObject,
    keepLocalAndRebase,
    reloadRemote,
    applyAttachmentSnippet,
    endEditSession,
  };
}
