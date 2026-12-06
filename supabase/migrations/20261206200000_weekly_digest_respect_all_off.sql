-- Haftalık özet: "Tüm bildirimleri kapat" diyen kullanıcıya da gönderilmez (ayar ekranındaki ana anahtar).
create or replace function private.send_weekly_digests()
returns integer language plpgsql security definer set search_path = public as $$
declare r record; v_n integer := 0; parts text[];
begin
  for r in
    with u as (
      select p.id from public.profiles p
       where p.status::text = 'active' and coalesce(p.preferences ->> 'weeklyDigest', 'true') <> 'false'
         and coalesce(p.preferences ->> 'notify_all_off', 'false') <> 'true'
    )
    select u.id,
      (select count(*) from public.listing_views v join public.listings l on l.id = v.listing_id
         where l.owner_id = u.id and v.viewed_on >= current_date - 7) as views,
      (select count(*) from public.messages m where m.receiver_id = u.id and m.created_at > now() - interval '7 days' and m.deleted_at is null) as msgs,
      (select count(*) from public.partnerships pp join public.listings l on l.id = pp.listing_id
         where l.owner_id = u.id and pp.created_at > now() - interval '7 days') as apps,
      (select count(*) from public.leads ld join public.partnerships pp on pp.id = ld.partnership_id
         where pp.partner_id = u.id and ld.created_at > now() - interval '7 days') as leads,
      (select count(*) from public.listings l where l.owner_id = u.id and l.status = 'active' and l.deleted_at is null) as active_listings
    from u
  loop
    if r.views + r.msgs + r.apps + r.leads = 0 then continue; end if;
    parts := array[]::text[];
    if r.views > 0 then parts := parts || (r.views || ' ilan görüntülenmesi'); end if;
    if r.msgs > 0 then parts := parts || (r.msgs || ' yeni mesaj'); end if;
    if r.apps > 0 then parts := parts || (r.apps || ' ortaklık başvurusu'); end if;
    if r.leads > 0 then parts := parts || (r.leads || ' müşteri talebi'); end if;
    insert into public.notifications (user_id, type, title, body, metadata)
    values (r.id, 'system', 'Haftalık özetin', 'Son 7 günde: ' || array_to_string(parts, ' · ') || '.',
            jsonb_build_object('kind', 'weekly_digest', 'views', r.views, 'messages', r.msgs, 'applications', r.apps, 'leads', r.leads, 'activeListings', r.active_listings));
    v_n := v_n + 1;
  end loop;
  return v_n;
end; $$;
revoke execute on function private.send_weekly_digests() from public, anon, authenticated;
