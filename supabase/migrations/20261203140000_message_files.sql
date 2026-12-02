-- Sohbette belge (PDF) gönderme: ayrı "message-files" deposu (ilan görselleri deposunun izin verdiği türleri
-- genişletmemek için). Yol: <gönderen>/<uuid>.<uzantı>; yalnız sahibi yükler/siler. Ek doğrulaması iki depoyu da kabul eder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('message-files', 'message-files', true, 10485760, array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "users upload own message files" on storage.objects;
create policy "users upload own message files" on storage.objects for insert to authenticated
  with check (bucket_id = 'message-files' and (select auth.uid())::text = (storage.foldername(name))[1]);
drop policy if exists "users delete own message files" on storage.objects;
create policy "users delete own message files" on storage.objects for delete to authenticated
  using (bucket_id = 'message-files' and (select auth.uid())::text = (storage.foldername(name))[1]);

create or replace function private.guard_message_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_conv public.conversations;
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  new.created_at := now();
  new.read := false;
  new.deleted_at := null;
  select * into v_conv from public.conversations where id = new.conversation_id;
  if not found then raise exception 'conversation not found' using errcode = '23503'; end if;
  if v_conv.status <> 'open' then raise exception 'conversation closed' using errcode = '42501'; end if;
  if new.receiver_id = new.sender_id
     or not (new.receiver_id = any (v_conv.participant_ids))
     or not (new.sender_id = any (v_conv.participant_ids)) then
    raise exception 'receiver is not a participant' using errcode = '42501';
  end if;
  new.listing_id := v_conv.listing_id;
  new.body := left(coalesce(new.body, ''), 4000);
  new.attachment_name := left(new.attachment_name, 160);
  if btrim(new.body) = '' and new.attachment_url is null then
    raise exception 'empty message' using errcode = '23514';
  end if;
  if new.attachment_url is not null and not (
       new.attachment_url like 'https://%'
       and (position('/storage/v1/object/public/listing-images/' || new.sender_id::text || '/' in new.attachment_url) > 0
            or position('/storage/v1/object/public/message-files/' || new.sender_id::text || '/' in new.attachment_url) > 0)) then
    raise exception 'attachment must be an uploaded file' using errcode = '23514';
  end if;
  return new;
end
$$;
