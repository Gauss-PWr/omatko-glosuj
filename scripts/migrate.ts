import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const db = drizzle(url);
await migrate(db, { migrationsFolder: "drizzle" });
await db.$client.close();
console.log("Migrations applied");
