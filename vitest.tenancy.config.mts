import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";
import TenancySequencer from "./test/tenancy/sequencer";

// Cross-school isolation suite: real Postgres (throwaway), real Prisma client,
// real tenant guard and session checks. `npm run test:tenancy`.
export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: "node",
    include: ["test/tenancy/**/*.test.ts"],
    globalSetup: ["./test/tenancy/global-setup.ts"],
    setupFiles: ["./test/tenancy/setup.ts"],
    // One database shared by every file: run them one after another, read-only checks first.
    fileParallelism: false,
    sequence: { sequencer: TenancySequencer },
    testTimeout: 120_000,
    hookTimeout: 900_000,
    server: { deps: { inline: [/next/] } },
    alias: {
      "server-only": fileURLToPath(new URL("./test/server-only-stub.ts", import.meta.url)),
    },
  },
});
