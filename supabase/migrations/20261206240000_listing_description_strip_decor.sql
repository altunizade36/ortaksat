-- İLAN AÇIKLAMASI: emoji / ok / süs işareti temizliği (başlıkta bunlar zaten yasak: private.validate_listing_title).
-- Açıklamada reddetmek yerine SESSİZCE temizlenir (uzun metni baştan yazdırmamak için). ®, ™, ©, •, –, … ve satır
-- yapısı korunur. Yeni ilan, düzenleme, toplu/XML içe aktarma aynı tetikleyiciden geçer.
create or replace function private.strip_listing_decor(p text)
returns text language sql immutable set search_path = '' as $$
  select case when p is null then null else
    btrim(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            regexp_replace(
              p,
              -- oklar, teknik/çeşitli semboller, dingbat (✅ ✔ ✨), ek oklar, ⫷⫸, varyasyon seçicileri,
              -- birleştirici (ZWJ), birleşik işaretler, emoji blokları (bayrak harfleri dahil)
              U&'[\2190-\21FF\2300-\23FF\25A0-\25FF\2600-\27BF\2900-\297F\2B00-\2BFF\2AF7\2AF8\FE00-\FE0F\200D\20D0-\20FF\+01F000-\+01FAFF]',
              '', 'g'),
            '[ \t]{2,}', ' ', 'g'),          -- kalan çift boşluk
          '(^|\n)[ \t]+', '\1', 'g'),        -- satır başı boşluğu
        '\n{3,}', E'\n\n', 'g'),             -- üçten fazla boş satır
      E' \t\n')
  end
$$;
revoke all on function private.strip_listing_decor(text) from public, anon, authenticated;

create or replace function private.clean_listing_description()
returns trigger language plpgsql set search_path = '' as $$
begin
  if TG_OP = 'UPDATE' and new.description is not distinct from old.description then return new; end if;
  new.description := private.strip_listing_decor(new.description);
  return new;
end $$;
revoke all on function private.clean_listing_description() from public, anon, authenticated;

drop trigger if exists listing_description_clean on public.listings;
create trigger listing_description_clean
  before insert or update of description on public.listings
  for each row execute function private.clean_listing_description();
