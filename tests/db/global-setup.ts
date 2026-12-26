import { exec } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { Client } from "pg";
import type { TestProject } from "vitest/node";

const run = promisify(exec);
const TEST_DB = "tickets_test";
const EXPLAIN_DB = "tickets_explain";

export interface TestUrls {
  owner: string;
  app: string;
  explainOwner: string;
  explainApp: string;
}

declare module "vitest" {
  export interface ProvidedContext {
    urls: TestUrls;
  }
}

/**
 * Runs the tests on a throwaway Neon branch, in empty databases, so the project's own data is
 * never touched. Needs the Neon CLI, logged in or with NEON_API_KEY set.
 */
export default async function setup(project: TestProject) {
  const branch = `test-${randomBytes(6).toString("hex")}`;
  // The expiry removes the branch even if this process is killed.
  const expiresAt = new Date(Date.now() + 60 * 60_000).toISOString();
  const { stdout } = await run(`neon branches create --name ${branch} --expires-at ${expiresAt} -o json`);
  const teardown = async () => {
    await run(`neon branches delete ${branch}`);
  };

  try {
    const { connection_uris: uris } = JSON.parse(stdout) as { connection_uris: { connection_uri: string }[] };
    const base = uris[0]?.connection_uri;
    if (!base) throw new Error("Neon returned no connection string for the test branch");

    // One round trip per database. The migrator would need one per statement.
    const migrations = readMigrationFiles({ migrationsFolder: "./drizzle" })
      .flatMap((migration) => migration.sql)
      .join("\n");
    const owner = databaseUrl(base, TEST_DB);
    const explainOwner = databaseUrl(base, EXPLAIN_DB);
    await query(base, `CREATE DATABASE ${TEST_DB}`);
    await query(base, `CREATE DATABASE ${EXPLAIN_DB}`);
    await query(owner, migrations);
    await query(explainOwner, migrations);

    const password = randomBytes(24).toString("hex");
    await query(base, `ALTER ROLE app_user LOGIN PASSWORD '${password}'`);

    project.provide("urls", {
      owner,
      app: appUrl(base, TEST_DB, password),
      explainOwner,
      explainApp: appUrl(base, EXPLAIN_DB, password),
    });
  } catch (error) {
    await teardown();
    throw error;
  }
  return teardown;
}

async function query(url: string, text: string) {
  const client = new Client({ connectionString: databaseUrl(url) });
  await client.connect();
  try {
    await client.query(text);
  } finally {
    await client.end();
  }
}

function databaseUrl(base: string, database?: string) {
  const url = new URL(base);
  if (database) url.pathname = `/${database}`;
  url.searchParams.set("sslmode", "verify-full");
  return url.toString();
}

/** app_user through Neon's transaction pooler, as in production. */
function appUrl(base: string, database: string, password: string) {
  const url = new URL(databaseUrl(base, database));
  url.username = "app_user";
  url.password = password;
  url.hostname = url.hostname.replace(/^([^.]+)/, "$1-pooler");
  return url.toString();
}
