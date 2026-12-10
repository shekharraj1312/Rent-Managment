import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);

/**
 * Regenerates the screen guide (docs/SCREENS.md and docs/screens/*.jpg) from
 * the seeded demo organization. Needs `pnpm db:seed` and `pnpm build` first.
 *   pnpm docs:screens
 * Not part of `pnpm test:e2e`.
 */
export default defineConfig({
  testDir: "tests/screens",
  workers: 1,
  retries: 0,
  timeout: 15 * 60_000,
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  webServer: {
    command: `pnpm start -p ${PORT}`,
    env: { BETTER_AUTH_URL: `http://localhost:${PORT}`, NEXT_PUBLIC_APP_URL: `http://localhost:${PORT}` },
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
