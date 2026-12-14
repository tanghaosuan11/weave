export type MarkdownMessageBlock =
  | { type: "text"; text: string }
  | { type: "table"; header: string[]; rows: string[][] };

function isSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("-")) return false;
  return /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?$/.test(trimmed);
}

function splitRow(line: string): string[] {
  const placeholder = "\u0000";
  const normalized = line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .replace(/\\\|/g, placeholder);
  return normalized
    .split("|")
    .map((cell) => cell.replaceAll(placeholder, "|").trim());
}

/**
 * Split assistant content into ordinary text and GFM-style tables.
 *
 * A table starts with a pipe row followed by a separator row such as
 * `| --- | --- |`. This intentionally handles only the table syntax models
 * actually emit; it is not a full Markdown parser.
 */
export function parseMarkdownMessage(
  content: string,
): MarkdownMessageBlock[] {
  const lines = content.split(/\r?\n/);
  const blocks: MarkdownMessageBlock[] = [];
  let textLines: string[] = [];

  const flushText = () => {
    if (textLines.length === 0) return;
    const text = textLines.join("\n");
    if (text.trim()) blocks.push({ type: "text", text });
    textLines = [];
  };

  let index = 0;
  while (index < lines.length) {
    const headerLine = lines[index] ?? "";
    const separatorLine = lines[index + 1] ?? "";
    if (headerLine.trim().startsWith("|") && isSeparator(separatorLine)) {
      flushText();
      const header = splitRow(headerLine);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && lines[index]!.trim().startsWith("|")) {
        rows.push(splitRow(lines[index]!));
        index += 1;
      }
      blocks.push({ type: "table", header, rows });
      continue;
    }
    textLines.push(headerLine);
    index += 1;
  }

  flushText();
  return blocks;
}
