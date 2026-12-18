import { pino, type Logger } from "pino";
import { env } from "./env.js";

let cached: Logger | undefined;

export function logger(): Logger {
  if (cached) return cached;
  const e = env();
  cached = pino({
    level: e.LOG_LEVEL,
    base: { service: e.SERVICE_NAME, version: e.SERVICE_VERSION },
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "password",
        "secret",
        "token",
        "accessToken",
        "refreshToken",
        "email",
        "*.password",
        "*.token",
        "*.email",
      ],
      censor: "[masqué]",
    },
    formatters: {
      level: (label) => ({ level: label }),
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
  return cached;
}

export function resetLoggerCache(): void {
  cached = undefined;
}
