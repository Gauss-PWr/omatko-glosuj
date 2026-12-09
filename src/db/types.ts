import type { PgAsyncDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { relations } from "./relations";

/** Driver-agnostic: Bun's `SQL` in production, PGlite in tests. */
export type DrizzleDb = PgAsyncDatabase<PgQueryResultHKT, typeof relations>;
export type DrizzleTx = Parameters<Parameters<DrizzleDb["transaction"]>[0]>[0];
