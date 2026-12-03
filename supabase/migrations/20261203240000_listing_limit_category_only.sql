-- KULLANICI KARARI 2026-12-03: ilan vermede kimseye sınır yok. YALNIZ hedefli hesapta (listing_quota_overrides)
-- aynı kategoride 1 açık ilan + aynı başlığı tekrar verememe. Toplam ilan sınırı (max_open) kaldırıldı (null = yok).
-- Önceki sürüm toplam sınır null iken erken dönüyor, kategori kuralını hiç denetlemiyordu → yeniden düzenlendi.
alter table public.listing_quota_overrides alter column max_open drop not null;
update public.listing_quota_overrides set max_open = null, updated_at = now()
  where user_id = '5e576936-7eed-4f68-a91c-67078b9e1ce4';

create or replace function private.enforce_listing_open_limit()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_has_override boolean;
  v_limit int;
  v_cat_limit int;
  v_used int;
  v_cat_used int;
  v_open constant text[] := array['active','pending_review','paused','draft'];
  v_entering boolean;
  v_cat_changed boolean;
begin
  if new.owner_id is null or not (new.status::text = any(v_open)) then
    return new;
  end if;
  if auth.uid() is not null and public.is_admin() then
    return new;
  end if;

  -- Kural yalnız hedefli hesaplara: kaydı olmayan herkes SINIRSIZ.
  select true, o.max_open, o.max_per_category into v_has_override, v_limit, v_cat_limit
    from public.listing_quota_overrides o
    where o.user_id = new.owner_id
      and not exists (select 1 from public.profiles p where p.id = o.user_id and p.role in ('moderator','admin','super_admin'));
  if v_has_override is not true then
    return new;
  end if;

  v_entering := tg_op = 'INSERT' or not (old.status::text = any(v_open));
  v_cat_changed := tg_op = 'UPDATE' and new.category is distinct from old.category;
  if not v_entering and not v_cat_changed then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtext('listing_open_limit:' || new.owner_id::text));

  if v_entering and exists (
    select 1 from public.listings
    where owner_id = new.owner_id
      and id <> new.id
      and status::text = any(v_open)
      and private.normalize_listing_title(title) = private.normalize_listing_title(new.title)
  ) then
    raise exception 'Bu ilan zaten yayında. Aynı ilanı tekrar veremezsiniz; mevcut ilanınızı düzenleyebilirsiniz.'
      using errcode = 'P0001', hint = 'duplicate_listing';
  end if;

  if v_entering and v_limit is not null then
    select count(*) into v_used from public.listings
      where owner_id = new.owner_id and id <> new.id and status::text = any(v_open);
    if v_used >= v_limit then
      raise exception 'İlan sınırına ulaştınız (% / %). Yeni ilan vermek için yayındaki ilanlarınızdan birini kaldırın ya da Satıldı olarak işaretleyin.', v_used, v_limit
        using errcode = 'P0001', hint = 'listing_limit';
    end if;
  end if;
  if v_cat_limit is not null then
    select count(*) into v_cat_used from public.listings
      where owner_id = new.owner_id and id <> new.id and status::text = any(v_open)
        and category is not distinct from new.category;
    if v_cat_used >= v_cat_limit then
      raise exception 'Bu kategoride zaten ilanınız var. Aynı kategoride yeni ilan veremezsiniz; mevcut ilanınızı düzenleyebilirsiniz.'
        using errcode = 'P0001', hint = 'category_limit';
    end if;
  end if;

  return new;
end;
$function$;

-- Kota bilgisi: kategori kuralı toplam sınırdan bağımsız okunur (istemci formu doldurtmadan uyarır).
create or replace function public.my_listing_quota()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_limit int;
  v_cat int;
  v_used int;
  v_full jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    return null;
  end if;
  select o.max_open, o.max_per_category into v_limit, v_cat
    from public.listing_quota_overrides o
    where o.user_id = v_uid
      and not exists (select 1 from public.profiles p where p.id = o.user_id and p.role in ('moderator','admin','super_admin'));
  select count(*) into v_used from public.listings
    where owner_id = v_uid and status::text in ('active','pending_review','paused','draft');
  if v_cat is not null then
    select coalesce(jsonb_agg(category), '[]'::jsonb) into v_full from (
      select category from public.listings
      where owner_id = v_uid and status::text in ('active','pending_review','paused','draft') and category is not null
      group by category having count(*) >= v_cat
    ) s;
  end if;
  return jsonb_build_object(
    'used', v_used,
    'limit', v_limit,
    'remaining', case when v_limit is null then null else greatest(v_limit - v_used, 0) end,
    'per_category', v_cat,
    'full_categories', v_full
  );
end;
$function$;
