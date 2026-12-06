-- Bakım/veri düzeltmesi (ör. süs karakteri temizliği) satıcının "İlan geçmişi"ne yazılmasın:
-- elle yapılan düzeltmeler işlem başında  set local ortaksat.maintenance = 'on';  ile işaretlenir.
-- XML/feed eşitlemesi gibi kullanıcı adına çalışan gerçek değişiklikler etkilenmez (bayrak yalnız elle açılır).
create or replace function private.record_listing_changes()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_old_photos int := coalesce(array_length(old.ad_assets, 1), 0); v_new_photos int := coalesce(array_length(new.ad_assets, 1), 0);
begin
  if coalesce(current_setting('ortaksat.maintenance', true), '') = 'on' then return new; end if;
  -- Taslak / inceleme aşamasındaki düzenlemeler geçmiş değildir; yalnız yayına girmiş ilan.
  if old.status::text not in ('active', 'paused', 'sold') and new.status::text not in ('active', 'paused', 'sold') then return new; end if;
  if new.deleted_at is not null then return new; end if;
  if new.title is distinct from old.title then
    perform private.log_listing_change(new.id, 'title', jsonb_build_object('from', left(coalesce(old.title, ''), 90), 'to', left(coalesce(new.title, ''), 90)));
  end if;
  if new.description is distinct from old.description then
    perform private.log_listing_change(new.id, 'description', '{}'::jsonb);
  end if;
  if v_new_photos <> v_old_photos or new.cover_image_url is distinct from old.cover_image_url then
    perform private.log_listing_change(new.id, 'photos', jsonb_build_object('from', v_old_photos, 'to', v_new_photos));
  end if;
  if new.stock_count is distinct from old.stock_count then
    perform private.log_listing_change(new.id, 'stock', jsonb_build_object('from', old.stock_count, 'to', new.stock_count));
  end if;
  if new.commission_type is distinct from old.commission_type or new.commission_value is distinct from old.commission_value then
    perform private.log_listing_change(new.id, 'commission', jsonb_build_object(
      'from', jsonb_build_object('type', old.commission_type, 'value', old.commission_value),
      'to', jsonb_build_object('type', new.commission_type, 'value', new.commission_value)));
  end if;
  if new.location is distinct from old.location then
    perform private.log_listing_change(new.id, 'location', jsonb_build_object('from', left(coalesce(old.location, ''), 80), 'to', left(coalesce(new.location, ''), 80)));
  end if;
  if new.status is distinct from old.status and new.status::text in ('active', 'paused', 'sold') then
    insert into public.listing_change_log (listing_id, kind, detail)
    values (new.id, 'status', jsonb_build_object('from', old.status::text, 'to', new.status::text));
  end if;
  return new;
exception when others then
  return new; -- geçmiş kaydı ilan güncellemesini ASLA bozmaz
end; $$;

