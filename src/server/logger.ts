import "server-only";

type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, string | number | boolean | null | undefined>;

/**
 * Minimal structured JSON logger. Callers must never pass secrets, OTPs,
 * tokens, full phone numbers or identity documents as fields.
 */
function log(level: Level, event: string, fields: Fields = {}) {
  const line = JSON.stringify({ level, event, time: new Date().toISOString(), ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = {
  debug: (e: string, f?: Fields) => process.env.NODE_ENV !== "production" && log("debug", e, f),
  info: (e: string, f?: Fields) => log("info", e, f),
  warn: (e: string, f?: Fields) => log("warn", e, f),
  error: (e: string, f?: Fields) => log("error", e, f),
};
