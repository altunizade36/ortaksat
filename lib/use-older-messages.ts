import { useCallback, useEffect, useRef, useState } from "react";

import { fetchConversationMessages } from "@/lib/supabase-data";
import type { Message } from "@/lib/types";
import { useStore } from "@/lib/use-store";

/** msgStamp ("YYYY-MM-DD HH:mm:ss", YEREL saat, saniye hassas) → ISO. +1 sn: aynı saniyedeki mesajlar
 * da istensin (kopyalar id ile elenir). Hermes'te boşluklu tarih ayrıştırmasına güvenilmez → elle. */
function cursorIso(stamp: string): string | undefined {
  const m = stamp.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return undefined;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]) + 1);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/**
 * Bir sohbetin sunucudaki geçmişini sayfalar. Hesap özeti TÜM sohbetler için yalnız son 1000 mesajı getirir;
 * yoğun kullanıcıda eski bir sohbet "Henüz mesaj yok" görünüyordu. Sohbet açılınca son sayfa bir kez çekilir,
 * "Daha eski mesajlar" ile geriye gidilir.
 */
export function useOlderMessages(rawConversationId: string | undefined, loaded: Message[]) {
  // Yerel/yedek kimlikler (listing-sender-receiver) sunucuda yok → sorgulanmaz (uuid değilse 400).
  const conversationId = rawConversationId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawConversationId) ? rawConversationId : undefined;
  const { mergeOlderMessages } = useStore();
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState(false);
  // İlk çekim bitene kadar "boş sohbet" metni ve hazır cümleler gösterilmesin.
  const [initialDone, setInitialDone] = useState(false);
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;
  const busy = useRef(false);

  const loadPage = useCallback(async (initial: boolean) => {
    if (!conversationId || busy.current) return;
    busy.current = true;
    setLoading(true);
    setError(false);
    try {
      const oldest = initial ? undefined : loadedRef.current.reduce<string | undefined>((min, m) => (!min || m.createdAt < min ? m.createdAt : min), undefined);
      const res = await fetchConversationMessages(conversationId, oldest ? cursorIso(oldest) : undefined);
      if (!res) { setError(true); return; }
      const known = new Set(loadedRef.current.map((m) => m.id));
      const added = res.messages.filter((m) => !known.has(m.id));
      mergeOlderMessages(added);
      // Sayfa tamamen bilinen mesajlardan oluştuysa ve ilk çekim değilse ilerleme yok → dur.
      setHasMore(res.hasMore && (initial || added.length > 0));
    } catch {
      setError(true);
    } finally {
      busy.current = false;
      setLoading(false);
      if (initial) setInitialDone(true);
    }
  }, [conversationId, mergeOlderMessages]);

  useEffect(() => {
    setHasMore(false);
    setInitialDone(false);
    setError(false);
    if (conversationId) void loadPage(true);
  }, [conversationId, loadPage]);

  return { loadingOlder: loading, hasOlder: hasMore, olderError: error, historyReady: initialDone || !conversationId, loadOlder: () => loadPage(false), retryOlder: () => loadPage(!initialDone) };
}
