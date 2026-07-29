# Sperova

Mobile-first job discovery and career-readiness platform for job seekers in the USA, Nigeria, and India. See the full spec in the original build prompt (kept out of the repo; ask in-session if you need it re-pasted) and `docs/DECISIONS.md` for where the implementation deviates from or clarifies it.

## Status

Build Order step 1–2 in progress: monorepo scaffold, schema migrations, and Row-Level Security. No application code yet.

## Layout

```
apps/mobile/         Expo app (not yet scaffolded)
packages/shared/      Types + scoring logic shared by app and pipeline
services/ingestion/   Job-source adapters + pipeline (not yet built)
supabase/
  migrations/         Numbered SQL migrations, RLS enabled per-table
  functions/          Deno Edge Functions (not yet built)
  tests/              RLS proof tests (vitest + @supabase/supabase-js)
.github/workflows/    Ingestion cron (not yet built)
docs/                 Decisions log
```

## Setup

```sh
npm install
cp supabase/.env.example supabase/.env   # fill in from the Supabase dashboard
npm run migrate                          # applies supabase/migrations/*.sql
cd supabase/tests && npm test            # RLS proof
```

`supabase/.env` is gitignored — never commit it.
