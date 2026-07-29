# Decisions log

Deviations from the master build prompt, and infra choices it left open.

## 2026-07-29 — Independent git repo

`Sperova/` was created inside a folder tree where `Desktop/` itself is a git
repository tracking many unrelated projects, with `origin` pointing at an
unrelated GitHub repo (`G-IHub/coad_metastasis_project`). Ran `git init` inside
`Sperova/` so this project has its own history, independent of that repo.

## 2026-07-29 — Migrations applied via direct Postgres connection, not `supabase db push`

`supabase link` / `supabase db push` need a CLI login (`SUPABASE_ACCESS_TOKEN`,
a personal access token from the Supabase account), which we don't have here.
Instead, `scripts/run-migrations.mjs` connects straight to Postgres with `pg`
using `DATABASE_URL` (the DB password) and applies `supabase/migrations/*.sql`
in order, recording applied versions in
`supabase_migrations.schema_migrations` — the same table the CLI itself uses —
so the project stays consistent if it's linked with the CLI later.

## 2026-07-29 — Session pooler instead of direct DB connection

`db.<project-ref>.supabase.co:5432` only resolves to an IPv6 address on the
free tier, and the dev machine has no IPv6 route. `DATABASE_URL` uses the
Session Pooler host instead (`aws-0-<region>.pooler.supabase.com`), which
supports IPv4.

## 2026-07-29 — `scam_checks` kept as specified (not yet anonymous-friendly)

Spec section 6 (Scam Checker) says the feature should be usable "without an
account," but the section 3 schema lists `scam_checks.user_id` as a normal
(implicitly not-null) column. Implemented the table exactly as specified in
section 3 for now. Making it anonymous-friendly (nullable `user_id`, a scoped
insert policy for the `anon` role, rate limiting) is a follow-up migration to
make when the Scam Checker screen is actually built (Phase 3 / spec section
7).

## 2026-07-29 — Company seed list verified against live APIs, not guessed

`services/ingestion/src/adapters/company-seeds.json` seeds the Greenhouse/
Lever/Ashby/Workable adapters (spec section 4.1: "start with ~300 seeded
tokens"). Rather than writing down remembered company names as board tokens
(which are often wrong or stale -- companies migrate ATS providers, and the
slug isn't always the company's obvious name), every token in this file was
checked against the real public API and only kept if it returned a valid
response. Hit rate from memory-sourced candidates: Greenhouse 75/156,
Ashby 23/37, Workable 19/21 (but only 1 currently posting), Lever 7/103.
Lever and Workable in particular need real research (not memory) to grow
toward the spec's ~300-500 target -- flagged as a known gap, not silently
padded with unverified guesses.

## 2026-07-29 — `match_jobs_for_user()` and `pg_cron` scheduling deferred

Spec section 4.3 describes a `match_jobs_for_user(user_id, limit)` Postgres
function and nightly `pg_cron` scheduling. Section 11 ("First Task") scopes
this pass to schema + RLS only, before any application code — the matching
function belongs with the matching-engine build step (Build Order step 5),
not the schema migration set.
