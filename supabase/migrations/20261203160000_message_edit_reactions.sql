-- Mesaj düzenleme (15 dk, yalnız gönderen) + emoji tepkileri.

-- 1) Düzenle ----------------------------------------------------------------------------------------------
alter table public.messages add column if not exists edited_at timestamptz;

create table if not exists private.message_edit_log (
  id bigserial primary key,
  message_id uuid not null,
  sender_id uuid not null,
  old_body text,
  new_body text,
  edited_at timestamptz not null default now()
);
revoke all on private.message_edit_log from public, anon, authenticated;

create or replace function public.edit_message(p_message_id uuid, p_body text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_msg public.messages;
  v_body text := left(btrim(coalesce(p_body, '')), 4000);
begin
  if v_uid is null then return 'auth'; end if;
  select * into v_msg from public.messages where id = p_message_id for update;
  if not found then return 'not_found'; end if;
  if v_msg.sender_id <> v_uid then return 'forbidden'; end if;
  if v_msg.deleted_at is not null then return 'deleted'; end if;
  if v_msg.created_at < now() - interval '15 minutes' then return 'expired'; end if;
  if v_body = '' and v_msg.attachment_url is null then return 'empty'; end if;
  if v_body = coalesce(v_msg.body, '') then return 'ok'; end if;
  if private.objectionable_text(v_body) then return 'objectionable'; end if;
  insert into private.message_edit_log (message_id, sender_id, old_body, new_body) values (v_msg.id, v_uid, v_msg.body, v_body);
  update public.messages set body = v_body, edited_at = now() where id = p_message_id;
  return 'ok';
end;
$$;
revoke all on function public.edit_message(uuid, text) from public, anon;
grant execute on function public.edit_message(uuid, text) to authenticated;

-- 2) Tepkiler ---------------------------------------------------------------------------------------------
create table if not exists public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  emoji text not null check (emoji in ('👍','❤️','😂','😮','🙏','👏')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index if not exists message_reactions_conversation_idx on public.message_reactions (conversation_id);
alter table public.message_reactions enable row level security;

-- conversation_id mesajdan zorla alınır (istemci başka sohbet yazamasın).
create or replace function private.guard_message_reaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare v_conv uuid;
begin
  select conversation_id into v_conv from public.messages where id = new.message_id and deleted_at is null;
  if v_conv is null then raise exception 'message not found' using errcode = '23503'; end if;
  new.conversation_id := v_conv;
  new.user_id := auth.uid();
  new.created_at := now();
  return new;
end;
$$;
drop trigger if exists guard_message_reaction on public.message_reactions;
create trigger guard_message_reaction before insert or update on public.message_reactions
  for each row execute function private.guard_message_reaction();

drop policy if exists "participants read reactions" on public.message_reactions;
create policy "participants read reactions" on public.message_reactions for select
  using (exists (select 1 from public.conversations c where c.id = conversation_id and (select auth.uid()) = any (c.participant_ids)));
drop policy if exists "participants add own reaction" on public.message_reactions;
create policy "participants add own reaction" on public.message_reactions for insert
  with check (user_id = (select auth.uid()) and exists (select 1 from public.conversations c where c.id = conversation_id and (select auth.uid()) = any (c.participant_ids)));
drop policy if exists "own reaction update" on public.message_reactions;
create policy "own reaction update" on public.message_reactions for update
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own reaction delete" on public.message_reactions;
create policy "own reaction delete" on public.message_reactions for delete
  using (user_id = (select auth.uid()));
revoke all on public.message_reactions from anon;
grant select, insert, update, delete on public.message_reactions to authenticated;

alter table public.message_reactions replica identity full;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'message_reactions') then
    alter publication supabase_realtime add table public.message_reactions;
  end if;
end $$;
