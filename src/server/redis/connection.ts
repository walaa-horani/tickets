import "server-only";
import { Redis } from "@upstash/redis";

const TIMEOUT_MS = 2_000;

let client: Redis | undefined;

/** Connects on first use. Only files in this folder may use it, so every key and query is tenant scoped. */
export function redis(): Redis {
  if (!client) {
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) throw new Error("UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set");
    client = new Redis({
      url,
      token,
      retry: { retries: 2 },
      // Covers a command and its retries. A function, because the SDK then throws on timeout; with a
      // plain signal it returns null, which would look like a missing key.
      signal: () => AbortSignal.timeout(TIMEOUT_MS),
    });
  }
  return client;
}
