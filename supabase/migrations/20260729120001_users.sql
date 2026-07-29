-- Core identity: public.users mirrors auth.users so other tables can FK to it
-- without exposing auth.users directly, and so we can carry app-specific columns.

create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  country text,
  locale text,
  created_at timestamptz not null default now(),
  last_active_at timestamptz not null default now()
);

alter table public.users enable row level security;

create policy "users_select_own" on public.users
  for select using (auth.uid() = id);

create policy "users_update_own" on public.users
  for update using (auth.uid() = id) with check (auth.uid() = id);

create policy "users_delete_own" on public.users
  for delete using (auth.uid() = id);

-- No insert policy: rows are provisioned only by the trigger below (SECURITY DEFINER,
-- runs as the function owner and bypasses RLS), never inserted directly by a client.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
