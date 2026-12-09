/// <reference types="vitest/config" />
import { getViteConfig } from "astro/config";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("./src", import.meta.url));

export default getViteConfig({
  resolve: {
    alias: {
      $lib: `${src}/lib`,
      $db: `${src}/db`,
      $components: `${src}/components`,
    },
  },
  test: {
    include: ["src/**/*.{test,spec}.{ts,js}"],
    // The first test in a file boots PGlite (WASM Postgres) and migrates.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    exclude: ["dist", "node_modules"],
  },
});
