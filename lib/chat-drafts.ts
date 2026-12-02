import { useEffect, useState } from "react";

/**
 * Sohbet başına KALICI taslak. Eskiden yazdığın mesaj, sohbetten çıkıp başka sayfaya gidince kayboluyordu.
 * Bellekte tutulur; web'de ayrıca localStorage'a (kullanıcıya özel anahtar) yazılır → yenilemede de kalır.
 * Gelen kutusu satırı "Taslak: …" gösterir (useChatDrafts).
 */
const KEY = "ortaksat_chat_drafts_v1";
let owner = "";
let drafts: Record<string, string> = {};
const listeners = new Set<() => void>();

function storage() {
  return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
}
function ensure(userId: string) {
  if (owner === userId) return;
  owner = userId;
  drafts = {};
  try {
    const raw = storage()?.getItem(`${KEY}:${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed)) if (typeof v === "string" && v.trim()) drafts[k] = v;
    }
  } catch {
    /* sessiz */
  }
}
let writeTimer: ReturnType<typeof setTimeout> | null = null;
function persist() {
  if (writeTimer) clearTimeout(writeTimer);
  const uid = owner;
  writeTimer = setTimeout(() => {
    try { storage()?.setItem(`${KEY}:${uid}`, JSON.stringify(drafts)); } catch { /* sessiz */ }
  }, 300);
}

export function getChatDraft(userId: string, conversationId: string | undefined): string {
  if (!userId || !conversationId) return "";
  ensure(userId);
  return drafts[conversationId] ?? "";
}

export function saveChatDraft(userId: string, conversationId: string | undefined, text: string) {
  if (!userId || !conversationId) return;
  ensure(userId);
  const had = Boolean(drafts[conversationId]);
  if (text.trim()) drafts[conversationId] = text.slice(0, 4000);
  else delete drafts[conversationId];
  persist();
  // Dinleyicileri yalnız "taslak var/yok" değişince uyar (her tuşta gelen kutusu yeniden çizilmesin).
  if (had !== Boolean(drafts[conversationId])) listeners.forEach((l) => l());
}

/** Gelen kutusu için: konuşma → taslak metni. */
export function useChatDrafts(userId: string): Record<string, string> {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((x) => x + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  if (!userId) return {};
  ensure(userId);
  return drafts;
}
