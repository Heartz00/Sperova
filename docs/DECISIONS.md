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

## 2026-07-29 — Salary parser overflowed Postgres `integer`, crashing the run

First live pipeline run crashed on `value "1651869232122000" is out of range
for type integer`: `parseSalaryString` was run over full job descriptions
(spec section 4.1's normalize stage), and a stray unrelated long digit run
in one description (likely an embedded timestamp/ID, not a salary) matched
the number regex and got treated as a salary figure. Fixed at the source
(`packages/shared/src/lib/salary.ts`: reject any parsed value over 500M as
implausible) and defensively at the sink (`services/ingestion/src/stages/
upsert.ts`: clamp/drop any salary value outside Postgres `integer` range
before writing) so a single malformed field can never fail an entire batch
again. Regression tests added.

## 2026-07-29 — First live ingestion run: 12,588 live jobs, 8/9 sources clean

Ran all 9 registered adapters (JSearch withheld, see below) against the live
Supabase project: greenhouse 8,761, ashby 1,852, usajobs 1,175, lever 344,
adzuna 298, remoteok 100, remotive 30, workable 28 -- 12,588 total, well
past the Build Order step 3 acceptance criterion (>=5,000). ReliefWeb still
403s ("not an approved appname") -- needs approval at
https://apidoc.reliefweb.int/parameters#appname before it'll return data;
the code is written and registered, it just errors gracefully each run
until then, same as any other single-source outage. JSearch isn't
registered at all yet -- the given RapidAPI key returned "not subscribed to
this API"; needs a one-time Subscribe click on the JSearch RapidAPI page.

## 2026-07-29 — Cron verified running on GitHub Actions; CI failure policy

First `workflow_dispatch` run on GitHub Actions hit two issues fixed in a
follow-up commit: (1) CI was pinned to Node 20, but `@supabase/supabase-js`'s
realtime client needs native WebSocket (Node 22+) and crashed outright;
(2) `ingest.yml`'s env block only forwarded `SUPABASE_URL`/
`SUPABASE_SERVICE_ROLE_KEY` -- the Adzuna/USAJobs/ReliefWeb secrets were
never added to the workflow despite those adapters existing. Also: an
unset GitHub Actions secret resolves to `""`, not `undefined`, so
reliefweb.ts's appname fallback needed `||` instead of `??`.

After those fixes, a clean run on Actions: 12,582 deduped jobs, 8/9 sources
clean, only ReliefWeb erroring (still pending appname approval).

Also changed `run.ts`'s exit-code policy: it used to fail the whole CI run
if *any* source errored, which would mark every run red for the known,
already-tracked ReliefWeb block. Now it only fails when the run inserted or
updated zero jobs overall -- a single source erroring is graceful
degradation (spec section 9), not a build failure, and is still visible in
the logged JSON summary either way.

## 2026-07-29 — JSearch: real endpoint is `/search-v2`, not `/search`; hard 200/month cap

The documented `/search` endpoint 404s even on an active BASIC subscription
-- checking the RapidAPI playground's own generated code snippet showed the
actual current path is `/search-v2` (the API is versioned "v5" in RapidAPI's
UI; `/search` appears to be a stale docs reference). Adapter written and
verified against `/search-v2`'s real response shape (nested under
`data.jobs`, not `data` directly).

The free BASIC plan is hard-capped at 200 requests/month (not just rate
-limited) -- confirmed in JSearch's own docs. Budgeted 3 queries x 2
countries (US, IN) on the daily tier = 6 requests/day, ~180/month, leaving
headroom. This is a much coarser way of discovering jobs than the other
sources (fixed query terms vs. a full company/board list), a known
limitation of a free-tier keyword-search API.

## 2026-07-29 — Trust scoring: ghost-signal and transparency simplifications

Built spec section 4.2's Trust Score (packages/shared/src/lib/trust.ts,
wired into the pipeline via services/ingestion/src/stages/trust.ts). Two
deliberate simplifications from the spec's literal wording:

- **Ghost-job signals (weight 20)** lists three sub-signals: reposted
  repeatedly over 60+ days, identical posting duplicated across many
  locations, and abnormal posting volume for company size. Only the
  middle one is implemented, computed from same-(company,title)
  cross-location duplication within each run's batch. "Reposted over 60+
  days" would need repost-history tracking the schema doesn't have (jobs
  are upserted in place, not versioned). "Abnormal volume for company
  size" was dropped entirely -- it would false-flag exactly the large,
  completely legitimate employers already verified in the company seed
  list (Databricks: 809 live roles, Stripe: 538), since there's no
  per-company size baseline to compare against.
- **Transparency (weight 15)** lists salary disclosure, concrete
  requirements, and a named team/manager. The third is dropped -- no
  reliable regex signal for "is there a named contact" that wouldn't be
  mostly noise. Scored as salary disclosed (9 pts) + substantive
  (>=80-word) description (6 pts).

**Scam classifier (weight 15)**: calls Gemini directly from the Node
ingestion pipeline (services/ingestion/src/lib/llm.ts), not through spec
section 4.4's shared, budget-enforced `llm` Edge Function -- that function
lives in Supabase Edge Functions (Deno) and doesn't exist yet; building it
now would be scope creep on a schema-only concern. Only jobs that trip a
cheap heuristic pre-filter incur a call at all; when no `GEMINI_API_KEY` is
set (or the call fails), a heuristic hit scores down directly (3/15)
instead of silently skipping the signal -- graceful degradation per spec
section 9. Consolidate this behind the real shared wrapper once Edge
Functions get built and resume-parsing/ranking/skill-extraction need the
same thing.

## 2026-07-30 — Gemini scam classifier verified live

`GEMINI_API_KEY` wired in and verified against real descriptions: a
synthetic scammy posting (upfront fee, WhatsApp-only contact, bank details
request) correctly returned `isScam: true` with specific plain-language
reasons; a clean posting returned `isScam: false`. Model
`gemini-flash-latest` resolves correctly as of this date. The scam_pattern
signal now gets real LLM adjudication for heuristically-flagged jobs
instead of the scored-down fallback.

## 2026-07-29 — `match_jobs_for_user()` and `pg_cron` scheduling deferred

Spec section 4.3 describes a `match_jobs_for_user(user_id, limit)` Postgres
function and nightly `pg_cron` scheduling. Section 11 ("First Task") scopes
this pass to schema + RLS only, before any application code — the matching
function belongs with the matching-engine build step (Build Order step 5),
not the schema migration set.
