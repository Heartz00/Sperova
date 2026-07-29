// Applies supabase/migrations/*.sql to the live Postgres database via a direct
// connection (DATABASE_URL from supabase/.env), in order, skipping any version
// already recorded. Used instead of `supabase db push` because that requires a
// CLI login (SUPABASE_ACCESS_TOKEN) we don't have -- this talks straight to
// Postgres with the DB password instead.
//
// Tracks applied versions in supabase_migrations.schema_migrations, the same
// table Supabase's own CLI uses, so `supabase migration list` stays consistent
// if the project is linked with the CLI later.

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import pg from "pg";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

dotenv.config({ path: path.join(repoRoot, "supabase", ".env") });

const { DATABASE_URL } = process.env;
if (!DATABASE_URL) {
  console.error("DATABASE_URL is not set in supabase/.env");
  process.exit(1);
}

const migrationsDir = path.join(repoRoot, "supabase", "migrations");
const files = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort();

const client = new pg.Client({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

await client.connect();

try {
  await client.query(`create schema if not exists supabase_migrations;`);
  await client.query(`
    create table if not exists supabase_migrations.schema_migrations (
      version text primary key,
      name text,
      statements text[],
      applied_at timestamptz not null default now()
    );
  `);

  const { rows: applied } = await client.query(
    `select version from supabase_migrations.schema_migrations;`
  );
  const appliedVersions = new Set(applied.map((r) => r.version));

  for (const file of files) {
    const match = file.match(/^(\d+)_(.+)\.sql$/);
    if (!match) {
      console.warn(`Skipping ${file}: doesn't match <version>_<name>.sql`);
      continue;
    }
    const [, version, name] = match;

    if (appliedVersions.has(version)) {
      console.log(`- ${file} (already applied)`);
      continue;
    }

    const sql = readFileSync(path.join(migrationsDir, file), "utf8");

    console.log(`> applying ${file}`);
    await client.query("begin");
    try {
      await client.query(sql);
      await client.query(
        `insert into supabase_migrations.schema_migrations (version, name, statements)
         values ($1, $2, $3)`,
        [version, name, [sql]]
      );
      await client.query("commit");
      console.log(`  done`);
    } catch (err) {
      await client.query("rollback");
      throw new Error(`Migration ${file} failed: ${err.message}`);
    }
  }

  console.log("All migrations applied.");
} finally {
  await client.end();
}
