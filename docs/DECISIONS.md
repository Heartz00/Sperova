# Decisions log

## 2026-12-16 — Daily digest, expired-job purge, and the full-disk incident

Incident. On 2026-12-14 a rehearsal of the digest migration backfilled a new
column across all ~85k `jobs` rows. It was rolled back, but rolled-back
updates still leave dead rows on disk: the disk filled, Supabase forced
read-only mode, then Postgres stopped accepting connections. The database was
already 1.1 GB against the Free plan's 500 MB. Rule from here: never rewrite
every `jobs` row in one statement; add columns nullable and handle nulls in
queries, or backfill in small batches with a VACUUM between them.

Retention. Staying on the Free plan, so expired jobs are no longer kept
forever. A one-off cleanup deleted all 59,129 expired jobs (none were in a
Tracker or interview session) and compacted the table: 1,126 MB -> 220 MB.
From now on `stages/purge.ts` deletes jobs unseen for over 7 days once
expired, at most 2,000 per ingestion run, except any referenced by
`applications` or `interview_sessions`. Old links to purged jobs show "not
found".

Digest. `services/ingestion` `npm run digest` runs hourly
(`.github/workflows/digest.yml`) and sends to users whose local time is in
the three hours from `digest_hour` (default 8, Africa/Lagos).
- One digest per user per local day, enforced by a unique key, so re-runs and
  late cron starts can't double-send.
- Stored in `daily_digests`, so web users and people who declined
  notifications see the same digest in-app.
- "New" uses `jobs.first_seen_at`, falling back to `posted_at` for jobs that
  predate the column (not backfilled, see above).
- Push goes through Expo's push service. Tokens Expo reports as
  unregistered are dropped on a later run.
- Not verified: delivery to a real phone. That needs an EAS project id, a
  development or store build, and FCM/APNs credentials.

## 2026-12-13 — Remote job search brief, part 2: sources, report structure, tracker, market

Follow-on to the entry below, still from the remote job search brief.

Sources. The eligibility filter left Nigeria-based users with ~12 target-
family roles, because the existing sources are US/Canada-heavy. Added:
- Himalayas (`adapters/himalayas.ts`): searches `country=NG` and
  `country=IN` (country search includes worldwide roles). Every job carries
  `locationRestrictions` + `timezoneRestrictions`, so the adapter sets
  eligibility itself instead of inferring it -- a country counts only if
  listed (or no list) AND one of its standard UTC offsets is allowed
  (`UTC_OFFSETS` in geo.ts). No API key; 1.1s between requests.
- Jobicy (`adapters/jobicy.ts`): current `/api/jobs` endpoint, tech
  industries, cursor-paged. Location string goes through normal inference.
- First run: 1,251 jobs inserted. Nigeria market snapshot went from ~12 to
  84 verified target-family roles in the last 14 days.
- API terms honoured: apply buttons use the source's link unchanged; the
  app shows "via Himalayas/Jobicy" on cards and "Listed on ..." on Job
  Detail; jobs are never re-syndicated; jobs expire on the source's own
  `expiryDate`.
- `expiresBySourceDate` adapter flag: these feeds only expose a recent
  window, so missing from a fetch != closed. They expire on `expires_at`
  (fallback: 30 days unseen). All sources now also expire past `expires_at`.
- Not added: We Work Remotely (couldn't confirm its RSS may be republished),
  Working Nomads (37 jobs, mostly time-zone-only locations), and boards with
  no public API (LinkedIn, Indeed, Glassdoor, Jobberman, MyJobMag...).

Matching. On-site jobs with no identifiable country ("Hybrid", "In-Office",
"NY office" -- 794 live) were 40 of a Nigeria profile's top 60. They are now
excluded when the user's country is known
(`20261213130000_match_exclude_unplaced_onsite.sql`). "AMER" now reads as
the Americas.

App:
- Today follows the brief's report structure: "Verified for you" (trust >= 70
  and confirmed eligible) and "Partially verified" (shown, flagged) sections;
  ineligible never shown. Cards add freshness ("New", "Posted 3d ago"),
  closing date, job type and source.
- Job Detail "Details" panel lists the brief's report fields, saying "Not
  disclosed" explicitly when a source doesn't give one.
- Tracker: deadline (carried from the posting) and follow-up date (default a
  week after applying, +3d/+1w/clear), a "Needs attention" list, CSV export
  (opens in Excel/Google Sheets; web downloads, native uses the share sheet).
- Market screen (`market_snapshot()` RPC): verified count, new in 24h,
  closing this week, by category, top hiring companies, top disclosed
  USD/GBP/EUR pay (not currency-converted), most-requested skills from the
  skills taxonomy.
- Web fix: the static web build pre-renders in Node, where AsyncStorage
  crashed on `window`; the Supabase client skips storage on the server.

Still not done from the brief: the 8am push digest (no push notification
infrastructure yet), and an LLM suitability score with written reasons
(matching stage 2, deferred since 2026-07-31).

## 2026-12-11 — Remote-hiring eligibility + job categories

Source: the "remote tech job search agent" brief (Nigerian job seekers,
Data / AI-ML / Software roles, "do not assume a position is available to
Nigerians simply because it is advertised as remote"). Built as a product
feature rather than an agent that browses the web on demand: the brief's
verification rules map onto the existing pipeline (trust score = credible
source, expire stage = still accepting applications, dedupe), and what was
missing was *where a remote job can hire*.

Why it matters: a read-only dry run over the live catalog found only 93 of
5,776 live remote jobs actually hire in Nigeria (worldwide, EMEA, Africa or
naming Nigeria); ~96% name the US, Canada, UK or another country. Only 12
of those 93 are in the three target categories. Before this, the matcher
treated `is_remote` as "open to everyone".

What was built:
- `packages/shared/src/lib/eligibility.ts`: regex heuristic, no LLM (runs
  on every job, every run). Signals in priority order: a restriction
  sentence in the description ("must be based in", "authorized to work
  in"...) > places in the location field > places in the title > worldwide
  words in the location > worldwide statements in the description > the
  source's own country field. Keeps the exact phrase it relied on as
  `eligibility_evidence`, shown to the user. Deliberately conservative:
  "unknown" when the posting says nothing, never a guess.
- `packages/shared/src/lib/geo.ts`: curated country/region/city/US-state
  dictionary (not all of ISO 3166 -- a missing country degrades to
  "unknown", never to a wrong exclusion). Built against the real location
  strings in the catalog ("Remote - US", "San Francisco, CA",
  "Remote - OR", "Northern America, LATAM, Europe, APAC"...).
- `packages/shared/src/lib/category.ts`: title -> ai_ml / data / software.
- Migration `20261211120000_remote_eligibility.sql`: jobs columns,
  `countries` table (seeded from geo.ts -- keep in sync),
  `profiles.country_code` maintained by trigger, and `match_jobs_for_user`
  now drops jobs restricted to other countries and on-site jobs abroad.
  "unknown" and not-yet-classified jobs stay in; the app labels them
  "Eligibility unconfirmed" (the brief's "partially verified").
- Pipeline: classify stage after dedupe; each run also backfills up to 2,000
  unclassified live jobs.
- App: eligibility line + category chips + "Confirmed eligible" toggle on
  Today; "Where They Hire" panel on Job Detail.

Known false-positive class left in: description-only "worldwide" reads of
loose phrasing ("you can do your best work from anywhere"). The evidence
quote is shown so the user can judge.

Not built from the brief: browsing LinkedIn/Indeed/Glassdoor/Jobberman etc.
(no public APIs; scraping breaches their terms). The fix for the thin
Nigeria-eligible supply is adding remote boards with public feeds and
explicit location restrictions -- next step.

## 2026-07-31 — Matching stage 2 (LLM re-rank) deferred; Build Order step 5 closed on stage 1

Spec section 4.3 describes matching as two stages: stage 1 (pgvector
retrieval, implemented and verified -- see below) and stage 2 (a batched
LLM call re-ranking the top 50 into a top 10-15 with match_score/why_text/
matched_skills/gap_skills). Stage 2 needs a populated skills taxonomy and a
skill-extraction pass over both jobs and profiles -- neither exists yet
(the `skills` and `job_skills` tables are still empty) -- which is a
genuinely separate scope of work, not a small addition on top of stage 1.
By explicit choice, stopping at stage 1 for Build Order step 5's
acceptance criterion ("match_jobs_for_user returns sensible top-15 for a
test profile" -- met, see verification below); stage 2 + the skills
taxonomy is deferred to its own pass.

## 2026-07-31 — match_jobs_for_user verified: sensible top-15, backlog embedded

One-off backfill (`npm run backfill-embeddings`) embedded all 13,385
previously-unembedded live jobs, 100% success rate across 68 rounds with
the fixed batch configuration -- zero failures logged.

Verified `match_jobs_for_user` against a real test profile (senior backend
engineer bio: Node.js/TypeScript/PostgreSQL/AWS, looking for senior/staff
remote backend roles): all 15 returned results were senior/mid backend
software engineering roles, similarity scores 0.907-0.929 and correctly
descending, every trust_score >=40 per the hard filter. Satisfies Build
Order step 5's stage-1 acceptance criterion.

Two non-blocking data-quality notes surfaced, not matching bugs:
- Several results have `country: null` -- some adapters (mostly Greenhouse
  boards) don't extract structured country data, only a free-text
  location. The country/remote filter already treats a missing country as
  permissive rather than wrongly excluding these, so it degrades
  correctly, but structured country extraction would improve filter
  precision later.
- Two near-identical listings appeared twice (Customer.io, Navan) --
  separate historical rows from different ingestion runs. The fuzzy
  (company, title, location) dedupe (spec section 4.1 step 3) only
  operates within a single run's fetch batch, not across the whole live
  catalog, so near-duplicates from different runs can both persist. Not
  addressed here -- flagging as a known gap for whenever ingestion
  dedupe is revisited.

Deviations from the master build prompt, and infra choices it left open.

## 2026-07-31 — ReliefWeb appname approved and live

Approved appname: `sperova-jobsearch-kly7` (ReliefWeb adjusted our
requested name to meet their naming standards). Wired in as the default in
`reliefweb.ts` (also settable via `RELIEFWEB_APPNAME`). Verified live:
1,137 jobs available, and the field mapping written speculatively before
approval (`fields.title`, `.body`, `.url_alias`, `.date.created`,
`.country[0].name`, `.source[0].name`) matched the real response exactly.
All 10 spec section 4.1 sources are now working.

## 2026-07-31 — embed-text Edge Function: real free-tier compute ceiling tied to payload size

Deploying `embed-text` (gte-small via Supabase.ai, spec section 4.4) surfaced
a genuine free-tier constraint: the Edge Function worker returns
`WORKER_RESOURCE_LIMIT` ("not having enough compute resources") once a
batch's total text volume gets big enough. Root-caused through direct
measurement (isolated scripts, bypassing the pipeline/tests entirely, to
separate "our code" from "the platform"):

- Tiny texts (single words) succeeded at any batch size tried, including 20.
- Realistic job-description-length texts (~2600 chars) succeeded at 3 per
  batch, failed at 5+.
- Shorter texts (~525 chars) succeeded at 11 per batch, failed at 12+.
- A deliberate 2s delay between batches made no difference at a batch size
  that otherwise failed -- ruling out a request-frequency/rate-limit
  explanation in favor of per-batch compute cost.
- The exact failure point isn't perfectly consistent between runs (shared,
  variable-capacity free-tier infrastructure, not a clean deterministic
  ceiling), so no single "safe number" is exact -- the fix targets a
  configuration with real margin below every failure point observed, not
  the maximum theoretically possible.

Fix: `MAX_DESCRIPTION_CHARS` (per-text input to embed-text) cut from 2000 to
500 -- title + the first ~500 chars of a description carries the core
semantic signal (role, seniority, core responsibilities) anyway.
`BATCH_SIZE` cut to 5. Verified: 100/100 real jobs embedded successfully
with this configuration in one run.

On top of the size fix, defense in depth:
1. Retries changed from 5 attempts with long exponential backoff (up to 8s)
   to 2 attempts with short backoff (300ms/600ms) -- long backoff didn't
   improve the success rate against a payload-size problem, so a long retry
   chain was pure wasted time, not resilience.
2. Embedding failures are **non-fatal** at the architecture level, mirroring
   the graceful-degradation treatment already given to source adapters and
   the scam classifier (spec section 9): `attachEmbeddings` catches a failed
   batch, logs it, and leaves those jobs' `embedding` null rather than
   crashing the whole pipeline run. The backfill-embed stage (added for the
   same reason trust-score backfill exists -- Adzuna/JSearch results rotate,
   not a stable catalog) picks up anything left unset on a later run.
3. The backfill stage's own per-run limit is capped at 40 rows -- it runs at
   the tail of *every* pipeline invocation, so a large limit there means
   every single run (including every test run) attempts to drain the whole
   backlog. For the one-off large backlog (13,600+ jobs with no embedding
   when this feature was added to an already-populated catalog),
   `services/ingestion/src/backfill-embeddings.ts` (`npm run
   backfill-embeddings`) loops with a larger batch until the backlog drains,
   meant to run manually once rather than inflate the steady-state limit.

## 2026-07-31 — Upsert crash: duplicate (source, source_job_id) in one batch

Production crash: `ON CONFLICT DO UPDATE command cannot affect row a second
time` (Postgres error 21000). An aggregator source (Adzuna/JSearch, which
return live search results that can overlap across pages) produced two
`NormalizedJob` entries with the same `(source, source_job_id)` but
different enough title/location that the fuzzy `(company, title, location)`
dedupe upstream (spec section 4.1 step 3) didn't treat them as duplicates --
that dedupe solves a different problem (collapsing the same role posted
across *different* sources) and was never guaranteed to enforce the DB's
actual unique-constraint key. Fixed with an explicit dedupe by
`(source, source_job_id)` in `upsertJobs`, independent of the fuzzy pass.
Regression test added.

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
