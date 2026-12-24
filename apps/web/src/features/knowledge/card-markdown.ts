/**
 * Preview-only Markdown helpers for knowledge cards.
 * These helpers never mutate persisted source or editor content.
 */

function normalizeHeadingText(source: string): string {
  return source
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/`+([^`]*)`+/g, "$1")
    .replace(/\\([\\`*_{}\[\]()#+\-.!>])/g, "$1")
    .replace(/[*_~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function fenceMarker(line: string): string | null {
  const match = /^ {0,3}(`{3,}|~{3,})/.exec(line);
  return match ? match[1]! : null;
}

function isBlockStarter(line: string): boolean {
  return /^ {0,3}(?:>|[-*+][ \t]|\d+[.)][ \t]|\||#{1,6}(?:[ \t]|$)|`{3,}|~{3,})/.test(
    line,
  );
}

function atxH1Text(line: string): string | null {
  const match = /^ {0,3}#(?:[ \t]+(.*?)|[ \t]*)$/.exec(line);
  if (!match) return null;
  return (match[1] ?? "").replace(/[ \t]+#+[ \t]*$/, "").trim();
}

/**
 * Hide the body's first top-level H1 when its normalized text equals the
 * card's formal title. Only the returned preview source is changed; the
 * original Markdown and editing mode remain untouched.
 */
export function stripDuplicateLeadingH1(
  markdown: string,
  title: string,
): string {
  const target = normalizeHeadingText(title);
  if (!target || !markdown.trim()) return markdown;

  const normalized = markdown.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  let openFence: string | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const fence = fenceMarker(line);
    if (fence) {
      if (!openFence) {
        openFence = fence[0]!;
      } else if (fence[0] === openFence) {
        openFence = null;
      }
      continue;
    }
    if (openFence) continue;

    const h1 = atxH1Text(line);
    if (h1 !== null) {
      if (normalizeHeadingText(h1) === target) {
        return [...lines.slice(0, index), ...lines.slice(index + 1)].join("\n");
      }
      return markdown;
    }

    const next = lines[index + 1];
    if (
      next !== undefined &&
      line.trim() &&
      !isBlockStarter(line) &&
      /^ {0,3}=+[ \t]*$/.test(next)
    ) {
      if (normalizeHeadingText(line) === target) {
        return [
          ...lines.slice(0, index),
          ...lines.slice(index + 2),
        ].join("\n");
      }
      return markdown;
    }
  }

  return markdown;
}
