import { query } from "../config/db.js";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";

export type LogLevel = "DEBUG" | "INFO" | "WARN" | "ERROR";

export interface AppLogEntry {
  level: LogLevel;
  event: string;
  message: string;
  traceId?: string;
  spanId?: string;
  userSub?: string;
  userRoles?: readonly string[];
  httpMethod?: string;
  httpPath?: string;
  statusCode?: number;
  durationMs?: number;
  attributes?: Record<string, unknown>;
}

const SQL = `
  INSERT INTO ops.app_logs
    (service, level, event, message, trace_id, span_id, user_sub, user_roles,
     http_method, http_path, status_code, duration_ms, attributes)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
`;

export async function writeAppLog(entry: AppLogEntry): Promise<void> {
  try {
    await query(SQL, [
      env().SERVICE_NAME,
      entry.level,
      entry.event,
      entry.message,
      // trace_id est CHAR(32) et span_id CHAR(16) : on tronque plutôt que d'échouer
      entry.traceId ? entry.traceId.replace(/-/g, "").slice(0, 32) : null,
      entry.spanId ? entry.spanId.slice(0, 16) : null,
      entry.userSub?.slice(0, 80) ?? null,
      entry.userRoles ? [...entry.userRoles] : null,
      entry.httpMethod?.slice(0, 7) ?? null,
      entry.httpPath?.slice(0, 200) ?? null,
      entry.statusCode ?? null,
      entry.durationMs ?? null,
      JSON.stringify(entry.attributes ?? {}),
    ]);
  } catch (err) {
    // Un journal indisponible ne doit pas faire échouer la requête en cours.
    logger().error({ err, event: entry.event }, "Écriture dans ops.app_logs impossible (ignorée)");
  }
}
