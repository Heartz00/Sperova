-- Extensions needed by the schema. pgcrypto for gen_random_uuid(), vector (pgvector)
-- for profile/job embeddings. pg_cron (nightly matching) is enabled later, when the
-- matching engine job is built (spec section 4.3) -- not needed for the schema itself.

create extension if not exists pgcrypto;
create extension if not exists vector;
