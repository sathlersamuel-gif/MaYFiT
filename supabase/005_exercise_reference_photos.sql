-- Private reference photos. No workout, profile, or existing photo data is modified.
begin;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exercise-reference-photos', 'exercise-reference-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists "exercise reference own read" on storage.objects;
create policy "exercise reference own read" on storage.objects for select to authenticated
using (bucket_id = 'exercise-reference-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "exercise reference own insert" on storage.objects;
create policy "exercise reference own insert" on storage.objects for insert to authenticated
with check (bucket_id = 'exercise-reference-photos' and (storage.foldername(name))[1] = (select auth.uid())::text and array_length(storage.foldername(name), 1) = 1);

drop policy if exists "exercise reference own update" on storage.objects;
create policy "exercise reference own update" on storage.objects for update to authenticated
using (bucket_id = 'exercise-reference-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'exercise-reference-photos' and (storage.foldername(name))[1] = (select auth.uid())::text and array_length(storage.foldername(name), 1) = 1);

drop policy if exists "exercise reference own delete" on storage.objects;
create policy "exercise reference own delete" on storage.objects for delete to authenticated
using (bucket_id = 'exercise-reference-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
commit;
