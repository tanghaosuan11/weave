/**
 * Injection point for the Markdown editor implementation.
 * Swap adapters here without touching ObjectEditorPanel or domain code.
 */
export type { MarkdownEditorProps } from "./port";
export { MilkdownMarkdownEditor as MarkdownEditor } from "./milkdown/MilkdownMarkdownEditor";
