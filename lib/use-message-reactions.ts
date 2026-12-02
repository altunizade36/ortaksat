import { useCallback, useEffect, useMemo, useState } from "react";

import { supabase } from "@/lib/supabase";
import { isUuid } from "@/lib/uuid";

/**
 * Sohbetin emoji tepkileri (message_reactions). Kişi başına mesaj başına TEK tepki; aynı emojiye
 * tekrar dokunmak kaldırır, başka emoji değiştirir. Gerçek zamanlı (karşı tarafın tepkisi anında görünür).
 */
export const REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "🙏", "👏"] as const;
export type Reaction = { messageId: string; userId: string; emoji: string };

export function useMessageReactions(conversationId: string | undefined, meId: string) {
  const [rows, setRows] = useState<Reaction[]>([]);
  useEffect(() => {
    setRows([]);
    if (!supabase || !isUuid(conversationId)) return;
    const client = supabase;
    let alive = true;
    void client.from("message_reactions").select("message_id,user_id,emoji").eq("conversation_id", conversationId).then(({ data }) => {
      if (alive && data) setRows(data.map((r: { message_id: string; user_id: string; emoji: string }) => ({ messageId: r.message_id, userId: r.user_id, emoji: r.emoji })));
    });
    const channel = client.channel(`reactions-${conversationId}`).on(
      "postgres_changes",
      { event: "*", schema: "public", table: "message_reactions", filter: `conversation_id=eq.${conversationId}` },
      (payload) => {
        const n = payload.new as { message_id?: string; user_id?: string; emoji?: string } | null;
        const o = payload.old as { message_id?: string; user_id?: string } | null;
        setRows((cur) => {
          if (payload.eventType === "DELETE") return o?.message_id ? cur.filter((r) => !(r.messageId === o.message_id && r.userId === o.user_id)) : cur;
          if (!n?.message_id || !n.user_id || !n.emoji) return cur;
          return [...cur.filter((r) => !(r.messageId === n.message_id && r.userId === n.user_id)), { messageId: n.message_id, userId: n.user_id, emoji: n.emoji }];
        });
      }
    ).subscribe();
    return () => { alive = false; void client.removeChannel(channel); };
  }, [conversationId]);

  const byMessage = useMemo(() => {
    const map = new Map<string, Reaction[]>();
    for (const r of rows) map.set(r.messageId, [...(map.get(r.messageId) ?? []), r]);
    return map;
  }, [rows]);

  const toggle = useCallback(async (messageId: string, emoji: string) => {
    if (!supabase || !isUuid(messageId) || !meId) return;
    const mine = rows.find((r) => r.messageId === messageId && r.userId === meId);
    const prev = rows;
    if (mine?.emoji === emoji) {
      setRows((cur) => cur.filter((r) => !(r.messageId === messageId && r.userId === meId)));
      const { error } = await supabase.from("message_reactions").delete().eq("message_id", messageId).eq("user_id", meId);
      if (error) setRows(prev);
      return;
    }
    setRows((cur) => [...cur.filter((r) => !(r.messageId === messageId && r.userId === meId)), { messageId, userId: meId, emoji }]);
    const { error } = await supabase.from("message_reactions").upsert({ message_id: messageId, user_id: meId, conversation_id: conversationId, emoji }, { onConflict: "message_id,user_id" });
    if (error) setRows(prev);
  }, [rows, meId, conversationId]);

  return { byMessage, toggle };
}
