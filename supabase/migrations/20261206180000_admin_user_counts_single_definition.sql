-- 2026-12-06 KULLANICI SAYILARI TEK TANIM: "üye" = silinmemiş hesap (profiles.status <> 'deleted').
-- Sorun: Canlı Panel toplamı/yeni kayıtları auth.users'tan (silinenler dahil, 45), Kullanıcılar bölümü profillerden
-- (silinenler hariç, 43) sayıyordu; "son 7 gün katılan" silinenleri içeriyordu → tutarsız rakamlar.
-- Artık her sayaç aynı tanımı kullanır; silinen ve askıdaki hesaplar AYRI alanlarda (deleted_users / suspended_users).
-- Üye no (row_number) silinenler dahil sayılmaya devam eder → numaralar kaymaz.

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
    'total_users', (select count(*) from public.profiles where coalesce(status::text, 'active') <> 'deleted'),
    'deleted_users', (select count(*) from public.profiles where status::text = 'deleted'),
    'suspended_users', (select count(*) from public.profiles where status::text = 'suspended'),
    'confirmed_users', (select count(*) from auth.users u join public.profiles p on p.id = u.id where u.email_confirmed_at is not null and coalesce(p.status::text, 'active') <> 'deleted'),
    'live_now', (select count(*) from public.profiles where last_seen_at > now() - interval '5 minutes' and coalesce(status::text, 'active') <> 'deleted'),
    'active_today', (select count(*) from public.user_active_days where day = current_date),
    'new_today', (select count(*) from public.profiles where created_at >= date_trunc('day', now()) and coalesce(status::text, 'active') <> 'deleted'),
    'new_7d', (select count(*) from public.profiles where created_at >= now() - interval '7 days' and coalesce(status::text, 'active') <> 'deleted'),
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
      left join (select created_at::date d, count(*) n from public.profiles where created_at >= current_date - 13 and coalesce(status::text, 'active') <> 'deleted' group by 1) su on su.d = s.day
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

CREATE OR REPLACE FUNCTION public.admin_member_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v jsonb;
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
begin
  if not public.is_admin() then raise exception 'not authorized'; end if;
  select jsonb_build_object(
    'now', now(),
    'total', (select count(*) from public.profiles where coalesce(status::text, 'active') <> 'deleted'),
    -- "çevrim içi" eşiği admin_live_analytics.live_now ile aynı: son 5 dakika (istemci 60 sn'de bir sinyal yollar)
    'online_now', (select count(*) from public.profiles where last_seen_at > now() - interval '5 minutes' and coalesce(status::text, 'active') <> 'deleted'),
    'deleted', (select count(*) from public.profiles where status::text = 'deleted'),
    'suspended', (select count(*) from public.profiles where status::text = 'suspended'),
    'active_1h', (select count(*) from public.profiles where last_seen_at > now() - interval '1 hour' and coalesce(status::text, 'active') <> 'deleted'),
    'active_today', (select count(*) from public.profiles where (last_seen_at at time zone 'Europe/Istanbul')::date = v_today and coalesce(status::text, 'active') <> 'deleted'),
    'joined_today', (select count(*) from public.profiles where (created_at at time zone 'Europe/Istanbul')::date = v_today and coalesce(status::text, 'active') <> 'deleted'),
    'joined_7d', (select count(*) from public.profiles where created_at >= now() - interval '7 days' and coalesce(status::text, 'active') <> 'deleted'),
    'joined_30d', (select count(*) from public.profiles where created_at >= now() - interval '30 days' and coalesce(status::text, 'active') <> 'deleted'),
    'online', coalesce((select jsonb_agg(to_jsonb(x) order by x.last_seen_at desc) from (
        select p.id, p.full_name as name, p.last_seen_at, up.platform
        from public.profiles p
        left join public.user_presence up on up.user_id = p.id
        where p.last_seen_at > now() - interval '15 minutes' and coalesce(p.status::text, 'active') <> 'deleted'
        order by p.last_seen_at desc limit 100) x), '[]'::jsonb),
    'days', (select jsonb_agg(jsonb_build_object(
        'day', d::date,
        'signups', (select count(*) from public.profiles where (created_at at time zone 'Europe/Istanbul')::date = d::date and coalesce(status::text, 'active') <> 'deleted'),
        'active', (select count(*) from public.user_active_days where day = d::date)) order by d)
      from generate_series(v_today - 29, v_today, interval '1 day') d),
    'providers', coalesce((select jsonb_agg(jsonb_build_object('provider', s.provider, 'count', s.c) order by s.c desc) from (
        select coalesce(u.raw_app_meta_data->>'provider', 'email') as provider, count(*) as c from auth.users u join public.profiles p on p.id = u.id where coalesce(p.status::text, 'active') <> 'deleted' group by 1) s), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(to_jsonb(m)) from (
        select p.id,
               row_number() over (order by p.created_at asc nulls last, p.id) as no,
               u.email,
               coalesce(u.raw_app_meta_data->>'provider', 'email') as provider,
               p.created_at, p.last_seen_at, u.last_sign_in_at, up.platform, p.status::text as status,
               (select count(*) from public.listings l where l.owner_id = p.id) as listing_count,
               (select count(*) from public.listings l where l.owner_id = p.id and l.status::text = 'active') as active_listing_count,
               (select count(*) from public.partnerships pt where pt.partner_id = p.id) as partnership_count
        from public.profiles p
        left join auth.users u on u.id = p.id
        left join public.user_presence up on up.user_id = p.id
        order by p.created_at desc nulls last
        limit 2000) m), '[]'::jsonb)
  ) into v;
  return v;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_overview()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare result json;
begin
  if not public.is_admin() then raise exception 'not authorized'; end if;
  select json_build_object(
    'listings', (select json_object_agg(status, n) from (select status, count(*) n from public.listings group by status) s),
    'listings_total', (select count(*) from public.listings),
    'users_total', (select count(*) from public.profiles where coalesce(status::text, 'active') <> 'deleted'),
    'users_active', (select count(*) from public.profiles where coalesce(status::text, 'active') = 'active'),
    'users_by_role', (select json_object_agg(role, n) from (select role, count(*) n from public.profiles group by role) r),
    'users_suspended', (select count(*) from public.profiles where status = 'suspended'),
    'partnerships', (select json_object_agg(status, n) from (select status, count(*) n from public.partnerships group by status) p),
    'commissions', (select json_object_agg(status, n) from (select status, count(*) n from public.commissions group by status) c),
    'gmv', (select coalesce(sum(amount), 0) from public.orders),
    'orders_total', (select count(*) from public.orders),
    'commission_volume', (select coalesce(sum(amount), 0) from public.commissions),
    'reports_open', (select count(*) from public.reports where status = 'open'),
    'reports_total', (select count(*) from public.reports),
    'leads_total', (select count(*) from public.leads),
    'cat_suggestions_pending', (select count(*) from public.category_suggestions where status = 'pending'),
    'loc_suggestions_pending', (select count(*) from public.location_suggestions where status = 'pending')
  ) into result;
  return result;
end;
$function$;
