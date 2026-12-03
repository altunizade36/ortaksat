import { useEffect, useState } from "react";

import { supabase } from "@/lib/supabase";

/**
 * AKTİFLİK GÖSTERGESİ — profilde "Bugün aktif" / "Bu hafta aktif".
 * Sunucu yalnız kaba aralık döndürür (kesin saat ya da "çevrim içi" bilgisi yoktur; bkz.
 * supabase/migrations/20261114060000_profile_activity.sql). Bilinmiyorsa ya da kullanıcı gizlediyse boş metin.
 */
const LABELS: Record<string, string> = { today: "Bugün aktif", week: "Bu hafta aktif" };

export function useProfileActivity(userId: string | undefined | null): string {
  const [label, setLabel] = useState("");
  useEffect(() => {
    let alive = true;
    setLabel("");
    if (!supabase || !userId) return;
    void Promise.resolve(supabase.rpc("profile_activity", { p_id: userId }))
      .then(({ data, error }) => { if (alive && !error && typeof data === "string") setLabel(LABELS[data] ?? ""); })
      .catch(() => { /* gösterge zorunlu değil */ });
    return () => { alive = false; };
  }, [userId]);
  return label;
}

/**
 * SATICI YANIT SÜRESİ — "Genelde 1 saat içinde yanıt verir". Sunucu (seller_response_stats) son 90 günde
 * en az 3 konuşma ve %50+ yanıt oranı yoksa hiçbir şey döndürmez → boş metin (uydurma/yanıltıcı işaret yok).
 */
const RESPONSE_LABELS: Record<string, string> = {
  hour: "Genelde 1 saat içinde yanıt verir",
  hours: "Genelde birkaç saat içinde yanıt verir",
  day: "Genelde 1 gün içinde yanıt verir",
  days: "Genelde birkaç gün içinde yanıt verir"
};

export function useSellerResponse(userId: string | undefined | null): string {
  const [label, setLabel] = useState("");
  useEffect(() => {
    let alive = true;
    setLabel("");
    if (!supabase || !userId) return;
    void Promise.resolve(supabase.rpc("seller_response_stats", { p_id: userId }))
      .then(({ data, error }) => {
        const row = Array.isArray(data) ? data[0] : data;
        if (alive && !error && row && typeof row.bucket === "string") setLabel(RESPONSE_LABELS[row.bucket] ?? "");
      })
      .catch(() => { /* gösterge zorunlu değil */ });
    return () => { alive = false; };
  }, [userId]);
  return label;
}
