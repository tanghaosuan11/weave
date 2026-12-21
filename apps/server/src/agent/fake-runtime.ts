import type {
  AgentRuntimeEvent,
  AgentRuntimePort,
  AgentRuntimeRequest,
  AgentRuntimeSession,
  AgentToolContext,
  AgentToolResult,
} from "./contracts.js";
import type { AgentToolGateway } from "./tool-gateway.js";

export interface FakeRuntimeContext {
  request: AgentRuntimeRequest;
  toolContext: AgentToolContext;
  callTool(toolId: string, input: unknown): Promise<AgentToolResult>;
}

export type FakeRuntimeScript = (
  context: FakeRuntimeContext,
) => AsyncIterable<AgentRuntimeEvent>;

export interface FakeRuntimeOptions {
  toolGateway: AgentToolGateway;
  script: FakeRuntimeScript;
}

export function createFakeRuntime(
  options: FakeRuntimeOptions,
): AgentRuntimePort {
  return {
    async start(request): Promise<AgentRuntimeSession> {
      const toolContext: AgentToolContext = {
        runId: request.runId,
        attemptId: request.attemptId,
        workspaceId: request.manifest.initialScope.workspaceId,
        boardId: request.manifest.initialScope.boardId,
        ...(request.manifest.initialScope.discussionId
          ? {
              discussionId:
                request.manifest.initialScope.discussionId,
            }
          : {}),
        capabilityProfile: request.manifest.capabilityProfile,
        resourceScopes: request.manifest.resourceScopes,
        toolPolicyVersion: request.manifest.toolPolicyVersion,
      };
      let cancelled = false;

      return {
        runtimeSessionRef: `fake:${request.runId}:${request.attemptId}`,
        events: (async function* () {
          const iterator = options
            .script({
              request,
              toolContext,
              callTool: (toolId, input) =>
                options.toolGateway.execute(toolId, input, toolContext),
            })
            [Symbol.asyncIterator]();
          while (true) {
            if (cancelled) {
              yield { type: "cancelled" };
              return;
            }
            const next = await iterator.next();
            if (next.done) return;
            if (cancelled) {
              yield { type: "cancelled" };
              return;
            }
            yield next.value;
          }
        })(),
        async cancel() {
          cancelled = true;
        },
        async dispose() {
          cancelled = true;
        },
      };
    },
  };
}
