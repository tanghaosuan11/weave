export interface AssistantMessageSection {
  title: string;
  content: string;
}

export interface AssistantMessageParts {
  /** Always-visible conclusion/first paragraph. */
  summary: string;
  /** Collapsible detail sections. */
  sections: AssistantMessageSection[];
}

const HEADING_PATTERN = /^(#{1,4})\s+(.+?)\s*$/;
const BOLD_HEADING_PATTERN = /^\*\*([^*\n]{2,80})\*\*\s*[:：]?\s*$/;
const PLAIN_NUMBERED_HEADING_PATTERN =
  /^(?:\d+[.)、]|[一二三四五六七八九十]+[、.])\s*\S.{1,46}$/;

function plainNumberedHeading(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 48) return null;
  if (/[。；;，,]$/.test(trimmed)) return null;
  return PLAIN_NUMBERED_HEADING_PATTERN.test(trimmed) ? trimmed : null;
}

function isConclusionTitle(title: string): boolean {
  return /结论|总结|摘要|conclusion|summary/i.test(title);
}

/**
 * Split an assistant answer into a conclusion-first summary plus foldable
 * sections. Works with Markdown headings and standalone bold headings.
 */
export function splitAssistantMessageContent(
  content: string,
): AssistantMessageParts {
  const trimmed = content.trim();
  if (!trimmed) return { summary: "", sections: [] };
  const lines = trimmed.split(/\r?\n/);
  const preambleLines: string[] = [];
  const rawSections: Array<{ title: string; lines: string[] }> = [];
  let current: { title: string; lines: string[] } | null = null;

  for (const line of lines) {
    const headingMatch = line.match(HEADING_PATTERN);
    const boldMatch = line.match(BOLD_HEADING_PATTERN);
    const title =
      headingMatch?.[2]?.trim() ??
      boldMatch?.[1]?.trim() ??
      plainNumberedHeading(line) ??
      undefined;
    if (title) {
      current = { title, lines: [] };
      rawSections.push(current);
      continue;
    }
    if (current) current.lines.push(line);
    else preambleLines.push(line);
  }

  const sections = rawSections
    .map((section) => ({
      title: section.title,
      content: section.lines.join("\n").trim(),
    }))
    .filter((section) => section.content.length > 0);
  const preamble = preambleLines.join("\n").trim();

  if (sections.length === 0) {
    const paragraphs = trimmed.split(/\n\s*\n/).filter(Boolean);
    if (paragraphs.length <= 1) {
      return { summary: trimmed, sections: [] };
    }
    return {
      summary: paragraphs[0]!,
      sections: [
        {
          title: "",
          content: paragraphs.slice(1).join("\n\n"),
        },
      ],
    };
  }

  if (preamble) {
    return { summary: preamble, sections };
  }
  if (isConclusionTitle(sections[0]!.title)) {
    return {
      summary: sections[0]!.content,
      sections: sections.slice(1),
    };
  }
  // No explicit conclusion heading: use the first section as the digest and
  // keep the rest folded.
  const [first, ...rest] = sections;
  return {
    summary: first!.content,
    sections: rest,
  };
}
