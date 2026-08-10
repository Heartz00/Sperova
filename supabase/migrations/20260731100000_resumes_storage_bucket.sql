-- Private bucket for uploaded resume files (spec section 5). Owner-only
-- read/write via RLS on storage.objects; files are never public.
insert into storage.buckets (id, name, public)
values ('resumes', 'resumes', false)
on conflict (id) do nothing;

-- Files are stored at <user_id>/<filename> -- the path's first segment is
-- the owning user's id, checked against auth.uid() on every operation.
create policy "resumes_bucket_select_own" on storage.objects
  for select using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "resumes_bucket_insert_own" on storage.objects
  for insert with check (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "resumes_bucket_delete_own" on storage.objects
  for delete using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);
