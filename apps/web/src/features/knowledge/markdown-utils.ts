import { normalizeMathDelimiters } from "./math-delimiters";

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to a temporary textarea below.
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = "text/markdown;charset=utf-8",
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Extract display and inline LaTeX sources from Markdown for copying. */
export function extractLatexFromMarkdown(source: string): string[] {
  const normalized = normalizeMathDelimiters(source);
  const out: string[] = [];
  let fence: string | null = null;
  let displayLines: string[] | null = null;
  for (const line of normalized.split("\n")) {
    const trimmed = line.trimStart();
    if (fence !== null) {
      if (trimmed.startsWith(fence)) fence = null;
      continue;
    }
    if (displayLines !== null) {
      if (trimmed.includes("$$")) {
        const before = trimmed.slice(0, trimmed.indexOf("$$"));
        if (before.trim()) displayLines.push(before);
        const latex = displayLines.join("\n").trim();
        if (latex) out.push(latex);
        displayLines = null;
      } else {
        displayLines.push(line);
      }
      continue;
    }
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      fence = trimmed.slice(0, 3);
      continue;
    }
    if (trimmed.startsWith("$$")) {
      const rest = trimmed.slice(2);
      const close = rest.indexOf("$$");
      if (close >= 0) {
        const latex = rest.slice(0, close).trim();
        if (latex) out.push(latex);
      } else {
        displayLines = rest.trim() ? [rest] : [];
      }
      continue;
    }
    let index = 0;
    while (index < line.length) {
      if (line[index] === "`") {
        let run = 1;
        while (line[index + run] === "`") run += 1;
        const marker = "`".repeat(run);
        const close = line.indexOf(marker, index + run);
        index = close >= 0 ? close + marker.length : index + run;
        continue;
      }
      if (line[index] === "\\") {
        index += 2;
        continue;
      }
      if (line[index] === "$") {
        const display = line[index + 1] === "$";
        const openLength = display ? 2 : 1;
        const closeToken = display ? "$$" : "$";
        const close = line.indexOf(closeToken, index + openLength);
        if (close < 0) {
          index += openLength;
          continue;
        }
        const latex = line.slice(index + openLength, close).trim();
        if (latex) out.push(latex);
        index = close + openLength;
        continue;
      }
      index += 1;
    }
  }
  if (displayLines !== null) {
    const latex = displayLines.join("\n").trim();
    if (latex) out.push(latex);
  }
  return out;
}

/**
 * Lightweight plain-text projection of Markdown for "copy answer".
 * Keeps headings/lists readable and drops syntax noise.
 */
export function markdownToPlainText(source: string): string {
  return source
    .replace(/\r\n/g, "\n")
    .replace(/```[^\n]*\n([\s\S]*?)```/g, "$1")
    .replace(/~~~[^\n]*\n([\s\S]*?)~~~/g, "$1")
    .replace(/\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*/gi, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/^[ \t]*>[ \t]?/gm, "")
    .replace(/^[ \t]*[-*+][ \t]+(?:\[[ xX]\][ \t]+)?/gm, "")
    .replace(/^[ \t]*\d+[.)][ \t]+/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/~~(.*?)~~/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
