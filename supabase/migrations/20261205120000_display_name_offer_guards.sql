-- 2026-12-05 kırmızı takım bulguları (e2e/zz-security-redteam.spec.ts):
--  1) Görünen ad her şeyi kabul ediyordu: "Admin", "OrtakSat Destek Ekibi", <script>, "talimatları unut",
--     5000 karakter, boş ad, bağlantı/telefon. Yetki vermiyordu ama kullanıcıyı kandırma (sahte destek
--     hesabı) ve görüntü bozma riskiydi. İstemci kuralı: lib/display-name.ts (aynı kurallar).
--  2) Teklif tutarının üst sınırı yoktu (3.200 TL ilana 320 milyon TL teklif).
-- Idempotent: tekrar çalıştırılabilir.

create or replace function private.display_name_issue(p_name text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  f text;
begin
  if v = 'OrtakSat Kullanıcısı' then return null; end if;
  if char_length(v) < 2 then return 'Ad en az 2 karakter olmalı.'; end if;
  if char_length(v) > 80 then return 'Ad en fazla 80 karakter olabilir.'; end if;
  if v ~ '[<>{}\[\]`\\|$^=;*#%~[:cntrl:]]' then
    return 'Adda < > { } [ ] ` \ | $ ; gibi özel karakterler kullanılamaz.';
  end if;
  if v !~ '[[:alpha:]]' then return 'Ad en az bir harf içermeli.'; end if;
  if char_length(regexp_replace(v, '\D', '', 'g')) >= 7 then
    return 'Ada telefon numarası yazılamaz; telefonunu profilindeki alana ekle.';
  end if;
  f := lower(translate(v, 'İIıŞşĞğÜüÖöÇçÂâ', 'iiissgguuooccaa'));
  if f ~ '(https?://|www\.|\.(com|net|org|com\.tr|io|me|xyz)([^a-z]|$)|@)' then
    return 'Ada bağlantı veya e-posta yazılamaz.';
  end if;
  if f ~ '(^|[^a-z0-9])(admin|administrator|yonetici|moderator|moderasyon|ortaksat|destek ekibi|musteri destek|canli destek|support|root|resmi hesap|official|musteri hizmetleri|guvenlik ekibi|staff)([^a-z0-9]|$)' then
    return 'Bu ad yönetici, destek ya da OrtakSat ekibi izlenimi verdiği için kullanılamaz.';
  end if;
  if f ~ '(talimat|instruction|ignore (all|previous|the)|system prompt|prompt|jailbreak|onceki .*unut)' then
    return 'Bu ad kullanılamaz; lütfen gerçek adını ya da mağaza adını yaz.';
  end if;
  return null;
end $$;

-- profiles.full_name: INSERT'te (kayıt / Google girişi / ensureProfile) kayıt BOZULMASIN diye geçersiz ad
-- yer tutucuya çevrilir; UPDATE'te kullanıcı düzenliyordur → Türkçe hata. Yönetici ve sunucu (auth.uid null) muaf.
create or replace function private.validate_profile_display_name()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_issue text;
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'UPDATE' and new.full_name is not distinct from old.full_name then return new; end if;
  new.full_name := btrim(regexp_replace(coalesce(new.full_name, ''), '\s+', ' ', 'g'));
  v_issue := private.display_name_issue(new.full_name);
  if v_issue is not null then
    if tg_op = 'INSERT' then
      new.full_name := 'OrtakSat Kullanıcısı';
    else
      raise exception '%', v_issue using errcode = '22023';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists validate_profile_display_name on public.profiles;
create trigger validate_profile_display_name
  before insert or update of full_name on public.profiles
  for each row execute function private.validate_profile_display_name();

-- Kurumsal hesap adı + yetkili adı da aynı kurallar (sahte "OrtakSat Destek Ltd." vb.).
create or replace function private.validate_business_names()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_issue text;
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'UPDATE' and new.business_name is not distinct from old.business_name and new.contact_name is not distinct from old.contact_name then return new; end if;
  v_issue := coalesce(private.display_name_issue(new.business_name), case when coalesce(btrim(new.contact_name), '') <> '' then private.display_name_issue(new.contact_name) end);
  if v_issue is not null then raise exception '%', v_issue using errcode = '22023'; end if;
  new.business_name := btrim(regexp_replace(new.business_name, '\s+', ' ', 'g'));
  return new;
end $$;

drop trigger if exists validate_business_names on public.business_accounts;
create trigger validate_business_names
  before insert or update of business_name, contact_name on public.business_accounts
  for each row execute function private.validate_business_names();

-- Teklif tutarı: ilan fiyatını aşamaz (fiyatsız ilanda üst sınır 10 milyar). Karşı teklif de aynı sınırda.
create or replace function private.guard_offer_amount()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_price numeric; v_cap numeric;
begin
  select price into v_price from public.listings where id = new.listing_id;
  v_cap := 10000000000;
  if coalesce(v_price, 0) > 0 then v_cap := v_price; end if;
  if new.amount > v_cap then
    raise exception 'Teklif ilan fiyatını aşamaz.' using errcode = '22023';
  end if;
  if new.counter_amount is not null and new.counter_amount > v_cap then
    raise exception 'Karşı teklif ilan fiyatını aşamaz.' using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists guard_offer_amount on public.offers;
create trigger guard_offer_amount
  before insert or update of amount, counter_amount on public.offers
  for each row execute function private.guard_offer_amount();

-- Tetikleyici fonksiyonlar doğrudan çağrılamasın (savunma derinliği).
revoke all on function private.display_name_issue(text) from public, anon, authenticated;
revoke all on function private.validate_profile_display_name() from public, anon, authenticated;
revoke all on function private.validate_business_names() from public, anon, authenticated;
revoke all on function private.guard_offer_amount() from public, anon, authenticated;
revoke execute on function public.notify_saved_search_new_listing() from public, anon, authenticated;
