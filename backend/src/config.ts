import path from "node:path";
import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().int().default(4000),
  DATA_DIR: z.string().default("./data"),
  APP_ORIGIN: z.string().default("http://localhost:3000"),
  COOKIE_SECURE: z.enum(["true", "false"]).default("false"),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-sonnet-5-5"),
  ANTHROPIC_FAST_MODEL: z.string().default("claude-haiku-5-5"),
  MAX_UPLOAD_MB: z.coerce.number().default(25),
  MAX_PDF_PAGES: z.coerce.number().default(600),
  MAX_DOCS_PER_USER: z.coerce.number().default(200),
});

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const e = schema.parse(env);
  const dataDir = path.resolve(e.DATA_DIR);
  return {
    port: e.PORT,
    dataDir,
    filesDir: path.join(dataDir, "files"),
    dbPath: path.join(dataDir, "docchat.sqlite"),
    appOrigin: e.APP_ORIGIN,
    cookieSecure: e.COOKIE_SECURE === "true",
    anthropicApiKey: e.ANTHROPIC_API_KEY || undefined,
    model: e.ANTHROPIC_MODEL,
    fastModel: e.ANTHROPIC_FAST_MODEL,
    maxUploadBytes: e.MAX_UPLOAD_MB * 1024 * 1024,
    maxPdfPages: e.MAX_PDF_PAGES,
    maxDocsPerUser: e.MAX_DOCS_PER_USER,
  };
}
