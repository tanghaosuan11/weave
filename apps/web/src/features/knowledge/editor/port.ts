/**
 * Feature-level editor contract.
 * Adapters (CodeMirror Live Preview, …) live under editor/* and must not leak into domain.
 * Persistence remains Markdown string only.
 */
export interface MarkdownEditorProps {
  /**
   * Remount when the edited object identity changes.
   * Do not include save revisions / sessions that update on autosave.
   */
  editorKey: string;
  /**
   * Initial / external Markdown. Adapter syncs via transaction when this
   * changes — it must not remount the editor for ordinary autosave.
   */
  initialMarkdown: string;
  onMarkdownChange: (markdown: string) => void;
  onBlur?: () => void;
  onFocus?: () => void;
  readonly?: boolean;
  /**
   * When true (card edit focus), block React Flow drag/pan/zoom on the host.
   * Idle canvas cards must leave this false so press-to-drag still works.
   */
  capturePointer?: boolean;
  /**
   * One-shot caret placement after entering edit (client coordinates).
   * Adapter focuses and clears responsibility to the parent after applying.
   */
  focusClientPoint?: { clientX: number; clientY: number } | null;
  onFocusClientPointApplied?: () => void;
  /** Focus the editor when mounted/focused without an explicit pointer point. */
  autoFocus?: boolean;
  className?: string;
  /** Override the empty-document placeholder (defaults to editor.placeholder). */
  placeholder?: string;
  /**
   * `card` — in-canvas Live Preview surface.
   * `document` — roomy writing surface.
   * `panel` — denser side-panel embedding.
   */
  variant?: "card" | "document" | "panel";
}
