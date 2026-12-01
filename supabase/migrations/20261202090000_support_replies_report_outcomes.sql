-- Destek yanıtları ve şikâyet sonuçları kullanıcıya bildirilir.
-- 1) Yönetim destek talebine yanıt yazınca (support_messages.is_staff) talep sahibine bildirim.
-- 2) Yönetim talebin durumunu değiştirince (tamamlandı / reddedildi / inceleniyor) talep sahibine bildirim.
-- 3) reports.resolution_note: yönetimin sonuç açıklaması (şikâyet eden kişi kendi kaydında görür).
-- 4) Şikâyet sonuçlanınca / reddedilince şikâyet edene bildirim (gerekçe notuyla).
-- Hiçbir RLS politikası değişmez; bildirimler SECURITY DEFINER tetikleyiciyle yazılır (istemci başkasına
-- bildirim yazamaz kuralı korunur). Bildirim hatası asıl kaydı ASLA engellemez.

alter table public.reports add column if not exists resolution_note text;
do $$ begin
  alter table public.reports add constraint reports_resolution_note_len check (resolution_note is null or char_length(resolution_note) <= 1000);
exception when duplicate_object then null; end $$;

create or replace function public.notify_support_staff_reply()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_ticket record;
begin
  if not coalesce(new.is_staff, false) then return new; end if;
  select id, user_id, subject into v_ticket from public.support_tickets where id = new.ticket_id;
  if v_ticket.user_id is null or v_ticket.user_id = new.author_id then return new; end if;
  insert into public.notifications (user_id, type, title, body, metadata)
  values (v_ticket.user_id, 'system', 'Destek talebine yanıt geldi',
          format('"%s" talebine OrtakSat destek ekibi yanıt verdi. Yanıtı Destek Taleplerim ekranında görebilirsin.', left(coalesce(v_ticket.subject, 'Destek talebi'), 80)),
          jsonb_build_object('ticketId', v_ticket.id, 'kind', 'support_reply'));
  return new;
exception when others then return new;
end $$;

drop trigger if exists trg_notify_support_staff_reply on public.support_messages;
create trigger trg_notify_support_staff_reply after insert on public.support_messages
  for each row execute function public.notify_support_staff_reply();

create or replace function public.notify_support_status_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_label text;
begin
  if new.status is not distinct from old.status then return new; end if;
  if (select auth.uid()) is not distinct from new.user_id then return new; end if;
  v_label := case new.status::text when 'completed' then 'tamamlandı' when 'rejected' then 'kapatıldı'
                                   when 'reviewing' then 'incelemeye alındı' else null end;
  if v_label is null then return new; end if;
  insert into public.notifications (user_id, type, title, body, metadata)
  values (new.user_id, 'system', 'Destek talebin ' || v_label,
          format('"%s" talebin %s. Ayrıntılar Destek Taleplerim ekranında.', left(coalesce(new.subject, 'Destek talebi'), 80), v_label),
          jsonb_build_object('ticketId', new.id, 'kind', 'support_status'));
  return new;
exception when others then return new;
end $$;

drop trigger if exists trg_notify_support_status_change on public.support_tickets;
create trigger trg_notify_support_status_change after update of status on public.support_tickets
  for each row execute function public.notify_support_status_change();

create or replace function public.notify_report_outcome()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_title text; v_body text;
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.status::text not in ('resolved', 'rejected') then return new; end if;
  if new.reporter_id is null or new.reporter_id = (select auth.uid()) then return new; end if;
  -- Doğrulama başvuruları (reason DOĞRULAMA…) şikâyet değildir; sonucu ayrı akışta bildirilir.
  if coalesce(new.reason, '') like 'DOĞRULAMA%' then return new; end if;
  v_title := case when new.status::text = 'resolved' then 'Şikâyetin sonuçlandı' else 'Şikâyetin değerlendirildi' end;
  v_body := case when new.status::text = 'resolved'
                 then 'Bildirdiğin konu incelendi ve gerekli işlem yapıldı.'
                 else 'Bildirdiğin konu incelendi; kurallara aykırılık bulunmadı.' end;
  if coalesce(btrim(new.resolution_note), '') <> '' then v_body := v_body || ' Açıklama: ' || left(new.resolution_note, 300); end if;
  insert into public.notifications (user_id, type, title, body, metadata)
  values (new.reporter_id, 'system', v_title, v_body, jsonb_build_object('reportId', new.id, 'kind', 'report_outcome'));
  return new;
exception when others then return new;
end $$;

drop trigger if exists trg_notify_report_outcome on public.reports;
create trigger trg_notify_report_outcome after update of status on public.reports
  for each row execute function public.notify_report_outcome();

revoke all on function public.notify_support_staff_reply() from public, anon, authenticated;
revoke all on function public.notify_support_status_change() from public, anon, authenticated;
revoke all on function public.notify_report_outcome() from public, anon, authenticated;
