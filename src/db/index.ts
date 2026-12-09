import { drizzle } from "drizzle-orm/bun-sql";
import { relations } from "./relations";

export type { DrizzleDb, DrizzleTx } from "./types";

function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return url;
}

// Bun's SQL client connects lazily, on the first query.
export const db = drizzle(databaseUrl(), { relations });
