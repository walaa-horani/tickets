import { sql } from "drizzle-orm";
import { createClient, type Database } from "./client";
import { pgError } from "./errors";

export type TenantTx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type WithTenant = <T>(tenantId: string, fn: (tx: TenantTx) => Promise<T>) => Promise<T>;

const DEADLOCK_DETECTED = "40P01";
const MAX_ATTEMPTS = 3;

export function createTenantDb(connectionString: string): { withTenant: WithTenant; close: () => Promise<void> } {
  const { db, close } = createClient(connectionString);

  /**
   * Runs `fn` in one transaction scoped to a tenant. `tenantId` must come from the session
   * or verified Stripe metadata, never from client input.
   *
   * `fn` may run again after a deadlock, so it must contain database work only.
   */
  const withTenant: WithTenant = async (tenantId, fn) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await db.transaction(async (tx) => {
          // Transaction-local (`true`), so the tenant cannot leak through a pooled connection.
          const result = await tx.execute<{ bypasses_rls: boolean }>(sql`
            select set_config('app.tenant_id', ${tenantId}, true),
                   (rolbypassrls or rolsuper) as bypasses_rls
            from pg_roles where rolname = current_user`);
          // Neon's default role bypasses RLS. Connecting with it would silently disable isolation.
          if (result.rows[0]?.bypasses_rls !== false) {
            throw new Error("DATABASE_URL must use a role that cannot bypass row level security (app_user)");
          }
          return fn(tx);
        });
      } catch (error) {
        if (attempt >= MAX_ATTEMPTS || pgError(error)?.code !== DEADLOCK_DETECTED) throw error;
      }
    }
  };

  return { withTenant, close };
}
