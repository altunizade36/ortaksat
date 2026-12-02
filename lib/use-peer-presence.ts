import { useEffect, useState } from "react";

import { fetchLastSeen } from "@/lib/live-service";

/**
 * Sohbet başlığında "Çevrimiçi" / "Son görülme …". Kaynak: profiles.last_seen_at (PresenceHeartbeat
 * dakikada bir günceller). 2,5 dakikadan yeniyse çevrimiçi sayılır. Dakikada bir tazelenir.
 */
const ONLINE_MS = 150_000;

export function lastSeenLabel(iso: string | null, now = Date.now()): string | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return null;
  const diff = now - t;
  if (diff < ONLINE_MS) return "Çevrimiçi";
  const mins = Math.round(diff / 60_000);
  if (mins < 60) return `Son görülme ${mins} dk önce`;
  const d = new Date(t);
  const today = new Date(now);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const sameDay = d.toDateString() === today.toDateString();
  if (sameDay) return `Son görülme bugün ${hm}`;
  const y = new Date(now - 86_400_000);
  if (d.toDateString() === y.toDateString()) return `Son görülme dün ${hm}`;
  const days = Math.floor(diff / 86_400_000);
  if (days < 7) return `Son görülme ${days} gün önce`;
  return "Bir süredir görülmedi";
}

export function usePeerPresence(userId: string | undefined): { label: string | null; online: boolean } {
  const [seen, setSeen] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setSeen(null);
    if (!userId) return;
    let alive = true;
    const load = () => { void fetchLastSeen(userId).then((v) => { if (alive) { setSeen(v); setNow(Date.now()); } }); };
    load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, [userId]);
  const label = lastSeenLabel(seen, now);
  return { label, online: label === "Çevrimiçi" };
}
