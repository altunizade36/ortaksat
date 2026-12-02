-- Kullanıcı kendi bildirimini silebilir (tekil "Sil" + "Okunanları temizle"). Önceden DELETE politikası yoktu →
-- bildirim listesi yalnız büyüyordu (sayfalama var ama temizleme yolu yoktu).
drop policy if exists "users delete own notifications" on public.notifications;
create policy "users delete own notifications" on public.notifications for delete
  using (user_id = (select auth.uid()));
