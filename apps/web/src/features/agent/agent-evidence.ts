export type AgentEvidenceSourceKind =
  | "weave_object"
  | "weave_relation"
  | "weave_decision"
  | "weave_context_snapshot"
  | "github"
  | "web"
  | "local_workspace"
  | "other";

export interface AgentEvidenceSourceDescription {
  kind: AgentEvidenceSourceKind;
  label: string;
  version?: string;
}

const MAX_LABEL_CHARS = 160;

function shorten(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function shortId(value: string): string {
  return value.length > 8 ? value.slice(0, 8) : value;
}

function isSafeRelativeWorkspacePath(path: string): boolean {
  if (
    path.length === 0 ||
    path.startsWith("/") ||
    path.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(path)
  ) {
    return false;
  }
  return !path
    .split("/")
    .some((segment) => segment === "" || segment === "." || segment === "..");
}

/**
 * Human-readable source label derived only from the server-issued evidence ref
 * and observation record. Never resolves local roots, credentials, or URL
 * query strings into the UI.
 */
export function describeAgentEvidenceRef(
  ref: string,
): AgentEvidenceSourceDescription {
  const value = ref.trim();
  const object = /^object:([^@]+)@(.+)$/.exec(value);
  if (object) {
    return {
      kind: "weave_object",
      label: `Weave object ${shortId(object[1]!)}`,
      version: object[2],
    };
  }
  const relation = /^relation:([^@]+)@(.+)$/.exec(value);
  if (relation) {
    return {
      kind: "weave_relation",
      label: `Weave relation ${shortId(relation[1]!)}`,
      version: relation[2],
    };
  }
  const decision = /^decision:([^@]+)@(.+)$/.exec(value);
  if (decision) {
    return {
      kind: "weave_decision",
      label: `Weave decision ${shortId(decision[1]!)}`,
      version: decision[2],
    };
  }
  const snapshot = /^context-snapshot:([A-Za-z0-9_-]+)$/.exec(value);
  if (snapshot) {
    return {
      kind: "weave_context_snapshot",
      label: `Weave context snapshot ${shortId(snapshot[1]!)}`,
      version: snapshot[1],
    };
  }
  const github =
    /^github:([^@\s]+)@([^:\s]+):(.+?)#sha256:([a-fA-F0-9]+)$/.exec(value);
  if (
    github &&
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(github[1]!)
  ) {
    const path = github[3]!.trim();
    return {
      kind: "github",
      label: shorten(
        `${github[1]}@${shortId(github[2]!)} · ${isSafeRelativeWorkspacePath(path) ? path : "file"}`,
        MAX_LABEL_CHARS,
      ),
      version: github[2],
    };
  }
  const web = /^web:(https:\/\/[^#]+)#sha256:([a-fA-F0-9]+)$/.exec(value);
  if (web) {
    try {
      const url = new URL(web[1]!);
      if (
        url.protocol === "https:" &&
        !url.username &&
        !url.password
      ) {
        return {
          kind: "web",
          label: shorten(`${url.host}${url.pathname}`, MAX_LABEL_CHARS),
          version: web[2],
        };
      }
    } catch {
      // Fall through to the generic label below.
    }
  }
  const local =
    /^local:([A-Za-z0-9_.-]+):(.+?)#sha256:([a-fA-F0-9]+)(?:#lines:[0-9-]+)?$/.exec(
      value,
    );
  if (local) {
    const workspace = local[1]!;
    const path = local[2]!;
    return {
      kind: "local_workspace",
      label:
        isSafeRelativeWorkspacePath(path)
          ? shorten(
              `Local workspace ${workspace} · ${path}`,
              MAX_LABEL_CHARS,
            )
          : `Local workspace ${workspace}`,
      version: local[3],
    };
  }
  if (value.startsWith("proposal:")) {
    return {
      kind: "other",
      label: `Proposal ${shortId(value.slice("proposal:".length))}`,
    };
  }
  if (value.startsWith("research-result:")) {
    return { kind: "other", label: "Research result artifact" };
  }
  return { kind: "other", label: "Referenced source" };
}
