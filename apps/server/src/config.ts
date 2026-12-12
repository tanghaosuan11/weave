export interface ServerConfig {
  host: string;
  port: number;
  openaiApiKey: string;
  openaiBaseUrl: string;
  openaiModel: string;
}

export function loadConfig(): ServerConfig {
  return {
    host: process.env.HOST ?? "127.0.0.1",
    port: Number(process.env.PORT ?? "8787"),
    openaiApiKey: process.env.OPENAI_API_KEY ?? "",
    openaiBaseUrl: (process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(
      /\/$/,
      "",
    ),
    openaiModel: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
  };
}
