-- Member card photos: one small JPEG per member, cropped and resized in the browser (which also
-- drops EXIF data such as GPS). Private like the other buckets: read through short-lived signed URLs.
alter table public.profiles add column photo_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 1048576, '{image/jpeg}')
on conflict (id) do nothing;
