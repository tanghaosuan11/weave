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
  className?: string;
  /**
   * `card` — in-canvas Live Preview surface.
   * `document` — roomy writing surface.
   * `panel` — denser side-panel embedding.
   */
  variant?: "card" | "document" | "panel";
}
