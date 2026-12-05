-- YÖNETİM PANELİ GÜVENLİK SERTLEŞTİRMESİ (2026-12-06)
-- Denetim bulguları:
--  H1  Rol koruması yalnız "yönetici mi" diye bakıyordu → her yönetici (moderatör dahil) kendini/başkasını
--      super_admin yapabiliyor, super_admin'i düşürüp askıya alabiliyordu.
--  M1  Moderatör ayarlar/SEO/blog/kategori yazımı, toplu duyuru ve toplu telefon listesine erişebiliyordu.
--  M2  Birçok admin_* işlevi "askıda değil" diye bakıyordu → "silindi" durumundaki yönetici hâlâ yetkiliydi.
--  M3  Yönetici işlemlerinin değiştirilemez kaydı yoktu; activity_logs istemciden sahte satırla doldurulabiliyordu.
--  L1  admin_* işlevlerinde anon/public çalıştırma yetkisi açık kalmıştı (içeride yine reddediliyordu).
--  L3  Rol/durum koruması yalnız UPDATE'teydi.
--  PIN Yönetici kodu (kullanıcı isteği 2026-12-06): panele giriş ve her rol değişikliği 6 haneli kod ister.
--      Kod yalnız sunucuda, bcrypt özeti olarak saklanır (bu dosyada/kodda YOK; ilk değer ayrıca yazılır).
--      Kodu girilmemiş oturumda yönetici yetkisi YOKTUR: is_admin() kilit açılmadıkça false döner.
-- Bu dosya geriye uyumludur: normal kullanıcı akışları (kayıt, profil düzenleme, hesap silme) değişmez.

-- ---------------------------------------------------------------------------
-- 1) Yetki kademeleri
-- ---------------------------------------------------------------------------
create or replace function public.is_full_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('admin','super_admin') and status = 'active');
$$;
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'super_admin' and status = 'active');
$$;
revoke execute on function public.is_full_admin() from public, anon;
revoke execute on function public.is_super_admin() from public, anon;
grant execute on function public.is_full_admin() to authenticated;
grant execute on function public.is_super_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Değiştirilemez yönetici işlem kaydı
--    Yalnız sunucu yazar (tetikleyiciler + admin işlevleri). İstemcide INSERT/UPDATE/DELETE yetkisi YOK.
-- ---------------------------------------------------------------------------
create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  actor_role text,
  action text not null,
  entity_type text not null,
  entity_id text,
  changes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_audit_log_created_idx on public.admin_audit_log (created_at desc);
create index if not exists admin_audit_log_actor_idx on public.admin_audit_log (actor_id, created_at desc);
create index if not exists admin_audit_log_entity_idx on public.admin_audit_log (entity_type, entity_id);
alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from public, anon, authenticated;
grant select on public.admin_audit_log to authenticated;
drop policy if exists "admins read admin audit" on public.admin_audit_log;
create policy "admins read admin audit" on public.admin_audit_log for select to authenticated using (public.is_admin());
-- Değiştirilemezlik: yönetici dahil kimse güncelleyemez/silemez (yalnız eski kayıt temizliği postgres rolüyle).
create or replace function private.admin_audit_immutable()
returns trigger language plpgsql as $$
begin
  if current_user not in ('postgres', 'supabase_admin') then
    raise exception 'Yönetici işlem kaydı değiştirilemez' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end; $$;
drop trigger if exists admin_audit_immutable on public.admin_audit_log;
create trigger admin_audit_immutable before update or delete on public.admin_audit_log
  for each row execute function private.admin_audit_immutable();

create or replace function private.admin_audit(p_action text, p_entity text, p_entity_id text, p_changes jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_role text;
begin
  if v_uid is null then return; end if;  -- sunucu işleri (cron, servis) yönetici işlemi değildir
  select role into v_role from public.profiles where id = v_uid;
  insert into public.admin_audit_log (actor_id, actor_role, action, entity_type, entity_id, changes)
  values (v_uid, v_role, p_action, p_entity, p_entity_id, coalesce(p_changes, '{}'::jsonb));
end; $$;
revoke execute on function private.admin_audit(text, text, text, jsonb) from public, anon, authenticated;

-- Genel tetikleyici: YÖNETİCİ bir satırı değiştirdiğinde (kendi satırı değilse) yalnız DEĞİŞEN alanları yazar.
-- tg_argv[0] = sahip sütunu ('' = sahipsiz tablo, ör. ayarlar), tg_argv[1] = kimlik sütunu.
create or replace function private.audit_staff_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_owner_col text := coalesce(tg_argv[0], '');
  v_id_col text := coalesce(tg_argv[1], 'id');
  v_old jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) else null end;
  v_new jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) else null end;
  v_row jsonb := coalesce(v_new, v_old);
  v_diff jsonb := '{}'::jsonb;
  k text;
begin
  if v_uid is null or not public.is_admin() then return null; end if;
  if v_owner_col <> '' and (v_row ->> v_owner_col) = v_uid::text then return null; end if;
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if k not in ('updated_at') and (v_new -> k) is distinct from (v_old -> k) then
        v_diff := v_diff || jsonb_build_object(k, jsonb_build_object(
          'from', case when length(coalesce(v_old ->> k, '')) > 240 then to_jsonb(left(v_old ->> k, 240) || '…') else v_old -> k end,
          'to',   case when length(coalesce(v_new ->> k, '')) > 240 then to_jsonb(left(v_new ->> k, 240) || '…') else v_new -> k end));
      end if;
    end loop;
    if v_diff = '{}'::jsonb then return null; end if;
  elsif tg_op = 'DELETE' then
    v_diff := jsonb_build_object('deleted', jsonb_strip_nulls(v_old - 'body' - 'description' - 'subcategories'));
  else
    v_diff := jsonb_build_object('created', jsonb_strip_nulls(v_new - 'body' - 'description' - 'subcategories'));
  end if;
  perform private.admin_audit(tg_table_name || '.' || lower(tg_op), tg_table_name, v_row ->> v_id_col, v_diff);
  return null;
end; $$;

do $$
declare r record;
begin
  for r in select * from (values
    -- tablo, olaylar, sahip sütunu, kimlik sütunu
    ('profiles',                  'update of role, status',             '',            'id'),
    ('listings',                  'update of status or delete',         'owner_id',    'id'),
    ('reviews',                   'update of deleted_at, removed_by_admin or delete', 'reviewer_id', 'id'),
    ('listing_questions',         'delete',                             'asker_id',    'id'),
    ('partner_requests',          'update of status',                   'seller_id',   'id'),
    ('partnerships',              'update of status',                   'partner_id',  'id'),
    ('reports',                   'update of status',                   'reporter_id', 'id'),
    ('support_tickets',           'update of status',                   'user_id',     'id'),
    ('commissions',               'update of status',                   '',            'id'),
    ('account_deletion_requests', 'update',                             'user_id',     'id'),
    ('listing_quota_overrides',   'insert or update or delete',         '',            'user_id'),
    ('platform_settings',         'update',                             '',            'id'),
    ('seo_settings',              'insert or update or delete',         '',            'path'),
    ('blog_posts',                'insert or update or delete',         '',            'id'),
    ('content_pages',             'insert or update or delete',         '',            'slug'),
    ('categories',                'insert or update or delete',         '',            'id'),
    ('hidden_categories',         'insert or delete',                   '',            'category_key'),
    ('prohibited_keywords',       'insert or update or delete',         '',            'id')
  ) as t(tbl, ev, owner_col, id_col)
  loop
    if to_regclass('public.' || r.tbl) is null then continue; end if;
    execute format('drop trigger if exists zz_admin_audit on public.%I', r.tbl);
    execute format('create trigger zz_admin_audit after %s on public.%I for each row execute function private.audit_staff_change(%L, %L)', r.ev, r.tbl, r.owner_col, r.id_col);
  end loop;
end $$;

-- Yöneticinin listesi: son kayıtlar (sayfalı, süzgeçli), yöneticiye adıyla.
create or replace function public.admin_audit_feed(p_limit integer default 100, p_offset integer default 0, p_q text default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare result json;
begin
  if not public.is_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  select coalesce(json_agg(x order by x.created_at desc), '[]'::json) into result from (
    select a.id, a.created_at, a.action, a.entity_type, a.entity_id, a.changes, a.actor_id, a.actor_role,
           coalesce(p.full_name, 'Silinmiş hesap') as actor_name
    from public.admin_audit_log a left join public.profiles p on p.id = a.actor_id
    where p_q is null or p_q = '' or a.action ilike '%' || p_q || '%' or a.entity_type ilike '%' || p_q || '%'
       or a.entity_id ilike '%' || p_q || '%' or coalesce(p.full_name, '') ilike '%' || p_q || '%'
    order by a.created_at desc
    limit least(greatest(coalesce(p_limit, 100), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
  ) x;
  return result;
end; $$;
revoke execute on function public.admin_audit_feed(integer, integer, text) from public, anon;
grant execute on function public.admin_audit_feed(integer, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3) Rol / durum koruması (H1 + L3)
-- ---------------------------------------------------------------------------
create or replace function private.prevent_profile_role_escalation()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_role text; v_status text;
begin
  -- Kullanıcının kendi hesap silme/geri alma akışı (doğrulanmış işlevler) rolü değiştirmeden durumu değiştirir.
  if coalesce(current_setting('app.trusted_status_update', true), '') = 'on'
     and new.role is not distinct from old.role then
    return new;
  end if;
  if new.role is not distinct from old.role and new.status is not distinct from old.status then
    return new;
  end if;
  select role, status into v_role, v_status from public.profiles where id = v_uid;
  if v_uid is null or v_status is distinct from 'active' or coalesce(v_role, '') not in ('moderator','admin','super_admin') then
    raise exception 'Only admins can update profile role or status' using errcode = '42501';
  end if;
  if new.role is distinct from old.role then
    if v_role not in ('admin','super_admin') then
      raise exception 'Rol değiştirme yetkin yok' using errcode = '42501';
    end if;
    if new.id = v_uid then
      raise exception 'Kendi rolünü değiştiremezsin' using errcode = '42501';
    end if;
    if (old.role in ('admin','super_admin') or new.role in ('admin','super_admin')) and v_role <> 'super_admin' then
      raise exception 'Yönetici rollerini yalnız süper yönetici değiştirebilir' using errcode = '42501';
    end if;
    if new.role not in ('user','moderator','admin','super_admin') then
      raise exception 'Geçersiz rol' using errcode = '22023';
    end if;
  end if;
  if new.status is distinct from old.status then
    if new.id = v_uid then
      raise exception 'Kendi hesap durumunu buradan değiştiremezsin' using errcode = '42501';
    end if;
    if coalesce(old.role, 'user') <> 'user' and v_role <> 'super_admin' then
      raise exception 'Yönetici hesaplarının durumunu yalnız süper yönetici değiştirebilir' using errcode = '42501';
    end if;
  end if;
  return new;
end; $$;

-- Kayıt satırı istemciden açılırsa rol/durum seçilemez (kayıt işlevi auth.uid() olmadan çalışır → etkilenmez).
create or replace function private.force_profile_insert_defaults()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_full_admin() then
    new.role := 'user';
    new.status := 'active';
  end if;
  return new;
end; $$;
drop trigger if exists force_profile_insert_defaults on public.profiles;
create trigger force_profile_insert_defaults before insert on public.profiles
  for each row execute function private.force_profile_insert_defaults();

-- Askıya alınan / silinen hesabın açık oturumları kapanır (yetkileri anında düşer, yenileme belirteci geçersiz).
create or replace function private.revoke_sessions_on_block()
returns trigger language plpgsql security definer set search_path = public, auth as $$
begin
  if new.status in ('suspended','deleted') and new.status is distinct from old.status then
    delete from auth.sessions where user_id = new.id;
  end if;
  return null;
end; $$;
drop trigger if exists revoke_sessions_on_block on public.profiles;
create trigger revoke_sessions_on_block after update of status on public.profiles
  for each row execute function private.revoke_sessions_on_block();

-- ---------------------------------------------------------------------------
-- 4) Moderatör sınırı (M1): site ayarları, SEO, blog, içerik, kategori yazımı yalnız tam yönetici.
-- ---------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select * from (values
    ('platform_settings',     'admins write platform settings'),
    ('content_pages',         'admins write content'),
    ('blog_posts',            'admins write posts'),
    ('seo_settings',          'admins write seo'),
    ('categories',            'admins write categories'),
    ('hidden_categories',     'admins manage hidden cats'),
    ('taxonomy_categories',   'admins manage categories'),
    ('category_form_schemas', 'cfs admin'),
    ('prohibited_keywords',   'admins manage prohibited keywords')
  ) as t(tbl, pol)
  loop
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = r.tbl and policyname = r.pol and cmd = 'UPDATE') then
      execute format('alter policy %I on public.%I using (public.is_full_admin()) with check (public.is_full_admin())', r.pol, r.tbl);
    elsif exists (select 1 from pg_policies where schemaname = 'public' and tablename = r.tbl and policyname = r.pol) then
      execute format('alter policy %I on public.%I using (public.is_full_admin()) with check (public.is_full_admin())', r.pol, r.tbl);
    end if;
  end loop;
end $$;

create or replace function public.admin_user_phones()
returns table(id uuid, phone text) language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_full_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return query select p.id, p.phone from public.profiles p;
end; $$;

-- ---------------------------------------------------------------------------
-- 5) activity_logs: istemci "admin…" eylemi yazamaz (sahte yönetici kaydı engeli).
-- ---------------------------------------------------------------------------
alter policy "users insert own activity" on public.activity_logs
  with check (((user_id = (select auth.uid())) or (user_id is null)) and action !~* '^(admin|staff|moderat)');

-- ---------------------------------------------------------------------------
-- 6) admin_* işlevleri: tek tip etkin-yönetici denetimi (M2). Yazdıkları tablolar zaten zz_admin_audit
--    tetikleyicisiyle kaydedilir; yalnız toplu duyuru (çok satır) işlev içinde tek satırla kaydedilir.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_live_analytics()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
 SET "TimeZone" TO 'Europe/Istanbul'
AS $function$
declare is_admin boolean; result json;
begin
  is_admin := public.is_admin();
  if not coalesce(is_admin, false) then raise exception 'not authorized'; end if;
  select json_build_object(
    'total_users', (select count(*) from auth.users),
    'confirmed_users', (select count(*) from auth.users where email_confirmed_at is not null),
    'live_now', (select count(*) from public.profiles where last_seen_at > now() - interval '5 minutes'),
    'active_today', (select count(*) from public.user_active_days where day = current_date),
    'new_today', (select count(*) from auth.users where created_at >= date_trunc('day', now())),
    'new_7d', (select count(*) from auth.users where created_at >= now() - interval '7 days'),
    'listings_total', (select count(*) from public.listings),
    'listings_active', (select count(*) from public.listings where status='active'),
    'listings_pending', (select count(*) from public.listings where status='pending_review'),
    'listings_paused', (select count(*) from public.listings where status='paused'),
    'listings_sold', (select count(*) from public.listings where status='sold'),
    'listings_new_7d', (select count(*) from public.listings where created_at >= now() - interval '7 days'),
    'commissions_total', (select count(*) from public.commissions),
    'commissions_paid', (select count(*) from public.commissions where status='paid'),
    -- GERÇEK GMV = satış/ürün değeri (orders.amount). commissions.amount komisyon KESİNTİSİdir, GMV değil.
    'gmv', (select coalesce(sum(amount),0) from public.orders),
    'commission_amount', (select coalesce(sum(amount),0) from public.commissions),
    'commission_paid_amount', (select coalesce(sum(amount) filter (where status='paid'),0) from public.commissions),
    -- PARA AKIŞI (yeni): bekleyen komisyon + son-7-gün para + durum dağılımı + top kazananlar
    'commission_pending_amount', (select coalesce(sum(amount) filter (where status not in ('paid','cancelled')),0) from public.commissions),
    'gmv_7d', (select coalesce(sum(amount),0) from public.orders where created_at >= now() - interval '7 days'),
    'commission_7d', (select coalesce(sum(amount),0) from public.commissions where created_at >= now() - interval '7 days'),
    'commission_status', (
      select json_agg(json_build_object('status', st, 'n', n, 'amount', amt) order by amt desc)
      from (select status::text as st, count(*) n, coalesce(sum(amount),0) amt from public.commissions group by status) c
    ),
    'top_earners', (
      select json_agg(json_build_object('name', coalesce(nullif(pr.full_name,''),'Ortak'), 'amount', t.amt, 'n', t.n) order by t.amt desc)
      from (
        select p.partner_id, count(*) n, coalesce(sum(c.amount),0) amt
        from public.commissions c join public.partnerships p on p.id = c.partnership_id
        where c.deleted_at is null
        group by p.partner_id order by sum(c.amount) desc limit 6
      ) t left join public.profiles pr on pr.id = t.partner_id
    ),
    'partnerships_total', (select count(*) from public.partnerships),
    'partnerships_active', (select count(*) from public.partnerships where status='active'),
    'partnerships_pending', (select count(*) from public.partnerships where status='pending'),
    'orders_total', (select count(*) from public.orders),
    'open_reports', (select count(*) from public.reports where status in ('open','reviewing')),
    'cat_suggestions', (select count(*) from public.category_suggestions where status='pending'),
    'loc_suggestions', (select count(*) from public.location_suggestions where status='pending'),
    'days', (
      select json_agg(json_build_object(
        'day', s.day, 'active', coalesce(ac.n,0), 'signups', coalesce(su.n,0), 'listings', coalesce(li.n,0),
        'gmv', coalesce(og.amt,0), 'commission', coalesce(cg.amt,0)
      ) order by s.day)
      from (select (current_date - 13 + i)::date as day from generate_series(0,13) i) s
      left join (select created_at::date d, count(*) n from auth.users where created_at >= current_date - 13 group by 1) su on su.d = s.day
      left join (select created_at::date d, count(*) n from public.listings where created_at >= current_date - 13 group by 1) li on li.d = s.day
      left join (select day, count(*) n from public.user_active_days where day >= current_date - 13 group by day) ac on ac.day = s.day
      left join (select created_at::date d, coalesce(sum(amount),0) amt from public.orders where created_at >= current_date - 13 group by 1) og on og.d = s.day
      left join (select created_at::date d, coalesce(sum(amount),0) amt from public.commissions where created_at >= current_date - 13 group by 1) cg on cg.d = s.day
    ),
    'top_categories', (select json_agg(json_build_object('category', category, 'n', n) order by n desc) from (
        select category, count(*) as n from public.listings where status='active' group by category order by count(*) desc limit 8) c)
  ) into result;
  return result;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_site_records()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare is_admin boolean; result json;
begin
  is_admin := public.is_admin();
  if not coalesce(is_admin, false) then raise exception 'not authorized'; end if;
  select json_build_object(
    'offers_count', (select count(*) from public.offers),
    'offers', (select json_agg(json_build_object('id', o.id, 'listingId', o.listing_id, 'amount', o.amount, 'counterAmount', o.counter_amount, 'status', o.status, 'note', o.note, 'createdAt', o.created_at) order by o.created_at desc) from (select * from public.offers order by created_at desc limit 30) o),
    'reviews_count', (select count(*) from public.reviews where deleted_at is null),
    'reviews', (select json_agg(json_build_object('id', r.id, 'listingId', r.listing_id, 'rating', r.rating, 'comment', r.comment, 'type', r.type, 'deleted', (r.deleted_at is not null), 'createdAt', r.created_at) order by r.created_at desc) from (select * from public.reviews order by created_at desc limit 30) r),
    'questions_count', (select count(*) from public.listing_questions),
    'questions', (select json_agg(json_build_object('id', q.id, 'listingId', q.listing_id, 'askerName', q.asker_name, 'question', q.question, 'answer', q.answer, 'createdAt', q.created_at) order by q.created_at desc) from (select * from public.listing_questions order by created_at desc limit 30) q),
    'leads_count', (select count(*) from public.leads),
    'leads', (select json_agg(json_build_object('id', l.id, 'listingId', l.listing_id, 'buyerName', l.buyer_name, 'note', l.note, 'source', l.source, 'intent', l.intent, 'status', l.status, 'createdAt', l.created_at) order by l.created_at desc) from (select * from public.leads order by created_at desc limit 30) l),
    'partner_requests_count', (select count(*) from public.partner_requests),
    'partner_requests', (select json_agg(json_build_object('id', p.id, 'title', p.title, 'category', p.category, 'commissionHint', p.commission_hint, 'location', p.location, 'status', p.status, 'createdAt', p.created_at) order by p.created_at desc) from (select * from public.partner_requests order by created_at desc limit 30) p)
  ) into result;
  return result;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_moderate_review(p_id uuid, p_deleted boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare is_admin boolean;
begin
  is_admin := public.is_admin();
  if not coalesce(is_admin, false) then raise exception 'not authorized'; end if;
  update public.reviews
    set deleted_at = case when p_deleted then now() else null end,
        removed_by_admin = p_deleted
    where id = p_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_delete_question(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare is_admin boolean;
begin
  is_admin := public.is_admin();
  if not coalesce(is_admin, false) then raise exception 'not authorized'; end if;
  delete from public.listing_questions where id = p_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_close_partner_request(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare is_admin boolean;
begin
  is_admin := public.is_admin();
  if not coalesce(is_admin, false) then raise exception 'not authorized'; end if;
  update public.partner_requests set status = 'closed', updated_at = now() where id = p_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_list_partnerships()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_is_admin boolean; result json;
begin
  v_is_admin := public.is_admin();
  if not coalesce(v_is_admin, false) then raise exception 'not authorized'; end if;
  select coalesce(json_agg(json_build_object(
    'id', pt.id,
    'listingId', pt.listing_id,
    'listingTitle', l.title,
    'ownerId', l.owner_id,
    'ownerName', op.full_name,
    'partnerId', pt.partner_id,
    'partnerName', pp.full_name,
    'status', pt.status,
    'commissionType', l.commission_type,
    'commissionValue', l.commission_value,
    'currency', l.currency,
    'createdAt', pt.created_at
  ) order by (pt.status = 'pending') desc, pt.created_at desc), '[]'::json)
  into result
  from public.partnerships pt
  left join public.listings l on l.id = pt.listing_id
  left join public.profiles op on op.id = l.owner_id
  left join public.profiles pp on pp.id = pt.partner_id
  where pt.deleted_at is null;
  return result;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_set_partnership_status(p_id uuid, p_status text, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_is_admin boolean;
begin
  v_is_admin := public.is_admin();
  if not coalesce(v_is_admin, false) then raise exception 'not authorized'; end if;
  if p_status not in ('active','rejected','cancelled','blocked') then raise exception 'invalid status'; end if;
  perform set_config('app.trusted_join', '1', true);
  update public.partnerships
    set status = p_status::partnership_status,
        approved_at = case when p_status = 'active' then now() else approved_at end,
        rejection_reason = case when p_status = 'rejected' then coalesce(nullif(p_reason, ''), 'Yönetici tarafından reddedildi.') else rejection_reason end
    where id = p_id and deleted_at is null;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_timeseries(p_days integer DEFAULT 30)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
 SET "TimeZone" TO 'Europe/Istanbul'
AS $function$
declare is_admin boolean; result json; n integer := least(greatest(coalesce(p_days, 30), 7), 365);
begin
  is_admin := public.is_admin();
  if not coalesce(is_admin, false) then raise exception 'not authorized'; end if;
  select json_build_object(
    'range', n,
    'days', (
      select json_agg(json_build_object(
        'day', s.day, 'active', coalesce(ac.n,0), 'signups', coalesce(su.n,0), 'listings', coalesce(li.n,0),
        'messages', coalesce(ms.n,0), 'leads', coalesce(ld.n,0), 'orders', coalesce(og.n,0),
        'gmv', coalesce(og.amt,0), 'commission', coalesce(cg.amt,0)
      ) order by s.day)
      from (select (current_date - (n - 1) + i)::date as day from generate_series(0, n - 1) i) s
      left join (select created_at::date d, count(*) n from auth.users where created_at >= current_date - (n - 1) group by 1) su on su.d = s.day
      left join (select created_at::date d, count(*) n from public.listings where created_at >= current_date - (n - 1) group by 1) li on li.d = s.day
      left join (select day, count(*) n from public.user_active_days where day >= current_date - (n - 1) group by day) ac on ac.day = s.day
      left join (select created_at::date d, count(*) n from public.messages where created_at >= current_date - (n - 1) group by 1) ms on ms.d = s.day
      left join (select created_at::date d, count(*) n from public.leads where created_at >= current_date - (n - 1) group by 1) ld on ld.d = s.day
      left join (select created_at::date d, count(*) n, coalesce(sum(amount),0) amt from public.orders where created_at >= current_date - (n - 1) group by 1) og on og.d = s.day
      left join (select created_at::date d, coalesce(sum(amount),0) amt from public.commissions where deleted_at is null and created_at >= current_date - (n - 1) group by 1) cg on cg.d = s.day
    ),
    'messages_24h', (select count(*) from public.messages where created_at >= now() - interval '24 hours'),
    'messages_prev_24h', (select count(*) from public.messages where created_at >= now() - interval '48 hours' and created_at < now() - interval '24 hours'),
    'leads_7d', (select count(*) from public.leads where created_at >= now() - interval '7 days'),
    'leads_prev_7d', (select count(*) from public.leads where created_at >= now() - interval '14 days' and created_at < now() - interval '7 days'),
    'orders_7d', (select count(*) from public.orders where created_at >= now() - interval '7 days'),
    'orders_prev_7d', (select count(*) from public.orders where created_at >= now() - interval '14 days' and created_at < now() - interval '7 days'),
    'reports_7d', (select count(*) from public.reports where created_at >= now() - interval '7 days'),
    'reports_prev_7d', (select count(*) from public.reports where created_at >= now() - interval '14 days' and created_at < now() - interval '7 days'),
    'views_total', (select coalesce(sum(view_count),0) from public.listing_public_stats),
    'leads_total', (select count(*) from public.leads),
    'root_categories', (
      select json_agg(json_build_object('root', r, 'n', c) order by c desc)
      from (select coalesce(nullif(attributes ->> '_root',''), 'Diğer') r, count(*) c from public.listings where status = 'active' and deleted_at is null group by 1) t
    ),
    'top_sellers', (
      select json_agg(json_build_object('name', coalesce(nullif(pr.full_name,''),'Satıcı'), 'n', t.c) order by t.c desc)
      from (select owner_id, count(*) c from public.listings where status = 'active' and deleted_at is null group by owner_id order by count(*) desc limit 8) t
      left join public.profiles pr on pr.id = t.owner_id
    )
  ) into result;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_broadcast(p_title text, p_body text, p_role text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_n int; v_me uuid := auth.uid();
begin
  if not public.is_full_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if coalesce(btrim(p_title), '') = '' or coalesce(btrim(p_body), '') = '' then
    raise exception 'title and body required';
  end if;

  insert into public.notifications (user_id, type, title, body)
  select p.id, 'system', btrim(p_title), btrim(p_body)
  from public.profiles p
  where p.id <> v_me
    and coalesce(p.status, 'active') = 'active'
    and (p_role is null or p_role = '' or p.role::text = p_role);

  get diagnostics v_n = row_count;
  perform private.admin_audit('broadcast.send', 'notifications', null, jsonb_build_object('title', btrim(p_title), 'role', p_role, 'recipients', v_n));
  return v_n;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_resolve_account_deletion(p_id uuid, p_action text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_req public.account_deletion_requests; v_role text;
begin
  if not public.is_full_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  select role into v_role from public.profiles where id = auth.uid() and status = 'active';
  if coalesce(v_role, '') not in ('admin', 'super_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into v_req from public.account_deletion_requests where id = p_id and status = 'open' for update;
  if not found then return false; end if;
  if v_req.user_id = auth.uid() then raise exception 'own request' using errcode = '42501'; end if;
  if p_action = 'reject' then
    update public.account_deletion_requests
      set status = 'rejected', completed_at = now(), closed_note = 'admin_rejected' where id = p_id;
    perform private.restore_after_deletion_cancel(v_req);
    return true;
  elsif p_action = 'delete_now' then
    perform private.finalize_account_deletion(v_req.user_id);
    update public.account_deletion_requests
      set status = 'completed', completed_at = now(), closed_note = 'admin_immediate' where id = p_id;
    return true;
  end if;
  return false;
end $function$;

-- ---------------------------------------------------------------------------
-- 7) Çalıştırma yetkisi: tüm admin_* işlevleri yalnız oturum açmış kullanıcıya (içeride rol denetimi) (L1)
-- ---------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'admin\_%'
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 8) YÖNETİCİ KODU (PIN) — oturum kilidi + rol değişikliğinde yeniden doğrulama
-- ---------------------------------------------------------------------------
create table if not exists private.admin_secret (
  id integer primary key default 1 check (id = 1),
  pin_hash text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create table if not exists private.admin_unlocks (
  user_id uuid not null,
  session_id text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (user_id, session_id)
);
create table if not exists private.admin_pin_attempts (
  user_id uuid primary key,
  fails integer not null default 0,
  locked_until timestamptz,
  last_at timestamptz not null default now()
);
revoke all on private.admin_secret, private.admin_unlocks, private.admin_pin_attempts from public, anon, authenticated;

-- Oturum kimliği: Supabase erişim belirtecindeki session_id (başka cihazdaki oturum kilidi miras almaz).
create or replace function private.current_session_id()
returns text language sql stable as $$ select coalesce(auth.jwt() ->> 'session_id', '') $$;

create or replace function private.staff_unlocked()
returns boolean language sql stable security definer set search_path = public, private as $$
  select exists (select 1 from private.admin_unlocks u
                 where u.user_id = auth.uid() and u.session_id = private.current_session_id() and u.expires_at > now());
$$;

-- Ham personel denetimi (kilitten bağımsız): yalnız kilit açma ekranı için.
create or replace function private.is_staff_raw()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('moderator','admin','super_admin') and status = 'active');
$$;

-- Kod doğrulama: 5 hatalı denemede 15 dk kilit. HATA FIRLATMAZ (sayaç geri alınmasın diye), sonuç döner.
create or replace function private.verify_admin_pin(p_pin text)
returns text language plpgsql security definer set search_path = public, private, extensions as $$
declare v_uid uuid := auth.uid(); a private.admin_pin_attempts; v_hash text;
begin
  if v_uid is null then return 'auth'; end if;
  select * into a from private.admin_pin_attempts where user_id = v_uid;
  if a.locked_until is not null and a.locked_until > now() then return 'locked'; end if;
  select pin_hash into v_hash from private.admin_secret where id = 1;
  if v_hash is null then return 'unset'; end if;
  if p_pin is not null and p_pin ~ '^\d{6}$' and extensions.crypt(p_pin, v_hash) = v_hash then
    delete from private.admin_pin_attempts where user_id = v_uid;
    return 'ok';
  end if;
  insert into private.admin_pin_attempts as t (user_id, fails, locked_until, last_at)
  values (v_uid, 1, null, now())
  on conflict (user_id) do update set
    fails = case when t.locked_until is not null and t.locked_until <= now() then 1 else t.fails + 1 end,
    locked_until = case when (case when t.locked_until is not null and t.locked_until <= now() then 1 else t.fails + 1 end) >= 5
                        then now() + interval '15 minutes' else null end,
    last_at = now();
  perform private.admin_audit('pin.failed', 'admin_pin', v_uid::text, '{}'::jsonb);
  return 'wrong';
end; $$;
revoke execute on function private.verify_admin_pin(text) from public, anon, authenticated;

-- is_admin / is_full_admin / is_super_admin artık KİLİT AÇILMIŞ oturum ister.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('moderator','admin','super_admin') and status = 'active')
     and private.staff_unlocked();
$$;
create or replace function public.is_full_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('admin','super_admin') and status = 'active')
     and private.staff_unlocked();
$$;
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'super_admin' and status = 'active')
     and private.staff_unlocked();
$$;

create or replace function public.admin_unlock(p_pin text)
returns json language plpgsql security definer set search_path = public, private as $$
declare v_res text; v_exp timestamptz := now() + interval '8 hours'; v_sid text := private.current_session_id();
begin
  if not private.is_staff_raw() then raise exception 'not authorized' using errcode = '42501'; end if;
  if v_sid = '' then return json_build_object('ok', false, 'error', 'session'); end if;
  v_res := private.verify_admin_pin(p_pin);
  if v_res <> 'ok' then
    return json_build_object('ok', false, 'error', v_res,
      'locked_until', (select locked_until from private.admin_pin_attempts where user_id = auth.uid()),
      'left', greatest(0, 5 - coalesce((select fails from private.admin_pin_attempts where user_id = auth.uid()), 0)));
  end if;
  delete from private.admin_unlocks where user_id = auth.uid() and (expires_at < now() or session_id = v_sid);
  insert into private.admin_unlocks (user_id, session_id, expires_at) values (auth.uid(), v_sid, v_exp);
  perform private.admin_audit('panel.unlock', 'admin_pin', auth.uid()::text, '{}'::jsonb);
  return json_build_object('ok', true, 'expires_at', v_exp);
end; $$;

create or replace function public.admin_unlock_status()
returns json language sql stable security definer set search_path = public, private as $$
  select json_build_object(
    'staff', private.is_staff_raw(),
    'unlocked', private.staff_unlocked(),
    'expires_at', (select max(expires_at) from private.admin_unlocks where user_id = auth.uid() and session_id = private.current_session_id()),
    'locked_until', (select locked_until from private.admin_pin_attempts where user_id = auth.uid() and locked_until > now()));
$$;

create or replace function public.admin_lock()
returns void language sql security definer set search_path = public, private as $$
  delete from private.admin_unlocks where user_id = auth.uid() and session_id = private.current_session_id();
$$;

-- Rol değişikliği YALNIZ bu işlevle ve HER SEFERİNDE kodla.
create or replace function public.admin_set_user_role(p_user uuid, p_role text, p_pin text)
returns json language plpgsql security definer set search_path = public, private as $$
declare v_res text;
begin
  if not public.is_full_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_role not in ('user','moderator','admin') then return json_build_object('ok', false, 'error', 'role'); end if;
  v_res := private.verify_admin_pin(p_pin);
  if v_res <> 'ok' then return json_build_object('ok', false, 'error', v_res); end if;
  perform set_config('app.trusted_role_change', 'on', true);
  update public.profiles set role = p_role where id = p_user;  -- kalan kurallar tetikleyicide (kendi rolü, yönetici rolleri)
  perform set_config('app.trusted_role_change', 'off', true);
  if not found then return json_build_object('ok', false, 'error', 'user'); end if;
  return json_build_object('ok', true);
end; $$;

-- Kod değişikliği: yalnız süper yönetici, mevcut kodla.
create or replace function public.admin_change_pin(p_old text, p_new text)
returns json language plpgsql security definer set search_path = public, private, extensions as $$
declare v_res text;
begin
  if not public.is_super_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_new is null or p_new !~ '^\d{6}$' then return json_build_object('ok', false, 'error', 'format'); end if;
  if p_new ~ '^(\d)\1{5}$' or p_new in ('123456','654321','012345') then return json_build_object('ok', false, 'error', 'weak'); end if;
  v_res := private.verify_admin_pin(p_old);
  if v_res <> 'ok' then return json_build_object('ok', false, 'error', v_res); end if;
  update private.admin_secret set pin_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 10)), updated_at = now(), updated_by = auth.uid() where id = 1;
  -- Kod değişince diğer bütün açık yönetici oturumları kapanır.
  delete from private.admin_unlocks where not (user_id = auth.uid() and session_id = private.current_session_id());
  perform private.admin_audit('pin.changed', 'admin_pin', auth.uid()::text, '{}'::jsonb);
  return json_build_object('ok', true);
end; $$;

do $$
declare f text;
begin
  foreach f in array array['public.admin_unlock(text)','public.admin_unlock_status()','public.admin_lock()','public.admin_set_user_role(uuid,text,text)','public.admin_change_pin(text,text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Rol tetikleyicisi: rol değişikliği yalnız admin_set_user_role içinden (kod doğrulanmış).
create or replace function private.prevent_profile_role_escalation()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_role text; v_status text;
begin
  if coalesce(current_setting('app.trusted_status_update', true), '') = 'on'
     and new.role is not distinct from old.role then
    return new;
  end if;
  if new.role is not distinct from old.role and new.status is not distinct from old.status then
    return new;
  end if;
  select role, status into v_role, v_status from public.profiles where id = v_uid;
  if v_uid is null or v_status is distinct from 'active' or coalesce(v_role, '') not in ('moderator','admin','super_admin')
     or not private.staff_unlocked() then
    raise exception 'Only admins can update profile role or status' using errcode = '42501';
  end if;
  if new.role is distinct from old.role then
    if coalesce(current_setting('app.trusted_role_change', true), '') <> 'on' then
      raise exception 'Rol değişikliği yönetici kodu ister' using errcode = '42501';
    end if;
    if v_role not in ('admin','super_admin') then
      raise exception 'Rol değiştirme yetkin yok' using errcode = '42501';
    end if;
    if new.id = v_uid then
      raise exception 'Kendi rolünü değiştiremezsin' using errcode = '42501';
    end if;
    if (old.role in ('admin','super_admin') or new.role in ('admin','super_admin')) and v_role <> 'super_admin' then
      raise exception 'Yönetici rollerini yalnız süper yönetici değiştirebilir' using errcode = '42501';
    end if;
    if new.role not in ('user','moderator','admin','super_admin') then
      raise exception 'Geçersiz rol' using errcode = '22023';
    end if;
  end if;
  if new.status is distinct from old.status then
    if new.id = v_uid then
      raise exception 'Kendi hesap durumunu buradan değiştiremezsin' using errcode = '42501';
    end if;
    if coalesce(old.role, 'user') <> 'user' and v_role <> 'super_admin' then
      raise exception 'Yönetici hesaplarının durumunu yalnız süper yönetici değiştirebilir' using errcode = '42501';
    end if;
  end if;
  return new;
end; $$;
