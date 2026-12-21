/**
 * CommonMark collapses single Enter into a space. Card notes are line-oriented
 * like the editor, so turn soft newlines into hard breaks (`  \\n`) while
 * leaving blank lines, fenced code, and display-math blocks alone.
 */
export function softNewlinesToHardBreaks(source: string): string {
  const normalized = source.replace(/\r\n/g, "\n");
  const mathBlocks: string[] = [];
  const masked = normalized.replace(
    /(^|\n)([ \t]*(?:\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\])[ \t]*)(?=\n|$)/g,
    (match, lead: string, block: string) => {
      const index = mathBlocks.push(block) - 1;
      return `${lead}\u0000MATH${index}\u0000`;
    },
  );
  const out: string[] = [];
  let cursor = 0;

  while (cursor < masked.length) {
    if (masked.startsWith("```", cursor)) {
      const close = masked.indexOf("```", cursor + 3);
      if (close === -1) {
        out.push(masked.slice(cursor));
        break;
      }
      out.push(masked.slice(cursor, close + 3));
      cursor = close + 3;
      continue;
    }

    const nextFence = masked.indexOf("```", cursor);
    const segment =
      nextFence === -1
        ? masked.slice(cursor)
        : masked.slice(cursor, nextFence);
    // Single \n → hard break; \n\n (paragraph) stays. Leading \n after a
    // fence close also counts as a soft break.
    out.push(segment.replace(/(?<!\n)\n(?!\n)/g, "  \n"));
    cursor = nextFence === -1 ? masked.length : nextFence;
  }

  return out
    .join("")
    .replace(
      /\u0000MATH(\d+)\u0000 {2}(?=\n)/g,
      (_, index: string) => mathBlocks[Number(index)] ?? "",
    )
    .replace(
      /\u0000MATH(\d+)\u0000/g,
      (_, index: string) => mathBlocks[Number(index)] ?? "",
    );
}
