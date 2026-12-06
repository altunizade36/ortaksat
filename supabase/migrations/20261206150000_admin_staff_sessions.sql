-- YÖNETİCİ OTURUM DENETİMİ (2026-12-06): süper yönetici kimde panel kilidi açık, kim hatalı kod denedi görür;
-- açık kilitleri uzaktan kapatabilir ve hatalı deneme kilidini kaldırabilir. Her işlem kodla + kayda geçer.

create or replace function public.admin_staff_sessions()
returns json language plpgsql stable security definer set search_path = public, private as $$
begin
  if not public.is_super_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return json_build_object(
    'unlocks', coalesce((
      select json_agg(json_build_object(
        'user_id', u.user_id, 'name', p.full_name, 'role', p.role,
        'created_at', u.created_at, 'expires_at', u.expires_at,
        'mine', (u.user_id = auth.uid() and u.session_id = private.current_session_id())
      ) order by u.created_at desc)
      from private.admin_unlocks u join public.profiles p on p.id = u.user_id
      where u.expires_at > now()), '[]'::json),
    'attempts', coalesce((
      select json_agg(json_build_object(
        'user_id', a.user_id, 'name', p.full_name, 'role', p.role,
        'fails', a.fails, 'locked_until', case when a.locked_until > now() then a.locked_until end, 'last_at', a.last_at
      ) order by a.last_at desc)
      from private.admin_pin_attempts a left join public.profiles p on p.id = a.user_id
      where a.fails > 0 and a.last_at > now() - interval '7 days'), '[]'::json),
    'staff', coalesce((
      select json_agg(json_build_object('user_id', p.id, 'name', p.full_name, 'role', p.role) order by p.role desc, p.full_name)
      from public.profiles p where p.role in ('moderator','admin','super_admin') and p.status = 'active'), '[]'::json)
  );
end; $$;

-- p_action: 'revoke_others' (benim bu oturumum dışındaki TÜM açık kilitler) | 'revoke_user' (p_user'ın tüm kilitleri)
--           | 'clear_attempts' (p_user'ın hatalı deneme sayacı ve kilidi)
create or replace function public.admin_staff_session_action(p_action text, p_pin text, p_user uuid default null)
returns json language plpgsql security definer set search_path = public, private as $$
declare v_res text; v_n integer := 0;
begin
  if not public.is_super_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_action not in ('revoke_others', 'revoke_user', 'clear_attempts') then return json_build_object('ok', false, 'error', 'action'); end if;
  if p_action <> 'revoke_others' and p_user is null then return json_build_object('ok', false, 'error', 'user'); end if;
  v_res := private.verify_admin_pin(p_pin);
  if v_res <> 'ok' then
    return json_build_object('ok', false, 'error', v_res,
      'locked_until', (select locked_until from private.admin_pin_attempts where user_id = auth.uid()),
      'left', greatest(0, 5 - coalesce((select fails from private.admin_pin_attempts where user_id = auth.uid()), 0)));
  end if;
  if p_action = 'revoke_others' then
    delete from private.admin_unlocks where not (user_id = auth.uid() and session_id = private.current_session_id());
    get diagnostics v_n = row_count;
  elsif p_action = 'revoke_user' then
    delete from private.admin_unlocks where user_id = p_user and not (user_id = auth.uid() and session_id = private.current_session_id());
    get diagnostics v_n = row_count;
  else
    delete from private.admin_pin_attempts where user_id = p_user;
    get diagnostics v_n = row_count;
  end if;
  perform private.admin_audit('staff.' || p_action, 'admin_pin', coalesce(p_user::text, 'all'), jsonb_build_object('count', v_n));
  return json_build_object('ok', true, 'count', v_n);
end; $$;

revoke execute on function public.admin_staff_sessions() from public, anon;
revoke execute on function public.admin_staff_session_action(text, text, uuid) from public, anon;
grant execute on function public.admin_staff_sessions() to authenticated;
grant execute on function public.admin_staff_session_action(text, text, uuid) to authenticated;
