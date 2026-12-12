/**
 * CommonMark collapses single Enter into a space. Card notes are line-oriented
 * like the editor, so turn soft newlines into hard breaks (`  \\n`) while
 * leaving blank lines (paragraphs) and fenced code alone.
 */
export function softNewlinesToHardBreaks(source: string): string {
  const normalized = source.replace(/\r\n/g, "\n");
  const out: string[] = [];
  let cursor = 0;

  while (cursor < normalized.length) {
    if (normalized.startsWith("```", cursor)) {
      const close = normalized.indexOf("```", cursor + 3);
      if (close === -1) {
        out.push(normalized.slice(cursor));
        break;
      }
      out.push(normalized.slice(cursor, close + 3));
      cursor = close + 3;
      continue;
    }

    const nextFence = normalized.indexOf("```", cursor);
    const segment =
      nextFence === -1
        ? normalized.slice(cursor)
        : normalized.slice(cursor, nextFence);
    // Single \n → hard break; \n\n (paragraph) stays. Leading \n after a
    // fence close also counts as a soft break.
    out.push(segment.replace(/(?<!\n)\n(?!\n)/g, "  \n"));
    cursor = nextFence === -1 ? normalized.length : nextFence;
  }

  return out.join("");
}
