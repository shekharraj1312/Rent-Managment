import { defineConfig } from "vitest/config";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const serverOnlyStub = new URL("./tests/support/server-only-stub.ts", import.meta.url).pathname;

export default defineConfig({
  resolve: { tsconfigPaths: true, alias: { "server-only": serverOnlyStub } },
  test: {
    environment: "node",
    projects: [
      { extends: true, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: ["tests/support/integration-global-setup.ts"],
          // Integration tests share one database; run files sequentially.
          fileParallelism: false,
          env: { NODE_ENV: "test", DATABASE_URL: process.env.DATABASE_URL_TEST ?? "" },
        },
      },
    ],
  },
});
