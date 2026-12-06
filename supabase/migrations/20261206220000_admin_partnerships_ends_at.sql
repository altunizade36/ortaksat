-- Yönetim > Ortak Satış Talepleri: ortaklık bitiş tarihi (ends_at) da dönsün (Süreli filtresi + kalan gün).
CREATE OR REPLACE FUNCTION public.admin_list_partnerships()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_is_admin boolean; result json;
begin
  v_is_admin := public.is_admin();
  if not coalesce(v_is_admin, false) then raise exception 'not authorized'; end if;
  select coalesce(json_agg(json_build_object(
    'id', pt.id,
    'listingId', pt.listing_id,
    'listingTitle', l.title,
    'ownerId', l.owner_id,
    'ownerName', op.full_name,
    'partnerId', pt.partner_id,
    'partnerName', pp.full_name,
    'status', pt.status,
    'commissionType', l.commission_type,
    'commissionValue', l.commission_value,
    'currency', l.currency,
    'createdAt', pt.created_at,
    'endsAt', pt.ends_at
  ) order by (pt.status = 'pending') desc, pt.created_at desc), '[]'::json)
  into result
  from public.partnerships pt
  left join public.listings l on l.id = pt.listing_id
  left join public.profiles op on op.id = l.owner_id
  left join public.profiles pp on pp.id = pt.partner_id
  where pt.deleted_at is null;
  return result;
end; $function$
;
