import type { MessageKey } from "../../i18n";
import type { StartAgentRunInput } from "./agent-types";

export interface AgentResearchFormValues {
  goal: string;
  selectedObjectIds: string[];
  repository: string;
  ref: string;
  path: string;
  webDomains: string;
  localWorkspaceRoot: string;
  localWorkspacePaths: string;
  localWorkspaceApproved: boolean;
  constraints: string;
  discussionId: string;
  priorRunId?: string;
}

export type AgentResearchFormParseResult =
  | { ok: true; request: StartAgentRunInput }
  | { ok: false; errorKey: MessageKey };

const REPOSITORY_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const DOMAIN_PATTERN = /^[A-Za-z0-9.-]+$/;

export function parseAgentResearchForm(input: {
  boardId: string | null;
  values: AgentResearchFormValues;
}): AgentResearchFormParseResult {
  if (!input.boardId) {
    return { ok: false, errorKey: "agent.error.boardRequired" };
  }
  const taskGoal = input.values.goal.trim();
  if (!taskGoal) {
    return { ok: false, errorKey: "agent.error.goalRequired" };
  }
  const repository = input.values.repository.trim();
  const repositoryScopes: NonNullable<
    StartAgentRunInput["repositoryScopes"]
  > = [];
  if (repository) {
    if (!REPOSITORY_PATTERN.test(repository)) {
      return { ok: false, errorKey: "agent.error.repositoryInvalid" };
    }
    const ref = input.values.ref.trim() || "main";
    const path = input.values.path.trim().replace(/^\/+|\/+$/g, "");
    repositoryScopes.push({
      id: repository,
      refs: [ref],
      ...(path ? { paths: [path] } : {}),
    });
  }
  const webDomains = [
    ...new Set(
      input.values.webDomains
        .split(/[\s,]+/)
        .map((domain) => domain.trim())
        .filter(Boolean),
    ),
  ];
  if (
    webDomains.length > 5 ||
    webDomains.some((domain) => !DOMAIN_PATTERN.test(domain))
  ) {
    return { ok: false, errorKey: "agent.error.domainInvalid" };
  }
  const localWorkspaceRoot = input.values.localWorkspaceRoot.trim();
  const localWorkspaces: NonNullable<
    StartAgentRunInput["localWorkspaces"]
  > = [];
  if (localWorkspaceRoot) {
    if (!localWorkspaceRoot.startsWith("/")) {
      return { ok: false, errorKey: "agent.error.localWorkspaceAbsolute" };
    }
    if (!input.values.localWorkspaceApproved) {
      return { ok: false, errorKey: "agent.error.localWorkspaceNotApproved" };
    }
    const localWorkspacePaths = input.values.localWorkspacePaths
      .split(/[\s,]+/)
      .map((path) => path.trim())
      .filter(Boolean)
      .map((path) => path.replace(/^\/+|\/+$/g, ""));
    if (
      localWorkspacePaths.length > 10 ||
      localWorkspacePaths.some(
        (path) =>
          path.length === 0 ||
          path.length > 500 ||
          path.includes("\\") ||
          /[\u0000-\u001f\u007f]/.test(path) ||
          path
            .split("/")
            .some(
              (segment) =>
                segment === "" || segment === "." || segment === "..",
            ),
      )
    ) {
      return {
        ok: false,
        errorKey: "agent.error.localWorkspacePathsInvalid",
      };
    }
    localWorkspaces.push({
      id: "local",
      root: localWorkspaceRoot,
      ...(localWorkspacePaths.length > 0
        ? { paths: localWorkspacePaths }
        : {}),
      authorizeReadOnly: true,
    });
  }
  const taskConstraints = input.values.constraints
    .split(/\r?\n/)
    .map((constraint) => constraint.trim())
    .filter(Boolean)
    .slice(0, 10);
  const discussionId = input.values.discussionId.trim();
  const priorRunId = input.values.priorRunId?.trim() ?? "";
  if (priorRunId && !discussionId) {
    return { ok: false, errorKey: "agent.error.priorRunNeedsDiscussion" };
  }
  const selectedObjectIds = [
    ...new Set(
      input.values.selectedObjectIds
        .map((objectId) => objectId.trim())
        .filter(Boolean),
    ),
  ].slice(0, 30);
  if (selectedObjectIds.length > 0 && !discussionId) {
    return { ok: false, errorKey: "agent.error.selectionNeedsDiscussion" };
  }
  return {
    ok: true,
    request: {
      boardId: input.boardId,
      taskGoal,
      ...(discussionId ? { discussionId } : {}),
      ...(priorRunId ? { priorRunId } : {}),
      ...(selectedObjectIds.length > 0 ? { selectedObjectIds } : {}),
      ...(taskConstraints.length > 0 ? { taskConstraints } : {}),
      ...(repositoryScopes.length > 0 ? { repositoryScopes } : {}),
      ...(localWorkspaces.length > 0 ? { localWorkspaces } : {}),
      ...(webDomains.length > 0 ? { webDomains } : {}),
    },
  };
}
