-- İlan yayına girince / başlığı değişince / yayından kalkınca adresi IndexNow'a (Bing, Yandex, Seznam…)
-- bildirir. Eskiden bildirim YALNIZ web yayını (deploy) sırasında scripts/indexnow.mjs ile gidiyordu →
-- iki yayın arasında açılan ilanlar arama motorlarına günlerce bildirilmiyordu.
-- Tetikleyici sunucu tarafında olduğu için web, mobil web, uygulama, toplu yükleme ve XML akışı hepsi kapsanır.
-- Görüntülenme sayacı, mağaza sırası, fiyat eşitlemesi gibi sık güncellemeler BİLDİRİM YAPMAZ (yalnız
-- durum geçişi ve başlık değişimi). pg_net eşzamansızdır: ilan kaydını yavaşlatmaz, hata kaydı bozmaz.
-- Anahtar dosyası: https://www.ortaksat.com/c9960a5a57f68fb0719edae8dfc9e0e8.txt (public/).

create or replace function public.indexnow_ping_listing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_was_active boolean := tg_op = 'UPDATE' and old.status = 'active';
  v_is_active boolean := new.status = 'active';
begin
  if (v_is_active and not v_was_active)
     or (v_was_active and not v_is_active)
     or (v_is_active and v_was_active and old.title is distinct from new.title) then
    begin
      perform net.http_get(
        url := 'https://api.indexnow.org/indexnow',
        params := jsonb_build_object(
          'url', 'https://www.ortaksat.com/ilan/' || new.id::text,
          'key', 'c9960a5a57f68fb0719edae8dfc9e0e8'
        ),
        timeout_milliseconds := 5000
      );
    exception when others then
      -- Bildirim asla ilan kaydını engellemesin.
      null;
    end;
  end if;
  return new;
end;
$$;

revoke all on function public.indexnow_ping_listing() from public, anon, authenticated;

drop trigger if exists trg_indexnow_ping_listing on public.listings;
create trigger trg_indexnow_ping_listing
  after insert or update of status, title on public.listings
  for each row execute function public.indexnow_ping_listing();
