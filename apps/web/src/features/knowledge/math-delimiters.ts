export interface InlineMathRange {
  from: number;
  to: number;
  latex: string;
  display: boolean;
}

function isEscaped(text: string, index: number): boolean {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i -= 1) count += 1;
  return count % 2 === 1;
}

/**
 * Models and pasted prose often use `$5,000` / `$10,000` in the same line.
 * remark-math treats any `$...$` pair as math, so keep obvious currency
 * amounts out of math parsing.
 */
export function isLikelyCurrencyMath(
  inner: string,
  nextChar: string,
): boolean {
  const trimmed = inner.trim();
  if (!trimmed) return true;
  if (/^\d/.test(trimmed) && /\d/.test(nextChar)) return true;
  if (
    /^\d{1,3}(?:,\d{3})+(?:\.\d+)?(?:\s*(?:k|m|b|million|billion|trillion|bn|tn|%|美元|元))?$/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  if (
    /^\d+(?:\.\d+)?\s*(?:k|m|b|million|billion|trillion|bn|tn|%|美元|元)$/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  if (/^\d[\d,.]*\s*(?:and|to|or|–|—|-)\s*$/i.test(trimmed)) return true;
  if (/^\d[\d,.]*\s+(?:and|to|or)\s+/i.test(trimmed)) return true;
  if (
    /^\d/.test(trimmed) &&
    !/[\\^_=+*/<>|{}]/.test(trimmed) &&
    (/[,.;]/.test(trimmed) || /\s/.test(trimmed))
  ) {
    return true;
  }
  return false;
}

/**
 * Find inline/display math ranges on one line while skipping inline code.
 * Used by both Markdown normalization and the CodeMirror live preview.
 */
export function findInlineMathRanges(line: string): InlineMathRange[] {
  const ranges: InlineMathRange[] = [];
  let index = 0;
  while (index < line.length) {
    const char = line[index]!;
    if (char === "`") {
      let run = 1;
      while (line[index + run] === "`") run += 1;
      const marker = "`".repeat(run);
      const close = line.indexOf(marker, index + run);
      index = close >= 0 ? close + marker.length : index + run;
      continue;
    }
    if (char === "\\") {
      const next = line[index + 1];
      if (next === "$") {
        index += 2;
        continue;
      }
      if ((next === "(" || next === "[") && !isEscaped(line, index)) {
        const closeToken = next === "(" ? "\\)" : "\\]";
        const close = line.indexOf(closeToken, index + 2);
        if (close >= 0) {
          ranges.push({
            from: index,
            to: close + 2,
            latex: line.slice(index + 2, close),
            display: next === "[",
          });
          index = close + 2;
          continue;
        }
      }
      if ((next === ")" || next === "]") && !isEscaped(line, index)) {
        index += 2;
        continue;
      }
    }
    if (char === "$") {
      if (line[index + 1] === "$") {
        const close = line.indexOf("$$", index + 2);
        if (close >= 0) {
          ranges.push({
            from: index,
            to: close + 2,
            latex: line.slice(index + 2, close),
            display: true,
          });
          index = close + 2;
          continue;
        }
        index += 2;
        continue;
      }
      let cursor = index + 1;
      let close = -1;
      while (cursor < line.length) {
        if (line[cursor] === "\\") {
          cursor += 2;
          continue;
        }
        if (line[cursor] === "`") break;
        if (line[cursor] === "$") {
          close = cursor;
          break;
        }
        cursor += 1;
      }
      if (close >= 0) {
        const inner = line.slice(index + 1, close);
        if (
          inner.length > 0 &&
          !isLikelyCurrencyMath(inner, line[close + 1] ?? "")
        ) {
          ranges.push({
            from: index,
            to: close + 1,
            latex: inner,
            display: false,
          });
          index = close + 1;
          continue;
        }
      }
    }
    index += 1;
  }
  return ranges;
}

function escapeLiteralDollars(text: string): string {
  let out = "";
  let index = 0;
  while (index < text.length) {
    if (text[index] === "\\" && text[index + 1] === "$") {
      out += "\\$";
      index += 2;
      continue;
    }
    if (text[index] === "$") {
      out += "\\$";
      index += 1;
      continue;
    }
    out += text[index];
    index += 1;
  }
  return out;
}

/**
 * remark-math understands `$...$` / `$$...$$`, while models often emit
 * `\(...\)` / `\[...\]`. Convert the latter outside fenced and inline code,
 * keep multi-line display blocks intact, and escape currency dollars.
 */
export function normalizeMathDelimiters(source: string): string {
  const lines = source.split(/\r?\n/);
  const out: string[] = [];
  let fence: string | null = null;
  let displayClose: "$$" | "\\]" | null = null;

  for (const line of lines) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      const marker = trimmed.slice(0, 3);
      if (fence === null) fence = marker;
      else if (fence === marker) fence = null;
      out.push(line);
      continue;
    }
    if (fence !== null) {
      out.push(line);
      continue;
    }
    if (displayClose) {
      if (displayClose === "\\]" && line.includes("\\]")) {
        out.push(line.replace("\\]", () => "$$"));
        displayClose = null;
      } else if (displayClose === "$$" && line.includes("$$")) {
        out.push(line);
        displayClose = null;
      } else {
        out.push(line);
      }
      continue;
    }
    const indent = line.slice(0, line.length - trimmed.length);
    if (trimmed.startsWith("\\[") && !line.includes("\\]")) {
      out.push(`${indent}$$${line.slice(line.indexOf("\\[") + 2)}`);
      displayClose = "\\]";
      continue;
    }
    if (trimmed.startsWith("$$")) {
      const rest = trimmed.slice(2);
      if (!rest.includes("$$")) {
        out.push(line);
        displayClose = "$$";
        continue;
      }
    }
    out.push(convertLine(line));
  }

  return out.join("\n");
}

function convertLine(line: string): string {
  const ranges = findInlineMathRanges(line);
  if (ranges.length === 0) return escapeLiteralDollars(line);
  let out = "";
  let cursor = 0;
  for (const range of ranges) {
    out += escapeLiteralDollars(line.slice(cursor, range.from));
    out += range.display
      ? `$$${range.latex}$$`
      : `$${range.latex}$`;
    cursor = range.to;
  }
  out += escapeLiteralDollars(line.slice(cursor));
  return out;
}
