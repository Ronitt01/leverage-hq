-- Private buckets. All reads/writes go through server actions (permission-checked) using the
-- service role and short-lived signed URLs, so no storage.objects policies are granted to members.
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', false, 26214400), ('attachments', 'attachments', false, 26214400)
on conflict (id) do nothing;
