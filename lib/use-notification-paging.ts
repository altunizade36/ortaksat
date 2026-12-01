import { useCallback, useEffect, useRef, useState } from "react";

import { fetchNotificationCounts, fetchOlderNotifications } from "@/lib/supabase-data";
import type { Notification } from "@/lib/types";
import { useStore } from "@/lib/use-store";

/** Hesap özeti son 200 bildirimi getirir; daha eskiler hiç görülemiyor, "toplam/okunmamış" sayıları da
 * yüklenenle sınırlı kalıyordu. Bu kanca eskileri sayfalar ve sunucudaki GERÇEK sayıları getirir. */
export const NOTIFICATION_SNAPSHOT_LIMIT = 200;

export function useNotificationPaging(userId: string | undefined, mine: Notification[]) {
  const { mergeOlderNotifications } = useStore();
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [counts, setCounts] = useState<{ total: number; unread: number } | null>(null);
  const mineRef = useRef(mine);
  mineRef.current = mine;
  const busy = useRef(false);
  const pagedOnce = useRef(false);

  // İlk yüklemede liste tavana dayandıysa daha eskisi olabilir.
  useEffect(() => {
    if (!pagedOnce.current) setHasMore(mine.length >= NOTIFICATION_SNAPSHOT_LIMIT);
  }, [mine.length]);

  const unreadLoaded = mine.reduce((n, x) => n + (x.read ? 0 : 1), 0);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    // Okundu işaretleme / yeni bildirim sonrası sayıları kısa gecikmeyle tazele (art arda tıklamada tek istek).
    const t = setTimeout(() => { void fetchNotificationCounts(userId).then((c) => { if (alive && c) setCounts(c); }); }, 500);
    return () => { alive = false; clearTimeout(t); };
  }, [userId, mine.length, unreadLoaded]);

  const loadMore = useCallback(async () => {
    if (!userId || busy.current) return;
    const oldest = mineRef.current.reduce<string | undefined>((min, n) => (!min || n.createdAt < min ? n.createdAt : min), undefined);
    if (!oldest) return;
    busy.current = true;
    setLoading(true);
    setError(false);
    try {
      const res = await fetchOlderNotifications(userId, oldest);
      if (!res) { setError(true); return; }
      pagedOnce.current = true;
      mergeOlderNotifications(res.notifications);
      setHasMore(res.hasMore);
    } catch {
      setError(true);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [userId, mergeOlderNotifications]);

  return {
    hasMore,
    loadingMore: loading,
    moreError: error,
    loadMore,
    // Sunucu sayısı gelmediyse yüklenenlerle yetin; geldiyse en az yüklenen kadar göster.
    total: Math.max(counts?.total ?? 0, mine.length),
    unread: counts ? Math.max(counts.unread, 0) : unreadLoaded,
  };
}
