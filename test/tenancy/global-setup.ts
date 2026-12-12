/**
 * Starts a throwaway Postgres (a real server binary, in a temp folder), applies
 * the migrations, seeds the full Demo School and clones it into three more
 * schools. Torn down after the run. Never touches the database in `.env`.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { DB_URL_FILE, SAFE_ENV } from "./env";

const ROOT = resolve(__dirname, "../..");

function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const server = createServer();
    server.unref();
    server.on("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => ok(port));
    });
  });
}

function run(args: string[], env: NodeJS.ProcessEnv) {
  // Through the shell so `npx` resolves on Windows as well. Output only shows when a step fails.
  try {
    execFileSync("npx", args, { cwd: ROOT, env, stdio: "pipe", shell: true });
  } catch (err) {
    const { stdout, stderr } = err as { stdout?: Buffer; stderr?: Buffer };
    console.error(`npx ${args.join(" ")} failed:\n${stdout ?? ""}${stderr ?? ""}`);
    throw err;
  }
}

export default async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "tenancy-pg-"));
  const port = await freePort();
  const pg = new EmbeddedPostgres({
    databaseDir: join(dir, "data"),
    port,
    user: "postgres",
    password: "postgres",
    persistent: false,
    // Windows defaults to WIN1252, which can't store ₹ and friends; Supabase is UTF8.
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {},
  });
  const teardown = async () => {
    await pg.stop().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
    rmSync(join(ROOT, DB_URL_FILE), { force: true });
  };

  try {
    await pg.initialise();
    await pg.start();
    await pg.createDatabase("tenancy");

    const url = `postgresql://postgres:postgres@127.0.0.1:${port}/tenancy?connection_limit=10`;
    const env = { ...process.env, ...SAFE_ENV, DATABASE_URL: url, DIRECT_URL: url };
    run(["prisma", "migrate", "deploy"], env);
    run(["tsx", "--conditions=react-server", "prisma/seed.ts"], env);
    run(["tsx", "--conditions=react-server", "prisma/seed-demo.ts"], env);
    run(["tsx", "--conditions=react-server", "test/tenancy/clone-schools.ts"], env);
    writeFileSync(join(ROOT, DB_URL_FILE), url);
  } catch (err) {
    await teardown();
    throw err;
  }
  return teardown;
}
