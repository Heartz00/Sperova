# services/ingestion

Fetch → normalize → dedupe → upsert → expire pipeline (spec §4.1). Trust-scoring and
embedding stages are stubbed (`trust_score`/`embedding` land `null`) until the Build
Order steps that own them.

- `src/pipeline.ts` — orchestrator, proven end-to-end in `src/pipeline.test.ts` against
  a fake adapter (real adapters aren't wired in yet)
- `src/stages/` — dedupe, upsert, expire
- `src/adapters/registry.ts` — empty; adapters land here once built
- `src/adapters/company-seeds.json` — verified Greenhouse/Lever/Ashby/Workable board
  tokens for those adapters to iterate over

## Running

```sh
npm run --workspace services/ingestion run          # all registered adapters
INGEST_TIER=hourly npm run --workspace services/ingestion run   # one cadence tier
npm run --workspace services/ingestion test
```

Needs `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` — reused from `supabase/.env`
locally, from GitHub Actions secrets in CI (`.github/workflows/ingest.yml`).
