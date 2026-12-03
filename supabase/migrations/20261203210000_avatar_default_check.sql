-- Google otomatik harf resmi denetimi: her Google fotoğraf adresi bir kez denetlenir (avatar-default-check işlevi).
create table if not exists public.avatar_checks (
  url text primary key,
  is_default boolean not null,
  checked_at timestamptz not null default now()
);
alter table public.avatar_checks enable row level security;
revoke all on public.avatar_checks from anon, authenticated;
-- Zamanlayıcı (5 dk) scripts/deploy-avatar-check.py ile kurulur (gizli anahtar depoya yazılmaz).
