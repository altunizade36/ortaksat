-- KAYITLI ARAMA BİLDİRİMİ: kullanıcının kaydettiği aramaya uyan YENİ ilan yayınlanınca bildirim (uygulama içi +
-- anlık + e-posta mevcut boru hattından). Web (explore) ve uygulama (catalogue) filtre biçimlerinin ikisi de okunur.
-- Güvenli taraf: değerlendirilemeyen bir ölçüt varsa EŞLEŞMEZ (alakasız ilan bildirimi yerine sessizlik).

create or replace function private.tr_slug(t text)
returns text language sql immutable set search_path = '' as $$
  select trim(both '-' from regexp_replace(
    translate(lower(coalesce(t, '')), 'çğıöşüâîûİı', 'cgiosuaiuii'), '[^a-z0-9]+', '-', 'g'))
$$;

-- "1.500.000" / "1500" / "" → numeric (boşsa null)
create or replace function private.num_or_null(t text)
returns numeric language sql immutable set search_path = '' as $$
  select case when regexp_replace(coalesce(t, ''), '[^0-9]', '', 'g') = '' then null
              else regexp_replace(t, '[^0-9]', '', 'g')::numeric end
$$;

create or replace function private.saved_search_matches(s public.saved_searches, l public.listings)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  f jsonb := coalesce(s.filters, '{}'::jsonb);
  m jsonb := coalesce(f -> 'mobile', '{}'::jsonb);
  q text := lower(btrim(coalesce(s.q, '')));
  w text;
  cat text;
  pmin numeric; pmax numeric;
  comm numeric := case when l.commission_type = 'rate' then l.price * l.commission_value / 100 else l.commission_value end;
  rate numeric := case when l.commission_type = 'rate' then l.commission_value
                       when l.price > 0 then l.commission_value * 100 / l.price else 0 end;
  k text; v jsonb; r jsonb; n numeric;
  meaningful boolean := false;
begin
  -- Metin: her kelime ilanın arama metninde geçmeli (arama metni küçük harf + ASCII).
  if q <> '' then
    meaningful := true;
    foreach w in array regexp_split_to_array(private.tr_slug(q), '-') loop
      if char_length(w) >= 2 and position(w in coalesce(l.search_text, '')) = 0 then return false; end if;
    end loop;
  end if;

  -- Kategori: web "a>b>c" düğüm yolu, uygulama düğüm adresi → son öğe ilanın kategori yolunda olmalı.
  cat := nullif(coalesce(f ->> 'cat', ''), '');
  if cat is not null then
    meaningful := true;
    cat := (regexp_split_to_array(cat, '>'))[array_length(regexp_split_to_array(cat, '>'), 1)];
    if not (coalesce(l.attributes -> '_path', '[]'::jsonb) ? cat) then return false; end if;
  end if;

  -- Konum: web il adresi (slug) / uygulama il numarası.
  if nullif(f ->> 'province', '') is not null then
    meaningful := true;
    if private.tr_slug(split_part(coalesce(l.location, ''), '/', 1)) <> f ->> 'province' then return false; end if;
  end if;
  if (m -> 'loc' ->> 'provinceId') is not null then
    meaningful := true;
    if l.province_id is distinct from (m -> 'loc' ->> 'provinceId')::int then return false; end if;
  end if;

  -- Fiyat: web "min-max" / uygulama min, max (para birimi uygulamada seçiliyse aynı olmalı).
  if nullif(f ->> 'price', '') is not null then
    meaningful := true;
    pmin := private.num_or_null(split_part(f ->> 'price', '-', 1));
    pmax := private.num_or_null(split_part(f ->> 'price', '-', 2));
  else
    pmin := private.num_or_null(m ->> 'min');
    pmax := private.num_or_null(m ->> 'max');
    if pmin is not null or pmax is not null then meaningful := true; end if;
  end if;
  if pmin is not null and l.price < pmin then return false; end if;
  if pmax is not null and l.price > pmax then return false; end if;
  if nullif(m ->> 'currency', '') is not null and l.currency <> m ->> 'currency' then return false; end if;

  -- Ortak komisyonu alt sınırları.
  if coalesce(private.num_or_null(f ->> 'comm'), private.num_or_null(m ->> 'minCommission'), 0) > 0 then
    meaningful := true;
    if comm < coalesce(private.num_or_null(f ->> 'comm'), private.num_or_null(m ->> 'minCommission')) then return false; end if;
  end if;
  if coalesce(private.num_or_null(f ->> 'rate'), private.num_or_null(m ->> 'minRate'), 0) > 0 then
    meaningful := true;
    if rate < coalesce(private.num_or_null(f ->> 'rate'), private.num_or_null(m ->> 'minRate')) then return false; end if;
  end if;

  -- Kategori-özel seçimler: web attr {anahtar:[değerler]} / uygulama attrs {anahtar: değer | [değerler]}.
  for k, v in select key, value from jsonb_each(coalesce(f -> 'attr', '{}'::jsonb) || coalesce(m -> 'attrs', '{}'::jsonb)) loop
    if jsonb_typeof(v) = 'array' and jsonb_array_length(v) > 0 then
      meaningful := true;
      if not (v ? coalesce(l.attributes ->> k, '')) then return false; end if;
    elsif jsonb_typeof(v) = 'string' and v #>> '{}' not in ('', 'Tümü') then
      meaningful := true;
      if coalesce(l.attributes ->> k, '') <> v #>> '{}' then return false; end if;
    end if;
  end loop;
  -- Sayısal aralıklar: web num / uygulama ranges {anahtar:{min,max}}.
  for k, r in select key, value from jsonb_each(coalesce(f -> 'num', '{}'::jsonb) || coalesce(m -> 'ranges', '{}'::jsonb)) loop
    if private.num_or_null(r ->> 'min') is not null or private.num_or_null(r ->> 'max') is not null then
      meaningful := true;
      n := private.num_or_null(l.attributes ->> k);
      if n is null then return false; end if;
      if private.num_or_null(r ->> 'min') is not null and n < private.num_or_null(r ->> 'min') then return false; end if;
      if private.num_or_null(r ->> 'max') is not null and n > private.num_or_null(r ->> 'max') then return false; end if;
    end if;
  end loop;

  -- Yalnız ortaklığa açık.
  if coalesce(f ->> 'open', m ->> 'open', 'false') in ('true', '1') and l.partnership_mode = 'none' then return false; end if;

  -- Hiçbir ölçütü olmayan "boş" kayıt her ilana uyardı → bildirim yok.
  return meaningful;
end $$;

create or replace function public.notify_saved_search_new_listing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Yalnız İLK yayın (takipçi bildirimiyle aynı kural): doğrudan aktif INSERT veya taslak/inceleme → aktif.
  if new.status = 'active' and (tg_op = 'INSERT' or old.status in ('draft', 'pending_review')) then
    insert into public.notifications (user_id, type, title, body, metadata)
    select distinct on (s.user_id) s.user_id, 'saved_search', 'Kayıtlı aramana uyan yeni ilan',
           format('"%s" ilanı kayıtlı aramanla eşleşti.', private.display_listing_title(new.title)),
           jsonb_build_object('listingId', new.id, 'savedSearchId', s.id)
    from public.saved_searches s
    where s.user_id <> new.owner_id
      and private.saved_search_matches(s, new)
      -- Bildirim yağmuru olmasın: kullanıcı başına 3 saatte en çok 1, günde en çok 10.
      and not exists (select 1 from public.notifications n where n.user_id = s.user_id and n.type = 'saved_search' and n.created_at > now() - interval '3 hours')
      and (select count(*) from public.notifications n where n.user_id = s.user_id and n.type = 'saved_search' and n.created_at > now() - interval '24 hours') < 10
    order by s.user_id, s.created_at;
  end if;
  return new;
exception when others then
  -- Bildirim hatası ilan yayınını ASLA bozmaz.
  return new;
end $$;

drop trigger if exists trg_notify_saved_search_new_listing on public.listings;
create trigger trg_notify_saved_search_new_listing
  after insert or update of status on public.listings
  for each row execute function public.notify_saved_search_new_listing();

-- Bildirim ayarı: "saved_search" İlan Bildirimleri grubunda (istemcideki eşlemeyle aynı).
create or replace function public.mobile_notification_enabled(prefs jsonb, kind text)
 returns boolean
 language sql
 immutable
 set search_path to ''
as $function$
select coalesce(prefs->>'notify_all_off','false')<>'true'
 and coalesce(prefs->>('notify_'||case
   when kind='message' then 'messages'
   when kind in ('application','lead','sale','payout') then 'partnerships'
   when kind in ('review','price_drop','sold','offer','question','saved_search') then 'listings'
   else 'system' end),'true')<>'false'
 and coalesce(prefs->>('notify_type_'||kind),'true')<>'false'
$function$;
