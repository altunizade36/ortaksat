-- SATICININ YANIT SÜRESİ: "Genelde 1 saat içinde yanıt verir" güven işareti (Sahibinden/Airbnb tarzı).
-- Son 90 günde satıcıya (ilan sahibine) GELEN konuşmalarda, karşı tarafın ilk mesajından satıcının ilk yanıtına
-- geçen süre. Yalnız kaba aralık döner (mesaj içeriği/sayısı sızmaz); en az 3 konuşma yoksa null (yanıltıcı olmasın).
-- Yanıtlanmayan konuşmalar oranı düşürür; oran %50'nin altındaysa da null (iyi görünmeyen işaret basılmaz).
create or replace function public.seller_response_stats(p_id uuid)
returns table(bucket text, rate int, sample int)
language sql
stable
security definer
set search_path = public
as $$
  with conv as (
    select c.id,
      (select min(m.created_at) from public.messages m where m.conversation_id = c.id and m.sender_id <> p_id and m.deleted_at is null) as asked_at
    from public.conversations c
    where c.seller_id = p_id and c.created_at > now() - interval '90 days'
  ), timed as (
    select conv.asked_at,
      (select min(m.created_at) from public.messages m where m.conversation_id = conv.id and m.sender_id = p_id and m.created_at >= conv.asked_at) as replied_at
    from conv where conv.asked_at is not null
  ), agg as (
    select count(*)::int as n,
      count(replied_at)::int as answered,
      percentile_cont(0.5) within group (order by extract(epoch from replied_at - asked_at)) filter (where replied_at is not null) as median_s
    from timed
  )
  select case
      when median_s <= 3600 then 'hour'
      when median_s <= 6 * 3600 then 'hours'
      when median_s <= 86400 then 'day'
      else 'days' end,
    round(100.0 * answered / n)::int,
    n
  from agg, public.profiles p
  where p.id = p_id and p.status::text = 'active'
    and n >= 3 and answered * 2 >= n;
$$;

revoke all on function public.seller_response_stats(uuid) from public;
grant execute on function public.seller_response_stats(uuid) to anon, authenticated;
