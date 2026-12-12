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
    out.push(segment.replace(/([^\n])\n(?!\n)/g, "$1  \n"));
    cursor = nextFence === -1 ? normalized.length : nextFence;
  }

  return out.join("");
}
