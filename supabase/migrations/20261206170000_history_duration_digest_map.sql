-- 2026-12-06 — KALAN ÖZELLİKLER (hepsi sunucu kökenli gerçek kayıt; geçmişe dönük veri ÜRETİLMEZ):
--  A) İlan güncelleme geçmişi       listing_change_log + listing_change_history(p_listing)
--  B) Ortaklık pazarlık/şart geçmişi partnership_terms_log + partnership_terms_history(p_id)
--  C) Ortaklık süresi + uzatma       partnerships.ends_at + set_partnership_end(...) + gece görevi
--  D) İl haritası                    public_province_counts()
--  E) Haftalık özet                  private.send_weekly_digests() (uygulama içi bildirim; e-posta kotası harcanmaz)

-- ---------------------------------------------------------------------------
-- A) İLAN GÜNCELLEME GEÇMİŞİ
-- ---------------------------------------------------------------------------
create table if not exists public.listing_change_log (
  id bigserial primary key,
  listing_id uuid not null references public.listings(id) on delete cascade,
  kind text not null,              -- title | description | photos | stock | commission | location | status
  detail jsonb not null default '{}'::jsonb,
  changed_at timestamptz not null default now()
);
create index if not exists listing_change_log_listing on public.listing_change_log (listing_id, changed_at desc);
alter table public.listing_change_log enable row level security;
revoke all on public.listing_change_log from anon, authenticated;

-- Aynı türden art arda düzenleme (10 dk içinde) tek satırda birleşir → "başlık 6 kez değişti" gürültüsü olmaz.
create or replace function private.log_listing_change(p_listing uuid, p_kind text, p_detail jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_old jsonb;
begin
  select id, detail into v_id, v_old from public.listing_change_log
   where listing_id = p_listing and kind = p_kind and changed_at > now() - interval '10 minutes'
   order by changed_at desc limit 1;
  if v_id is not null then
    -- İlk "eski" değer korunur, "yeni" güncellenir.
    update public.listing_change_log
       set detail = case when v_old ? 'from' then p_detail || jsonb_build_object('from', v_old -> 'from') else p_detail end,
           changed_at = now()
     where id = v_id;
  else
    insert into public.listing_change_log (listing_id, kind, detail) values (p_listing, p_kind, p_detail);
  end if;
end; $$;
revoke execute on function private.log_listing_change(uuid, text, jsonb) from public, anon, authenticated;

create or replace function private.record_listing_changes()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_old_photos int := coalesce(array_length(old.ad_assets, 1), 0); v_new_photos int := coalesce(array_length(new.ad_assets, 1), 0);
begin
  -- Taslak / inceleme aşamasındaki düzenlemeler geçmiş değildir; yalnız yayına girmiş ilan.
  if old.status::text not in ('active', 'paused', 'sold') and new.status::text not in ('active', 'paused', 'sold') then return new; end if;
  if new.deleted_at is not null then return new; end if;
  if new.title is distinct from old.title then
    perform private.log_listing_change(new.id, 'title', jsonb_build_object('from', left(coalesce(old.title, ''), 90), 'to', left(coalesce(new.title, ''), 90)));
  end if;
  if new.description is distinct from old.description then
    perform private.log_listing_change(new.id, 'description', '{}'::jsonb);
  end if;
  if v_new_photos <> v_old_photos or new.cover_image_url is distinct from old.cover_image_url then
    perform private.log_listing_change(new.id, 'photos', jsonb_build_object('from', v_old_photos, 'to', v_new_photos));
  end if;
  if new.stock_count is distinct from old.stock_count then
    perform private.log_listing_change(new.id, 'stock', jsonb_build_object('from', old.stock_count, 'to', new.stock_count));
  end if;
  if new.commission_type is distinct from old.commission_type or new.commission_value is distinct from old.commission_value then
    perform private.log_listing_change(new.id, 'commission', jsonb_build_object(
      'from', jsonb_build_object('type', old.commission_type, 'value', old.commission_value),
      'to', jsonb_build_object('type', new.commission_type, 'value', new.commission_value)));
  end if;
  if new.location is distinct from old.location then
    perform private.log_listing_change(new.id, 'location', jsonb_build_object('from', left(coalesce(old.location, ''), 80), 'to', left(coalesce(new.location, ''), 80)));
  end if;
  if new.status is distinct from old.status and new.status::text in ('active', 'paused', 'sold') then
    insert into public.listing_change_log (listing_id, kind, detail)
    values (new.id, 'status', jsonb_build_object('from', old.status::text, 'to', new.status::text));
  end if;
  return new;
exception when others then
  return new; -- geçmiş kaydı ilan güncellemesini ASLA bozmaz
end; $$;

drop trigger if exists trg_record_listing_changes on public.listings;
create trigger trg_record_listing_changes
  after update on public.listings
  for each row execute function private.record_listing_changes();

-- Okuma: yayındaki ilan herkese, diğerleri yalnız sahibine. Fiyat değişiklikleri mevcut tablodan birleştirilir.
create or replace function public.listing_change_history(p_listing uuid)
returns table (kind text, detail jsonb, changed_at timestamptz)
language sql stable security definer set search_path = public as $$
  with l as (
    select id, created_at from public.listings
     where id = p_listing and deleted_at is null
       and (status::text in ('active', 'sold') or owner_id = (select auth.uid()))
  )
  select * from (
    select c.kind, c.detail, c.changed_at from public.listing_change_log c join l on l.id = c.listing_id
    union all
    select 'price', jsonb_build_object('from', h.old_price, 'to', h.new_price), h.changed_at
      from public.listing_price_history h join l on l.id = h.listing_id
    union all
    select 'created', '{}'::jsonb, l.created_at from l
  ) x
  order by changed_at desc
  limit 40;
$$;
revoke all on function public.listing_change_history(uuid) from public;
grant execute on function public.listing_change_history(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- C) ORTAKLIK SÜRESİ (B'den önce: sütun B tetikleyicisinde kullanılır)
-- ---------------------------------------------------------------------------
alter table public.partnerships add column if not exists ends_at timestamptz;
alter table public.partnerships add column if not exists end_warned_at timestamptz;
create index if not exists partnerships_ends_at on public.partnerships (ends_at) where ends_at is not null and status = 'active';

-- ends_at YALNIZ set_partnership_end ile (ya da sunucu işi / yönetici) değişir; ortak kendi süresini uzatamaz.
create or replace function private.guard_partnership_end()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.ends_at is distinct from old.ends_at or new.end_warned_at is distinct from old.end_warned_at)
     and auth.uid() is not null
     and coalesce(current_setting('app.trusted_end', true), '') <> '1'
     and not public.is_admin() then
    raise exception 'Ortaklık süresi yalnız süre ayarından değiştirilebilir.' using errcode = '42501';
  end if;
  return new;
end; $$;
drop trigger if exists b_guard_partnership_end on public.partnerships;
create trigger b_guard_partnership_end before update on public.partnerships
  for each row execute function private.guard_partnership_end();

-- p_mode: 'set' (bugünden itibaren p_days gün) | 'extend' (mevcut bitişe +p_days; bitiş yoksa bugünden) | 'clear' (süresiz)
create or replace function public.set_partnership_end(p_partnership uuid, p_mode text, p_days integer default null)
returns json language plpgsql security definer set search_path = public as $$
declare p public.partnerships; v_owner uuid; v_title text; v_end timestamptz;
begin
  if auth.uid() is null then raise exception 'not authorized' using errcode = '42501'; end if;
  select * into p from public.partnerships where id = p_partnership and deleted_at is null;
  if p.id is null then return json_build_object('ok', false, 'error', 'not_found'); end if;
  select owner_id, title into v_owner, v_title from public.listings where id = p.listing_id;
  if v_owner is distinct from auth.uid() and not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p.status::text not in ('active', 'pending') then return json_build_object('ok', false, 'error', 'status'); end if;
  if p_mode not in ('set', 'extend', 'clear') then return json_build_object('ok', false, 'error', 'mode'); end if;
  if p_mode <> 'clear' and (p_days is null or p_days < 1 or p_days > 365) then return json_build_object('ok', false, 'error', 'days'); end if;
  v_end := case p_mode
    when 'clear' then null
    when 'set' then (date_trunc('day', now() at time zone 'Europe/Istanbul') + make_interval(days => p_days + 1) - interval '1 second') at time zone 'Europe/Istanbul'
    else greatest(coalesce(p.ends_at, now()), now()) + make_interval(days => p_days) end;
  perform set_config('app.trusted_end', '1', true);
  update public.partnerships set ends_at = v_end, end_warned_at = null where id = p.id;
  perform set_config('app.trusted_end', '', true);
  insert into public.notifications (user_id, type, title, body, metadata)
  values (p.partner_id, 'application',
          case when v_end is null then 'Ortaklık süresi kaldırıldı' when p_mode = 'extend' then 'Ortaklık süresi uzatıldı' else 'Ortaklık süresi belirlendi' end,
          left(coalesce(v_title, 'İlan'), 80) || case when v_end is null then ' ortaklığı artık süresiz.'
            else ' ortaklığı ' || to_char(v_end at time zone 'Europe/Istanbul', 'DD.MM.YYYY') || ' tarihine kadar geçerli.' end,
          jsonb_build_object('listingId', p.listing_id, 'partnershipId', p.id));
  return json_build_object('ok', true, 'ends_at', v_end);
end; $$;
revoke all on function public.set_partnership_end(uuid, text, integer) from public, anon;
grant execute on function public.set_partnership_end(uuid, text, integer) to authenticated;

-- Gece görevi: süresi dolan aktif ortaklık "tamamlandı" olur; 3 gün kala iki tarafa bir kez hatırlatma.
create or replace function private.process_partnership_ends()
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  perform set_config('app.trusted_end', '1', true);
  for r in
    select p.id, p.partner_id, p.listing_id, p.ends_at, l.owner_id, l.title
      from public.partnerships p join public.listings l on l.id = p.listing_id
     where p.status = 'active' and p.deleted_at is null and p.ends_at is not null
       and p.end_warned_at is null and p.ends_at > now() and p.ends_at < now() + interval '3 days'
  loop
    update public.partnerships set end_warned_at = now() where id = r.id;
    insert into public.notifications (user_id, type, title, body, metadata) values
      (r.partner_id, 'application', 'Ortaklık süresi bitiyor', left(coalesce(r.title, 'İlan'), 80) || ' ortaklığın ' || to_char(r.ends_at at time zone 'Europe/Istanbul', 'DD.MM.YYYY') || ' tarihinde bitiyor. Uzatma için satıcıyla konuşabilirsin.', jsonb_build_object('listingId', r.listing_id, 'partnershipId', r.id)),
      (r.owner_id, 'application', 'Ortaklık süresi bitiyor', left(coalesce(r.title, 'İlan'), 80) || ' ortaklığının süresi ' || to_char(r.ends_at at time zone 'Europe/Istanbul', 'DD.MM.YYYY') || ' tarihinde doluyor. İstersen ortaklık sayfasından uzatabilirsin.', jsonb_build_object('listingId', r.listing_id, 'partnershipId', r.id));
  end loop;
  for r in
    select p.id, p.partner_id, p.listing_id, l.owner_id, l.title
      from public.partnerships p join public.listings l on l.id = p.listing_id
     where p.status = 'active' and p.deleted_at is null and p.ends_at is not null and p.ends_at <= now()
  loop
    update public.partnerships set status = 'completed' where id = r.id;
    insert into public.notifications (user_id, type, title, body, metadata) values
      (r.partner_id, 'application', 'Ortaklık süresi doldu', left(coalesce(r.title, 'İlan'), 80) || ' ortaklığı süresi dolduğu için tamamlandı. Önceki satışların ve kazançların kayıtlı kalır.', jsonb_build_object('listingId', r.listing_id, 'partnershipId', r.id)),
      (r.owner_id, 'application', 'Ortaklık süresi doldu', left(coalesce(r.title, 'İlan'), 80) || ' ortaklığı süresi dolduğu için tamamlandı.', jsonb_build_object('listingId', r.listing_id, 'partnershipId', r.id));
  end loop;
  perform set_config('app.trusted_end', '', true);
end; $$;
revoke execute on function private.process_partnership_ends() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- B) ORTAKLIK PAZARLIK / ŞART GEÇMİŞİ
-- ---------------------------------------------------------------------------
create table if not exists public.partnership_terms_log (
  id bigserial primary key,
  partnership_id uuid not null references public.partnerships(id) on delete cascade,
  actor_id uuid,
  kind text not null,   -- applied | approved | rejected | ended | override | end_date | reopened
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists partnership_terms_log_p on public.partnership_terms_log (partnership_id, created_at desc);
alter table public.partnership_terms_log enable row level security;
revoke all on public.partnership_terms_log from anon, authenticated;

create or replace function private.record_partnership_terms()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    insert into public.partnership_terms_log (partnership_id, actor_id, kind, detail)
    values (new.id, v_uid, 'applied', jsonb_build_object(
      'proposed', new.proposed_commission_value,
      'type', new.agreed_commission_type, 'value', new.agreed_commission_value,
      'tiers', coalesce(jsonb_array_length(case when jsonb_typeof(new.agreed_commission_tiers) = 'array' then new.agreed_commission_tiers end), 0),
      'bonus', new.agreed_bonus_amount, 'bonusQuota', new.agreed_bonus_quota));
    return new;
  end if;
  if new.status is distinct from old.status then
    insert into public.partnership_terms_log (partnership_id, actor_id, kind, detail)
    values (new.id, v_uid,
      case when new.status::text = 'active' and old.status::text = 'pending' then 'approved'
           when new.status::text = 'rejected' then 'rejected'
           when new.status::text in ('pending', 'active') then 'reopened'
           else 'ended' end,
      jsonb_build_object('from', old.status::text, 'to', new.status::text,
        'proposed', new.proposed_commission_value,
        'overrideType', new.commission_override_type, 'overrideValue', new.commission_override_value,
        'type', new.agreed_commission_type, 'value', new.agreed_commission_value,
        'reason', left(coalesce(new.rejection_reason, ''), 200)));
  end if;
  if new.commission_override_type is distinct from old.commission_override_type
     or new.commission_override_value is distinct from old.commission_override_value then
    insert into public.partnership_terms_log (partnership_id, actor_id, kind, detail)
    values (new.id, v_uid, 'override', jsonb_build_object(
      'from', jsonb_build_object('type', old.commission_override_type, 'value', old.commission_override_value),
      'to', jsonb_build_object('type', new.commission_override_type, 'value', new.commission_override_value),
      'base', jsonb_build_object('type', new.agreed_commission_type, 'value', new.agreed_commission_value)));
  end if;
  if new.ends_at is distinct from old.ends_at then
    insert into public.partnership_terms_log (partnership_id, actor_id, kind, detail)
    values (new.id, v_uid, 'end_date', jsonb_build_object('from', old.ends_at, 'to', new.ends_at));
  end if;
  return new;
exception when others then
  return new; -- geçmiş kaydı ortaklık işlemini ASLA bozmaz
end; $$;

drop trigger if exists zy_record_partnership_terms on public.partnerships;
create trigger zy_record_partnership_terms
  after insert or update on public.partnerships
  for each row execute function private.record_partnership_terms();

-- Okuma: yalnız ortaklığın iki tarafı ve personel.
create or replace function public.partnership_terms_history(p_partnership uuid)
returns table (kind text, detail jsonb, created_at timestamptz, actor text)
language sql stable security definer set search_path = public as $$
  select t.kind, t.detail, t.created_at,
         case when t.actor_id is null then 'system'
              when t.actor_id = p.partner_id then 'partner'
              when t.actor_id = l.owner_id then 'seller'
              else 'staff' end
    from public.partnership_terms_log t
    join public.partnerships p on p.id = t.partnership_id
    join public.listings l on l.id = p.listing_id
   where t.partnership_id = p_partnership
     and ((select auth.uid()) in (p.partner_id, l.owner_id) or public.is_admin())
   order by t.created_at desc
   limit 60;
$$;
revoke all on function public.partnership_terms_history(uuid) from public, anon;
grant execute on function public.partnership_terms_history(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- D) İL HARİTASI: yayındaki ilanların il bazında sayısı (plaka kodu = province_id)
-- ---------------------------------------------------------------------------
create or replace function public.public_province_counts()
returns table (province_id integer, listings bigint, partner_open bigint)
language sql stable security definer set search_path = public as $$
  select l.province_id, count(*), count(*) filter (where l.partnership_mode::text <> 'none')
    from public.listings l
   where l.status = 'active' and l.deleted_at is null and coalesce(l.demo, false) = false and l.province_id between 1 and 81
   group by l.province_id;
$$;
revoke all on function public.public_province_counts() from public;
grant execute on function public.public_province_counts() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- E) HAFTALIK ÖZET (Pazartesi 09:00 TSİ): yalnız o hafta HAREKETİ olan ve kapatmamış kullanıcıya uygulama içi bildirim.
--    Tür 'system' → e-posta tetikleyicisi göndermez (Resend kotası korunur). Tercih: preferences.weeklyDigest = false kapatır.
-- ---------------------------------------------------------------------------
create or replace function private.send_weekly_digests()
returns integer language plpgsql security definer set search_path = public as $$
declare r record; v_n integer := 0; parts text[];
begin
  for r in
    with u as (
      select p.id from public.profiles p
       where p.status::text = 'active' and coalesce(p.preferences ->> 'weeklyDigest', 'true') <> 'false'
    )
    select u.id,
      (select count(*) from public.listing_views v join public.listings l on l.id = v.listing_id
         where l.owner_id = u.id and v.viewed_on >= current_date - 7) as views,
      (select count(*) from public.messages m where m.receiver_id = u.id and m.created_at > now() - interval '7 days' and m.deleted_at is null) as msgs,
      (select count(*) from public.partnerships pp join public.listings l on l.id = pp.listing_id
         where l.owner_id = u.id and pp.created_at > now() - interval '7 days') as apps,
      (select count(*) from public.leads ld join public.partnerships pp on pp.id = ld.partnership_id
         where pp.partner_id = u.id and ld.created_at > now() - interval '7 days') as leads,
      (select count(*) from public.listings l where l.owner_id = u.id and l.status = 'active' and l.deleted_at is null) as active_listings
    from u
  loop
    if r.views + r.msgs + r.apps + r.leads = 0 then continue; end if;
    parts := array[]::text[];
    if r.views > 0 then parts := parts || (r.views || ' ilan görüntülenmesi'); end if;
    if r.msgs > 0 then parts := parts || (r.msgs || ' yeni mesaj'); end if;
    if r.apps > 0 then parts := parts || (r.apps || ' ortaklık başvurusu'); end if;
    if r.leads > 0 then parts := parts || (r.leads || ' müşteri talebi'); end if;
    insert into public.notifications (user_id, type, title, body, metadata)
    values (r.id, 'system', 'Haftalık özetin', 'Son 7 günde: ' || array_to_string(parts, ' · ') || '.',
            jsonb_build_object('kind', 'weekly_digest', 'views', r.views, 'messages', r.msgs, 'applications', r.apps, 'leads', r.leads, 'activeListings', r.active_listings));
    v_n := v_n + 1;
  end loop;
  return v_n;
end; $$;
revoke execute on function private.send_weekly_digests() from public, anon, authenticated;

-- Zamanlanmış görevler (UTC): ortaklık bitişleri her gece 03:35 TSİ = 00:35 UTC; özet Pazartesi 09:00 TSİ = 06:00 UTC.
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('partnership-ends', 'weekly-digest');
  perform cron.schedule('partnership-ends', '35 0 * * *', 'select private.process_partnership_ends()');
  perform cron.schedule('weekly-digest', '0 6 * * 1', 'select private.send_weekly_digests()');
end $$;
