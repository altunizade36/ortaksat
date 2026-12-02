-- Tepki: sabit 6 emoji kısıtı kaldırıldı — klavyedeki HER emoji (ten rengi, bayrak, ZWJ dizileri dahil).
-- Kötüye kullanım koruması: harf (her alfabe) ve boşluk YASAK → tepkiyle yazı yazılamaz;
-- en az bir ASCII-dışı karakter şart (emoji); 1–16 karakter (en uzun aile/bayrak dizileri sığar).
alter table public.message_reactions drop constraint if exists message_reactions_emoji_check;
alter table public.message_reactions add constraint message_reactions_emoji_check check (
  char_length(emoji) between 1 and 16
  and emoji !~ '[[:alpha:][:space:]]'
  and emoji ~ '[^\x01-\x7F]'
);
