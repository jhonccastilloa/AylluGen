import { existsSync } from "node:fs";
import { z } from "zod";

if (existsSync(".env")) process.loadEnvFile();

const tokenLifetime = z
  .string()
  .regex(
    /^[1-9]\d{0,6}[smhdw]$/,
    "Use a positive duration of up to 7 digits with a unit, e.g. 15m or 30d",
  );

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "production", "test"])
      .default("development"),
    PORT: z.coerce.number().min(1).max(65535).default(3000),
    DATABASE_URL: z.url({
      protocol: /^postgres(ql)?$/,
      error: "DATABASE_URL must be a valid PostgreSQL URL",
    }),
    JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
    REFRESH_TOKEN_SECRET: z
      .string()
      .min(32, "REFRESH_TOKEN_SECRET must be at least 32 characters")
      .optional(),
    JWT_EXPIRES_IN: tokenLifetime.default("15m"),
    REFRESH_TOKEN_EXPIRES_IN: tokenLifetime.default("30d"),
    SYNC_PUSH_LIMIT_MIB: z.coerce.number().int().min(1).max(64).default(5),
    LOG_LEVEL: z
      .enum(["error", "warn", "info", "http", "verbose", "debug", "silly"])
      .optional(),
    LOG_FILE_ENABLED: z.enum(["true", "false"]).optional(),
    LOG_FILE_PATH: z.string().min(1).default("./logs"),
    LOG_FILE_MAX_FILES: z
      .string()
      .regex(/^[1-9]\d*d?$/)
      .default("14d"),
    LOG_FILE_MAX_SIZE: z
      .string()
      .regex(/^[1-9]\d*[kmg]$/i)
      .default("20m"),
  })
  .refine(
    (env) =>
      env.NODE_ENV !== "production" ||
      (env.REFRESH_TOKEN_SECRET !== undefined &&
        env.REFRESH_TOKEN_SECRET !== env.JWT_SECRET),
    {
      path: ["REFRESH_TOKEN_SECRET"],
      message: "Production requires a separate refresh token secret",
    },
  );

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  const errors = parsedEnv.error.issues
    .map((e) => `- ${e.path.join(".")}: ${e.message}`)
    .join("\n");
  throw new Error(`❌ Invalid environment variables:\n${errors}`);
}

export const config = {
  port: parsedEnv.data.PORT,
  jwtSecret: parsedEnv.data.JWT_SECRET,
  jwtRefreshSecret:
    parsedEnv.data.REFRESH_TOKEN_SECRET || parsedEnv.data.JWT_SECRET,
  jwtExpiresIn: parsedEnv.data.JWT_EXPIRES_IN,
  refreshTokenExpiresIn: parsedEnv.data.REFRESH_TOKEN_EXPIRES_IN,
  syncPushLimitMiB: parsedEnv.data.SYNC_PUSH_LIMIT_MIB,
  databaseUrl: parsedEnv.data.DATABASE_URL,
  isProd: parsedEnv.data.NODE_ENV === "production",
  logging: {
    environment: parsedEnv.data.NODE_ENV,
    level:
      parsedEnv.data.LOG_LEVEL ??
      (parsedEnv.data.NODE_ENV === "development"
        ? "debug"
        : parsedEnv.data.NODE_ENV === "test"
          ? "error"
          : "info"),
    fileEnabled:
      parsedEnv.data.LOG_FILE_ENABLED === undefined
        ? parsedEnv.data.NODE_ENV === "production"
        : parsedEnv.data.LOG_FILE_ENABLED === "true",
    filePath: parsedEnv.data.LOG_FILE_PATH,
    maxFiles: parsedEnv.data.LOG_FILE_MAX_FILES.endsWith("d")
      ? parsedEnv.data.LOG_FILE_MAX_FILES
      : Number(parsedEnv.data.LOG_FILE_MAX_FILES),
    maxSize: parsedEnv.data.LOG_FILE_MAX_SIZE,
  },
};

export type LoggingConfig = typeof config.logging;
