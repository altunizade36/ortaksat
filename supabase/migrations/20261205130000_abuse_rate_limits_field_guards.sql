-- 2026-12-05 kötüye kullanım turu (e2e/zz-security-abuse.spec.ts) bulguları:
--  * Sel: dakikada 60 mesaj, aynı ilana 25 şikâyet, 20 destek talebi, 25 soru, girişsiz 30 bülten kaydı.
--  * Profil: avatar/kapak dış siteden (izleme pikseli), kullanıcı adı "admin", biyografide <script> / 20.000 karakter.
--  * İlan: başlıkta cep telefonu, 200 KB açıklama. İlan kapağı yalnız https:// olmalı (toplu ilan / XML
--    tedarikçi görsel bağlantısını BİLEREK dış adresle saklar; javascript:/data:/http: düşer).
-- Toplu ilan (XML / Excel) saatte 2000 sınırıyla BİLEREK serbest kalır.
-- Gerçek veri denetimi: en yoğun kullanıcı dk'da 2 mesaj; en uzun açıklama 3998, biyografi 676; başlıkta telefon 0;
-- görseller yalnız proje deposu + Google profil fotoğrafı → mevcut kayıtların hiçbiri etkilenmez.
-- Idempotent.

-- 1) SEL SINIRLARI (mevcut private.throttle_inserts: yönetici ve sunucu muaf) -----------------------------
drop trigger if exists trg_throttle_messages_burst on public.messages;
create trigger trg_throttle_messages_burst before insert on public.messages
  for each row execute function private.throttle_inserts('sender_id', '20', '60');

drop trigger if exists trg_throttle_support on public.support_tickets;
create trigger trg_throttle_support before insert on public.support_tickets
  for each row execute function private.throttle_inserts('user_id', '5', '3600');

drop trigger if exists trg_throttle_questions on public.listing_questions;
create trigger trg_throttle_questions before insert on public.listing_questions
  for each row execute function private.throttle_inserts('asker_id', '20', '3600');

-- Aynı ilana / kullanıcıya aynı kişiden 24 saatte tek şikâyet; aynı ilana kişi başı saatte 5 soru.
create or replace function private.guard_duplicate_report()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if exists (
    select 1 from public.reports r
    where r.reporter_id = new.reporter_id
      and r.created_at > now() - interval '24 hours'
      and ((new.listing_id is not null and r.listing_id = new.listing_id)
        or (new.listing_id is null and new.reported_user_id is not null and r.listing_id is null and r.reported_user_id = new.reported_user_id))
  ) then
    raise exception 'Bu ilanı/kullanıcıyı zaten şikâyet ettin; ekibimiz inceliyor.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_duplicate_report on public.reports;
create trigger trg_guard_duplicate_report before insert on public.reports
  for each row execute function private.guard_duplicate_report();

create or replace function private.guard_question_per_listing()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n int;
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  select count(*) into v_n from public.listing_questions
    where listing_id = new.listing_id and asker_id = new.asker_id and created_at > now() - interval '1 hour';
  if v_n >= 5 then
    raise exception 'Bu ilana kısa sürede çok soru sordun; satıcının yanıtını bekle.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_question_per_listing on public.listing_questions;
create trigger trg_guard_question_per_listing before insert on public.listing_questions
  for each row execute function private.guard_question_per_listing();

-- Bülten: girişsiz yazılabildiği için kişi bazlı sayılamaz → genel tavan (10 dk'da 20 kayıt).
create or replace function private.throttle_newsletter()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n int;
begin
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') or public.is_admin() then return new; end if;
  select count(*) into v_n from public.newsletter_subscribers where created_at > now() - interval '10 minutes';
  if v_n >= 20 then
    raise exception 'Şu anda çok fazla kayıt isteği var; lütfen birkaç dakika sonra tekrar dene.' using errcode = 'P0001';
  end if;
  new.email := lower(btrim(new.email));
  new.created_at := now();
  return new;
end $$;
drop trigger if exists trg_throttle_newsletter on public.newsletter_subscribers;
create trigger trg_throttle_newsletter before insert on public.newsletter_subscribers
  for each row execute function private.throttle_newsletter();

-- 2) GÖRSEL ADRESLERİ: yalnız proje deposu (+ Google/Apple profil fotoğrafı) ---------------------------------
create or replace function private.is_trusted_media_url(p_url text, p_allow_social boolean)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select p_url ~ '^https://akyzzdwbzgsnhdircuce\.supabase\.co/storage/v1/(object|render/image)/(public|sign)/[^\s"''<>]+$'
      or (p_allow_social and p_url ~ '^https://[a-z0-9-]+\.googleusercontent\.com/[^\s"''<>]+$')
$$;

-- avatar + kapak: dış adres sessizce boşaltılır (kayıt/Google girişini bozmamak için hata atılmaz).
create or replace function private.sanitize_profile_media()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.avatar_url is not null and (new.avatar_url = '' or not private.is_trusted_media_url(new.avatar_url, true)) then
    new.avatar_url := null;
  end if;
  if new.cover_url is not null and (new.cover_url = '' or not private.is_trusted_media_url(new.cover_url, false)) then
    new.cover_url := null;
  end if;
  return new;
end $$;
drop trigger if exists trg_sanitize_profile_media on public.profiles;
create trigger trg_sanitize_profile_media
  before insert or update of avatar_url, cover_url on public.profiles
  for each row execute function private.sanitize_profile_media();

-- 3) PROFİL METİN ALANLARI: kullanıcı adı + biyografi ---------------------------------------------------------
create or replace function private.guard_profile_fields()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if new.username is distinct from (case when tg_op = 'UPDATE' then old.username end) and new.username is not null then
    new.username := lower(btrim(new.username));
    if new.username = '' then
      new.username := null;
    elsif new.username !~ '^[a-z0-9_]{3,30}$' then
      raise exception '3–30 karakter; küçük harf, rakam ve alt çizgi kullan.' using errcode = '22023';
    elsif new.username ~ '(admin|yonetici|moderator|moderasyon|ortaksat|destek|support|root|official|resmi|staff|guvenlik|security|sistem|system)' then
      raise exception 'Bu kullanıcı adı yönetici, destek ya da OrtakSat ekibi izlenimi verdiği için kullanılamaz.' using errcode = '22023';
    end if;
  end if;
  if new.bio is distinct from (case when tg_op = 'UPDATE' then old.bio end) and new.bio is not null then
    if char_length(new.bio) > 1000 then
      raise exception 'Hakkında yazısı en fazla 1000 karakter olabilir.' using errcode = '22023';
    end if;
    if new.bio ~* '<\s*/?\s*(script|iframe|img|svg|object|embed|style|a|link|meta|form|input)[\s>/]' or new.bio ~* '(javascript|vbscript|data)\s*:' then
      raise exception 'Hakkında yazısına kod veya HTML eklenemez.' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_profile_fields on public.profiles;
create trigger trg_guard_profile_fields
  before insert or update of username, bio on public.profiles
  for each row execute function private.guard_profile_fields();

-- 4) İLAN: kapak adresi (yalnız https), başlıkta telefon, açıklama uzunluğu ---------------------------------------------------
create or replace function private.guard_listing_content()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if new.cover_image_url is not null and new.cover_image_url is distinct from (case when tg_op = 'UPDATE' then old.cover_image_url end)
     and (new.cover_image_url = '' or new.cover_image_url !~ '^https://[a-z0-9.-]+\.[a-z]{2,}(:[0-9]+)?/[^\s"''<>`]*$') then
    new.cover_image_url := null;
  end if;
  if new.title is distinct from (case when tg_op = 'UPDATE' then old.title end)
     and coalesce(new.title, '') ~ '(^|[^0-9])(\+?90[ .-]?|0)?\(?5[0-9]{2}\)?[ .-]?[0-9]{3}[ .-]?[0-9]{2}[ .-]?[0-9]{2}([^0-9]|$)' then
    raise exception 'Başlığa telefon numarası yazılamaz; alıcılar sana mesajla ulaşır.' using errcode = '22023';
  end if;
  if new.description is distinct from (case when tg_op = 'UPDATE' then old.description end)
     and char_length(coalesce(new.description, '')) > 5000 then
    raise exception 'Açıklama en fazla 5000 karakter olabilir.' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_listing_content on public.listings;
create trigger trg_guard_listing_content
  before insert or update of cover_image_url, title, description on public.listings
  for each row execute function private.guard_listing_content();

revoke all on function private.guard_duplicate_report() from public, anon, authenticated;
revoke all on function private.guard_question_per_listing() from public, anon, authenticated;
revoke all on function private.throttle_newsletter() from public, anon, authenticated;
revoke all on function private.guard_profile_fields() from public, anon, authenticated;
revoke all on function private.guard_listing_content() from public, anon, authenticated;
revoke all on function private.sanitize_profile_media() from public, anon, authenticated;
revoke all on function private.is_trusted_media_url(text, boolean) from public, anon, authenticated;
