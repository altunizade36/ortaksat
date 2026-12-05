-- 2026-12-05 depo hijyeni. Ölçüm: veritabanı 47 MB (çoğu mahalle/kategori referans verisi), depo 26 MB;
-- ama depodaki 33 dosya (4,7 MB, ~%18) hiçbir ilana/profile/mesaja bağlı değildi (silinen ilan, vazgeçilen
-- taslak, değiştirilen profil fotoğrafı) ve 3 dosya gerçek görsel değildi. cron.job_run_details de
-- temmuzdan beri hiç temizlenmeden büyüyordu (5 dk'da bir iş → yılda ~120 bin satır).
--
-- Dosya SİLME işini storage-janitor fonksiyonu yapar (Storage API gerekir; SQL'den doğrudan silinemez).
-- Burada yalnız "hangi dosya kullanılmıyor" sorusunun cevabı + günlük tablolarının saklama süresi var.
-- Idempotent.

-- Kullanılan depo yolları: public şemadaki TÜM metin/jsonb/dizi kolonları taranır → ileride eklenen yeni bir
-- görsel kolonu da otomatik korunur. Günlük ve referans tabloları taranmaz (dosyayı sonsuza dek tutmasınlar).
create or replace function private.storage_referenced_paths()
returns table(bucket text, path text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r record;
begin
  for r in
    select c.table_name, c.column_name
    from information_schema.columns c
    join pg_tables t on t.schemaname = 'public' and t.tablename = c.table_name
    where c.table_schema = 'public'
      and c.data_type in ('text', 'jsonb', 'json', 'ARRAY', 'character varying')
      and c.table_name not in ('neighborhoods', 'districts', 'provinces', 'taxonomy_categories', 'activity_logs',
                               'rate_limits', 'listing_views', 'avatar_checks', 'storage_janitor_runs')
  loop
    return query execute format(
      $q$select m[1], m[2] from public.%I x,
           lateral regexp_matches(x.%I::text, '(listing-images|profile-avatars|listing-videos|review-media)/([^]"[:space:]?#,}]+)', 'g') m
         where x.%I::text ~ '(listing-images|profile-avatars|listing-videos|review-media)/'$q$,
      r.table_name, r.column_name, r.column_name);
  end loop;
end $$;

-- Temizlik adayları: yaşı p_min_age'den büyük (taslak ömrü 7 gün + 1 gün pay), hiçbir yerde geçmeyen dosyalar.
-- Kart küçüğü (<uuid>-t.jpg), ana görseli (<uuid>.jpg/.webp/.png) kullanılıyorsa korunur.
create or replace function public.storage_cleanup_candidates(p_min_age interval default interval '8 days')
returns table(bucket text, name text, size bigint, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_admin() then
    raise exception 'yetkisiz' using errcode = '42501';
  end if;
  if p_min_age < interval '8 days' then p_min_age := interval '8 days'; end if;
  return query
  with refs as (select * from private.storage_referenced_paths()),
  ref_stems as (select r.bucket, regexp_replace(r.path, '(-t)?\.[A-Za-z0-9]+$', '') stem from refs r)
  select o.bucket_id::text, o.name::text, (o.metadata->>'size')::bigint, o.created_at
  from storage.objects o
  where o.bucket_id in ('listing-images', 'profile-avatars')
    and o.name not like '\_trash/%'
    and o.created_at < now() - p_min_age
    and not exists (select 1 from refs r where r.bucket = o.bucket_id and r.path = o.name)
    and not exists (select 1 from ref_stems s where s.bucket = o.bucket_id
                    and s.stem = regexp_replace(o.name, '(-t)?\.[A-Za-z0-9]+$', ''))
  order by o.created_at
  limit 1000;
end $$;

-- İçerik denetimi için son yüklenenler (fonksiyon ilk baytlara bakıp görsel olmayanı çöpe taşır).
create or replace function public.storage_recent_objects(p_since timestamptz)
returns table(bucket text, name text, size bigint, mimetype text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_admin() then
    raise exception 'yetkisiz' using errcode = '42501';
  end if;
  return query
  select o.bucket_id::text, o.name::text, (o.metadata->>'size')::bigint, (o.metadata->>'mimetype')::text
  from storage.objects o
  where o.bucket_id in ('listing-images', 'profile-avatars')
    and o.name not like '\_trash/%'
    and o.created_at >= greatest(p_since, now() - interval '30 days')
  order by o.created_at
  limit 2000;
end $$;

-- Çöp kutusundaki süresi dolmuş dosyalar (30 gün sonra kalıcı silinir).
create or replace function public.storage_trash_expired(p_keep interval default interval '30 days')
returns table(bucket text, name text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_admin() then
    raise exception 'yetkisiz' using errcode = '42501';
  end if;
  return query
  select o.bucket_id::text, o.name::text from storage.objects o
  where o.bucket_id in ('listing-images', 'profile-avatars')
    and o.name like '\_trash/%'
    and coalesce(o.updated_at, o.created_at) < now() - greatest(p_keep, interval '30 days')
  limit 1000;
end $$;

-- Çalışma kaydı (yönetim panelinde / denetimde görmek için).
create table if not exists public.storage_janitor_runs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  dry_run boolean not null,
  trashed int not null default 0,
  trashed_bytes bigint not null default 0,
  invalid int not null default 0,
  purged int not null default 0,
  detail jsonb
);
alter table public.storage_janitor_runs enable row level security;
drop policy if exists "janitor runs admin read" on public.storage_janitor_runs;
create policy "janitor runs admin read" on public.storage_janitor_runs for select using (public.is_admin());

revoke all on function private.storage_referenced_paths() from public, anon, authenticated;
revoke all on function public.storage_cleanup_candidates(interval) from public, anon;
revoke all on function public.storage_recent_objects(timestamptz) from public, anon;
revoke all on function public.storage_trash_expired(interval) from public, anon;
grant execute on function public.storage_cleanup_candidates(interval) to service_role, authenticated;
grant execute on function public.storage_recent_objects(timestamptz) to service_role, authenticated;
grant execute on function public.storage_trash_expired(interval) to service_role, authenticated;

-- GÜNLÜK SAKLAMA SÜRELERİ (gece 03:40):
--  * cron.job_run_details: 14 gün (zamanlanmış iş kayıtları; teşhis için yeterli).
--  * activity_logs: 365 gün.
--  * rate_limits: kendi kendini temizliyor; net._http_response: pg_net 6 saatte temizliyor.
create or replace function private.prune_logs()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from cron.job_run_details where end_time < now() - interval '14 days';
  delete from public.activity_logs where created_at < now() - interval '365 days';
  delete from public.storage_janitor_runs where ran_at < now() - interval '180 days';
end $$;
revoke all on function private.prune_logs() from public, anon, authenticated;

do $$ begin
  perform cron.unschedule('prune-logs') where exists (select 1 from cron.job where jobname = 'prune-logs');
  perform cron.schedule('prune-logs', '40 3 * * *', 'select private.prune_logs()');
end $$;

-- GEREKSİZ İNDEKS: açıklamada iki ayrı trigram indeksi vardı. Arama (search_listings) yalnız
-- f_unaccent(description) indeksini (idx_listings_fold_desc) kullanıyor; düz description indeksini hiçbir
-- sorgu kullanmıyor (idx_scan 0, kod/SQL taraması). Trigram indeksi metnin 2-3 katı yer tutar ve her ilan
-- kaydında yazılır → ölçekte en büyük boşa harcama. Gerekirse: create index listings_description_trgm on
-- public.listings using gin (description gin_trgm_ops);
drop index if exists public.listings_description_trgm;
