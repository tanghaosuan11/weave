type EditorFlusher = () => Promise<boolean>;

const flushers = new Set<EditorFlusher>();

export function registerEditorFlusher(flusher: EditorFlusher): () => void {
  flushers.add(flusher);
  return () => {
    flushers.delete(flusher);
  };
}

/** Flush dirty editors before a global history action. */
export async function flushPendingEditors(): Promise<boolean> {
  let ok = true;
  for (const flusher of [...flushers]) {
    try {
      if (!(await flusher())) ok = false;
    } catch {
      ok = false;
    }
  }
  return ok;
}
