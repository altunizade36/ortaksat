-- Profil "Hakkında" metni: ilan açıklamasıyla aynı kural — emoji/ok/süs işaretleri sessizce temizlenir.
-- Eski sürümün yazdığı "OrtakSat canlı kullanıcı profili." yer tutucusu (4 profilde, birinde kullanıcının metninin
-- önüne yapışmış) silinir; yalnız yer tutucudan ibaret olan "Hakkında" boşaltılır.
create or replace function private.clean_profile_bio()
returns trigger language plpgsql set search_path = '' as $$
begin
  if TG_OP = 'UPDATE' and new.bio is not distinct from old.bio then return new; end if;
  new.bio := nullif(private.strip_listing_decor(regexp_replace(coalesce(new.bio, ''), '^\s*ortaksat canlı kullanıcı profili\.?\s*', '', 'i')), '');
  return new;
end $$;
revoke all on function private.clean_profile_bio() from public, anon, authenticated;

drop trigger if exists profile_bio_clean on public.profiles;
create trigger profile_bio_clean
  before insert or update of bio on public.profiles
  for each row execute function private.clean_profile_bio();

update public.profiles set bio = nullif(private.strip_listing_decor(regexp_replace(bio, '^\s*ortaksat canlı kullanıcı profili\.?\s*', '', 'i')), '')
 where bio ~* '^\s*ortaksat canlı kullanıcı profili'
    or bio ~ U&'[\2190-\21FF\2300-\23FF\25A0-\25FF\2600-\27BF\2900-\297F\2B00-\2BFF\2AF7\2AF8\+01F000-\+01FAFF]';
