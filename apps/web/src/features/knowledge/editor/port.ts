/**
 * Feature-level editor contract.
 * Adapters (Milkdown, textarea, …) live under editor/* and must not leak into domain.
 * Persistence remains Markdown string only.
 */
export interface MarkdownEditorProps {
  /** Remount when the edited object changes. */
  editorKey: string;
  initialMarkdown: string;
  onMarkdownChange: (markdown: string) => void;
  onBlur?: () => void;
  readonly?: boolean;
  className?: string;
  /**
   * `card` — in-canvas node editor (toolbar + slash, no top bar).
   * `document` — large dialog surface with top bar.
   * `panel` — denser side-panel embedding.
   */
  variant?: "card" | "document" | "panel";
}
