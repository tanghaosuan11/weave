import {
  ModelRuntime,
  type CreateModelRuntimeOptions,
} from "@earendil-works/pi-coding-agent";
import type { PiModel } from "./pi-runtime.js";

type CredentialStore = NonNullable<
  CreateModelRuntimeOptions["credentials"]
>;
type StoredCredential = NonNullable<
  Awaited<ReturnType<CredentialStore["read"]>>
>;

function createMemoryCredentialStore(): CredentialStore {
  const credentials = new Map<string, StoredCredential>();
  return {
    async read(providerId) {
      return credentials.get(providerId);
    },
    async list() {
      return [...credentials.keys()].map((providerId) => ({
        providerId,
        type: "api_key" as const,
      }));
    },
    async modify(providerId, fn) {
      const next = await fn(credentials.get(providerId));
      if (next) credentials.set(providerId, next);
      return next;
    },
    async delete(providerId) {
      credentials.delete(providerId);
    },
  };
}

export interface WeavePiModelRuntimeOptions {
  providerId?: string;
  apiKey: string;
  baseUrl: string;
  model: string;
  contextWindowTokens?: number;
  maxOutputTokens?: number;
}

export interface WeavePiModelRuntime {
  providerId: string;
  modelRuntime: ModelRuntime;
  model: PiModel;
}

/**
 * Build a Weave-managed Pi ModelRuntime without reading ~/.pi auth.json,
 * models.json, or user credentials. It uses an in-memory credential store and
 * registers only the Weave-configured OpenAI-compatible provider/model.
 */
export async function createWeavePiModelRuntime(
  options: WeavePiModelRuntimeOptions,
): Promise<WeavePiModelRuntime> {
  const providerId = options.providerId ?? "weave-openai-compatible";
  const modelRuntime = await ModelRuntime.create({
    modelsPath: null,
    credentials: createMemoryCredentialStore(),
    allowModelNetwork: false,
    refreshOnCreate: false,
  });
  modelRuntime.registerProvider(providerId, {
    name: "Weave",
    baseUrl: options.baseUrl,
    ...(options.apiKey ? { apiKey: options.apiKey } : {}),
    api: "openai-completions",
    authHeader: true,
    models: [
      {
        id: options.model,
        name: options.model,
        api: "openai-completions",
        input: ["text"],
        cost: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
        },
        reasoning: false,
        contextWindow: options.contextWindowTokens ?? 128_000,
        maxTokens: options.maxOutputTokens ?? 8192,
      },
    ],
  });
  const model = modelRuntime.getModel(providerId, options.model);
  if (!model) {
    throw new Error(
      `Weave Pi model ${providerId}/${options.model} was not registered`,
    );
  }
  return { providerId, modelRuntime, model: model as PiModel };
}
