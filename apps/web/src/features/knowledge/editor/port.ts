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
   * `document` — full Crepe chrome (top bar, roomy typography).
   * `panel` — denser side-panel embedding.
   */
  variant?: "document" | "panel";
}
