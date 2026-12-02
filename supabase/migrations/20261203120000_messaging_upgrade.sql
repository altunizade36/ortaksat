-- Mesajlaşma güçlendirme (2026-12-03)
--  1) Yanıtla: messages.reply_to_id (aynı sohbetteki bir mesaja; başka sohbete işaret ederse sessizce düşer)
--  2) Gönderileni geri al: unsend_message() — yalnız gönderen, 15 dk içinde. Metin/ek herkesten kalkar,
--     denetim için özgün içerik private.message_unsend_log'a yazılır (yalnız yönetim/servis okur).
--  3) Sohbet tercihleri sunucuda: conversation_prefs (sabitle / arşiv / sessiz). Önceden yalnız tarayıcının
--     localStorage'ındaydı → cihazlar arası kayboluyordu, uygulamada hiç yoktu.
--     Sessize alınan sohbet için notify_on_message bildirim YAZMAZ (push + e-posta da bildirimden türediği için
--     hepsi susar); okunmamış mesaj sayacı gelen kutusunda yine görünür.

-- 1) Yanıtla ---------------------------------------------------------------------------------------------
alter table public.messages add column if not exists reply_to_id uuid references public.messages(id) on delete set null;
grant insert (reply_to_id) on public.messages to authenticated;

create schema if not exists private;
create or replace function private.guard_message_reply()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.reply_to_id is not null and not exists (
    select 1 from public.messages m where m.id = new.reply_to_id and m.conversation_id = new.conversation_id
  ) then
    new.reply_to_id := null;
  end if;
  return new;
end;
$$;

drop trigger if exists b_guard_message_reply on public.messages;
create trigger b_guard_message_reply before insert on public.messages
  for each row execute function private.guard_message_reply();
drop function if exists public.guard_message_reply();

-- 2) Geri al -----------------------------------------------------------------------------------------------
create schema if not exists private;
create table if not exists private.message_unsend_log (
  id bigserial primary key,
  message_id uuid not null,
  conversation_id uuid,
  sender_id uuid not null,
  receiver_id uuid,
  body text,
  attachment_url text,
  attachment_type text,
  attachment_name text,
  sent_at timestamptz,
  unsent_at timestamptz not null default now()
);
revoke all on private.message_unsend_log from public, anon, authenticated;

create or replace function public.unsend_message(p_message_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_msg public.messages;
  v_name text;
begin
  if v_uid is null then return 'auth'; end if;
  select * into v_msg from public.messages where id = p_message_id for update;
  if not found then return 'not_found'; end if;
  if v_msg.sender_id <> v_uid then return 'forbidden'; end if;
  if v_msg.deleted_at is not null then return 'ok'; end if;
  if v_msg.created_at < now() - interval '15 minutes' then return 'expired'; end if;

  insert into private.message_unsend_log (message_id, conversation_id, sender_id, receiver_id, body, attachment_url, attachment_type, attachment_name, sent_at)
  values (v_msg.id, v_msg.conversation_id, v_msg.sender_id, v_msg.receiver_id, v_msg.body, v_msg.attachment_url, v_msg.attachment_type, v_msg.attachment_name, v_msg.created_at);

  update public.messages
     set body = '', attachment_url = null, attachment_type = null, attachment_name = null, deleted_at = now()
   where id = p_message_id;

  -- Alıcının okunmamış bildirim önizlemesinde silinen metin kalmasın.
  select nullif(btrim(full_name), '') into v_name from public.profiles where id = v_msg.sender_id;
  update public.notifications
     set body = coalesce(v_name, 'Bir kullanıcı') || ': Bu mesaj geri alındı'
   where user_id = v_msg.receiver_id and type = 'message' and read = false
     and metadata ->> 'conversationId' = v_msg.conversation_id::text
     and coalesce(nullif(metadata ->> 'count', '')::int, 1) = 1;
  return 'ok';
end;
$$;
revoke all on function public.unsend_message(uuid) from public, anon;
grant execute on function public.unsend_message(uuid) to authenticated;

-- 3) Sohbet tercihleri ------------------------------------------------------------------------------------
create table if not exists public.conversation_prefs (
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  pinned boolean not null default false,
  archived boolean not null default false,
  muted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, conversation_id)
);
create index if not exists conversation_prefs_conversation_idx on public.conversation_prefs (conversation_id);
alter table public.conversation_prefs enable row level security;

drop policy if exists "own conversation prefs read" on public.conversation_prefs;
create policy "own conversation prefs read" on public.conversation_prefs for select
  using (user_id = (select auth.uid()));
drop policy if exists "own conversation prefs insert" on public.conversation_prefs;
create policy "own conversation prefs insert" on public.conversation_prefs for insert
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.conversations c where c.id = conversation_id and (select auth.uid()) = any (c.participant_ids))
  );
drop policy if exists "own conversation prefs update" on public.conversation_prefs;
create policy "own conversation prefs update" on public.conversation_prefs for update
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own conversation prefs delete" on public.conversation_prefs;
create policy "own conversation prefs delete" on public.conversation_prefs for delete
  using (user_id = (select auth.uid()));

revoke all on public.conversation_prefs from anon;
grant select, insert, update, delete on public.conversation_prefs to authenticated;

-- Sessize alınmış sohbette bildirim yazma (geri kalan gövde aynen korunur).
-- DİKKAT: tetikleyici private.notify_on_message'ı çağırır (public'te aynı adlı işlev YOK; varsa kaldırılır).
drop function if exists public.notify_on_message();
create or replace function private.notify_on_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_name text; v_preview text; v_count int := 1; v_prev int;
begin
  if new.receiver_id is null or new.receiver_id = new.sender_id then return new; end if;
  if exists (select 1 from public.conversation_prefs p
             where p.user_id = new.receiver_id and p.conversation_id = new.conversation_id and p.muted) then
    return new;
  end if;
  select nullif(btrim(full_name), '') into v_name from public.profiles where id = new.sender_id;
  v_preview := case when btrim(coalesce(new.body, '')) <> '' then left(new.body, 140)
                    when new.attachment_type = 'file' then '📎 ' || coalesce(new.attachment_name, 'Dosya')
                    else '📷 Görsel' end;
  begin
    select coalesce(sum(coalesce(nullif(metadata ->> 'count', '')::int, 1)), 0) into v_prev
      from public.notifications
      where user_id = new.receiver_id and type = 'message' and read = false
        and metadata ->> 'conversationId' = new.conversation_id::text;
    if v_prev > 0 then
      v_count := v_prev + 1;
      update public.notifications set read = true
        where user_id = new.receiver_id and type = 'message' and read = false
          and metadata ->> 'conversationId' = new.conversation_id::text;
    end if;
    insert into public.notifications (user_id, type, title, body, metadata)
    values (new.receiver_id, 'message',
            case when v_count > 1 then v_count || ' yeni mesaj' else 'Yeni mesaj' end,
            coalesce(v_name, 'Bir kullanıcı') || ': ' || v_preview,
            jsonb_build_object('conversationId', new.conversation_id, 'listingId', new.listing_id, 'count', v_count));
  exception when others then
    null; -- bildirim yazılamasa da mesaj kaydı korunur
  end;
  return new;
end;
$$;
