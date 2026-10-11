-- Removes the temporary custom profile picture test from migration 058.
-- The 'avatars' bucket and its objects are deleted through the Storage API,
-- not here — SQL deletes on storage tables are blocked.

drop policy if exists "Users can read their own avatar" on storage.objects;
drop policy if exists "Users can upload their own avatar" on storage.objects;
drop policy if exists "Users can replace their own avatar" on storage.objects;
drop policy if exists "Users can delete their own avatar" on storage.objects;

-- Anyone still pointing at an uploaded picture falls back to initials.
update public.profiles
set avatar_url = null
where avatar_url like '%/storage/v1/object/public/avatars/%';
