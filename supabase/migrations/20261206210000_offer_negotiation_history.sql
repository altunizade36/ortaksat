-- ---------------------------------------------------------------------------
-- PAZARLIK GEÇMİŞİ
-- Sorun: alıcı karşı teklifi kabul edince offer_buyer_action amount'u counter_amount ile EZİYOR;
-- ilk teklif tutarı ve ara adımlar kayboluyordu. Artık her adım offer_events'e yazılır
-- (yalnız sunucu tetikleyicisi yazar; istemci tabloya erişemez, okuma RPC ile ve yalnız taraflara).
-- ---------------------------------------------------------------------------
create table if not exists public.offer_events (
  id bigserial primary key,
  offer_id uuid not null references public.offers(id) on delete cascade,
  listing_id uuid not null,
  buyer_id uuid not null,
  seller_id uuid not null,
  kind text not null check (kind in ('offer', 'counter', 'accepted', 'rejected', 'withdrawn')),
  actor text not null check (actor in ('buyer', 'seller')),
  amount numeric,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists offer_events_pair_idx on public.offer_events (listing_id, buyer_id, created_at);
alter table public.offer_events enable row level security;
revoke all on public.offer_events from anon, authenticated;

create or replace function private.record_offer_event()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    insert into public.offer_events (offer_id, listing_id, buyer_id, seller_id, kind, actor, amount, note, created_at)
    values (new.id, new.listing_id, new.buyer_id, new.seller_id, 'offer', 'buyer', new.amount, new.note, new.created_at);
    return new;
  end if;
  if new.status is distinct from old.status then
    if new.status = 'countered' then
      insert into public.offer_events (offer_id, listing_id, buyer_id, seller_id, kind, actor, amount)
      values (new.id, new.listing_id, new.buyer_id, new.seller_id, 'counter', 'seller', new.counter_amount);
    elsif new.status = 'accepted' then
      insert into public.offer_events (offer_id, listing_id, buyer_id, seller_id, kind, actor, amount)
      values (new.id, new.listing_id, new.buyer_id, new.seller_id, 'accepted',
              case when old.status = 'countered' then 'buyer' else 'seller' end, new.amount);
    elsif new.status = 'rejected' then
      insert into public.offer_events (offer_id, listing_id, buyer_id, seller_id, kind, actor, amount)
      values (new.id, new.listing_id, new.buyer_id, new.seller_id, 'rejected',
              case when old.status = 'countered' then 'buyer' else 'seller' end,
              case when old.status = 'countered' then old.counter_amount else old.amount end);
    elsif new.status = 'withdrawn' then
      insert into public.offer_events (offer_id, listing_id, buyer_id, seller_id, kind, actor, amount)
      values (new.id, new.listing_id, new.buyer_id, new.seller_id, 'withdrawn', 'buyer', old.amount);
    end if;
  end if;
  return new;
end $$;
revoke all on function private.record_offer_event() from public, anon, authenticated;

drop trigger if exists zz_record_offer_event on public.offers;
create trigger zz_record_offer_event
  after insert or update of status on public.offers
  for each row execute function private.record_offer_event();

-- Geçmişe dönük doldurma (bir kez; tabloda kaydı olmayan teklifler için). Karşı teklif kabul
-- edilmiş eski kayıtlarda ilk tutar artık bilinmiyor → teklif adımı tutarsız yazılır.
insert into public.offer_events (offer_id, listing_id, buyer_id, seller_id, kind, actor, amount, note, created_at)
select o.id, o.listing_id, o.buyer_id, o.seller_id, 'offer', 'buyer',
       case when o.status = 'accepted' and o.counter_amount is not null then null else o.amount end, o.note, o.created_at
  from public.offers o
 where not exists (select 1 from public.offer_events e where e.offer_id = o.id);

insert into public.offer_events (offer_id, listing_id, buyer_id, seller_id, kind, actor, amount, created_at)
select o.id, o.listing_id, o.buyer_id, o.seller_id, 'counter', 'seller', o.counter_amount, coalesce(o.responded_at, o.created_at)
  from public.offers o
 where o.counter_amount is not null
   and not exists (select 1 from public.offer_events e where e.offer_id = o.id and e.kind = 'counter');

insert into public.offer_events (offer_id, listing_id, buyer_id, seller_id, kind, actor, amount, created_at)
select o.id, o.listing_id, o.buyer_id, o.seller_id, o.status,
       case when o.status = 'withdrawn' then 'buyer' when o.counter_amount is not null then 'buyer' else 'seller' end,
       o.amount, coalesce(o.responded_at, o.created_at) + interval '1 second'
  from public.offers o
 where o.status in ('accepted', 'rejected', 'withdrawn')
   and not exists (select 1 from public.offer_events e where e.offer_id = o.id and e.kind = o.status);

-- Okuma: aynı ilan + alıcı çiftinin tüm turları (alıcı yeniden teklif verdiyse onlar da), yalnız taraflar / yönetici.
create or replace function public.offer_negotiation_history(p_listing uuid, p_buyer uuid)
returns table (offer_id uuid, kind text, actor text, amount numeric, note text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.offers o
     where o.listing_id = p_listing and o.buyer_id = p_buyer
       and ((select auth.uid()) in (o.buyer_id, o.seller_id) or public.is_admin())
  ) then
    return;
  end if;
  return query
    select e.offer_id, e.kind, e.actor, e.amount, e.note, e.created_at
      from public.offer_events e
     where e.listing_id = p_listing and e.buyer_id = p_buyer
     order by e.created_at, e.id;
end $$;
revoke all on function public.offer_negotiation_history(uuid, uuid) from public, anon;
grant execute on function public.offer_negotiation_history(uuid, uuid) to authenticated;
