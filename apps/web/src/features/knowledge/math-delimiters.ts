/**
 * remark-math understands `$...$` / `$$...$$`, while models often emit
 * `\(...\)` / `\[...\]`. Convert the latter outside fenced and inline code.
 */
export function normalizeMathDelimiters(source: string): string {
  const lines = source.split(/\r?\n/);
  const out: string[] = [];
  let fence: string | null = null;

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
    out.push(convertInlineLine(line));
  }

  return out.join("\n");
}

function convertInlineLine(line: string): string {
  let out = "";
  let index = 0;
  while (index < line.length) {
    const char = line[index]!;
    if (char === "`") {
      let run = 1;
      while (line[index + run] === "`") run += 1;
      const marker = "`".repeat(run);
      const close = line.indexOf(marker, index + run);
      if (close >= 0) {
        out += line.slice(index, close + marker.length);
        index = close + marker.length;
        continue;
      }
      out += char;
      index += 1;
      continue;
    }
    if (
      char === "\\" &&
      index + 1 < line.length &&
      "()[]".includes(line[index + 1]!) &&
      line[index - 1] !== "\\"
    ) {
      const next = line[index + 1];
      out += next === "(" || next === ")" ? "$" : "$$";
      index += 2;
      continue;
    }
    out += char;
    index += 1;
  }
  return out;
}
