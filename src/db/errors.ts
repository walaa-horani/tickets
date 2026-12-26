export class SeatTakenError extends Error {
  override name = "SeatTakenError";
}

export class SoldOutError extends Error {
  override name = "SoldOutError";
}

/** The checkout request refers to something that is not on sale. */
export class InvalidOrderError extends Error {
  override name = "InvalidOrderError";
}

interface PgErrorFields {
  code: string;
  constraint?: string;
}

/** Drizzle wraps driver errors, so walk the cause chain to find the PostgreSQL one. */
export function pgError(error: unknown): PgErrorFields | undefined {
  let current = error;
  while (current instanceof Error) {
    if ("code" in current && typeof current.code === "string") {
      const constraint = "constraint" in current && typeof current.constraint === "string" ? current.constraint : undefined;
      return constraint === undefined ? { code: current.code } : { code: current.code, constraint };
    }
    current = current.cause;
  }
  return undefined;
}
