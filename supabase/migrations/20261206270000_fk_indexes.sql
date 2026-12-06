-- Supabase performans danışmanı: indekssiz yabancı anahtarlar. Silme/güncellemede (ör. mesaj silinince yanıt
-- bağlantısı, kullanıcı silinince tepkiler, teklif silinince olaylar) tam tablo taraması olmasın.
create index if not exists messages_reply_to_id_idx on public.messages (reply_to_id) where reply_to_id is not null;
create index if not exists message_reactions_user_id_idx on public.message_reactions (user_id);
create index if not exists offer_events_offer_id_idx on public.offer_events (offer_id);
