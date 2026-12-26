import "server-only";

type Fields = { tenant_id: string; correlation_id?: string } & Record<string, unknown>;

/** Structured JSON logs. Pass IDs, never personal data or secrets. */
export function log(level: "info" | "error", msg: string, fields: Fields) {
  console[level](JSON.stringify({ level, msg, ...fields }));
}
