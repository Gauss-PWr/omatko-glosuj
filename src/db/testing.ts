import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { relations } from "./relations";
import type { DrizzleDb } from "./types";

// Booting PGlite and migrating is slow, so each spec file does it once
// (vitest gives every file its own module instance) and tests get clean tables.
let ready: Promise<DrizzleDb> | undefined;

async function boot(): Promise<DrizzleDb> {
  const db = drizzle({ client: new PGlite(), relations });
  await migrate(db, { migrationsFolder: "drizzle" });
  return db;
}

/** In-memory Postgres (PGlite) with every migration applied and empty tables. */
export async function createTestDb(): Promise<DrizzleDb> {
  const db = await (ready ??= boot());
  await db.execute(
    sql`truncate users, slots, presentations, picks, votes, vote_events, app_settings, app_events, sessions restart identity cascade`,
  );
  return db;
}
