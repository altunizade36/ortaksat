import { useEffect, useState } from "react";
import { fetchConversationPrefs, saveConversationPref, type ConversationPrefRow } from "@/lib/live-service";
import { isUuid } from "@/lib/uuid";

/**
 * Gelen kutusu tercihleri — sabitle (yıldız) / arşiv / sessiz.
 *
 * KAYNAK SUNUCU: `conversation_prefs` tablosu (kullanıcıya özel, RLS). Böylece web, telefon web'i ve uygulama
 * aynı tercihleri görür; sessiz sohbet için sunucu bildirim (push + e-posta dahil) yazmaz.
 * Eskiden yalnız tarayıcının localStorage'ındaydı (cihaz değişince kayboluyor, uygulamada hiç yoktu).
 * localStorage artık yalnız hızlı ilk çizim önbelleği + eski kayıtların bir kerelik sunucuya taşınması için.
 */
type Prefs = { starred: string[]; following: string[]; archived: string[]; muted: string[] };
const KEY = "ortaksat_inbox_prefs_v1";
const cache: Record<string, Prefs> = {};
const serverLoaded = new Set<string>();
const serverLoading = new Set<string>();
const listeners = new Set<() => void>();
const saveQueue = new Map<string, Promise<boolean>>();

function hasStorage() {
  return typeof window !== "undefined" && !!window.localStorage;
}
function keyFor(uid: string) {
  return `${KEY}:${uid}`;
}
function arr(x: unknown): string[] {
  return Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : [];
}
function load(uid: string): Prefs {
  if (cache[uid]) return cache[uid];
  let p: Prefs = { starred: [], following: [], archived: [], muted: [] };
  if (hasStorage()) {
    try {
      const raw = window.localStorage.getItem(keyFor(uid));
      if (raw) {
        const o = JSON.parse(raw) as Partial<Prefs>;
        p = { starred: arr(o.starred), following: arr(o.following), archived: arr(o.archived), muted: arr(o.muted) };
      }
    } catch {
      /* sessiz */
    }
  }
  cache[uid] = p;
  return p;
}
function persistLocal(uid: string) {
  if (hasStorage()) {
    try {
      window.localStorage.setItem(keyFor(uid), JSON.stringify(cache[uid]));
    } catch {
      /* sessiz */
    }
  }
  listeners.forEach((l) => l());
}
function rowFor(p: Prefs, id: string): ConversationPrefRow {
  return { conversationId: id, pinned: p.starred.includes(id), archived: p.archived.includes(id), muted: p.muted.includes(id) };
}

/** Sunucudan bir kez çek; yerelde olup sunucuda olmayan eski (localStorage) tercihleri yukarı taşı. */
function syncFromServer(uid: string) {
  if (uid === "anon" || serverLoaded.has(uid) || serverLoading.has(uid)) return;
  serverLoading.add(uid);
  void fetchConversationPrefs().then((rows) => {
    serverLoading.delete(uid);
    if (!rows) return; // ağ hatası: yerel önbellekle devam, sonraki açılışta yeniden dener
    serverLoaded.add(uid);
    const local = load(uid);
    const known = new Set(rows.map((r) => r.conversationId));
    const legacy = Array.from(new Set([...local.starred, ...local.archived, ...local.muted])).filter((id) => !known.has(id) && isUuid(id));
    const next: Prefs = {
      following: local.following,
      starred: rows.filter((r) => r.pinned).map((r) => r.conversationId),
      archived: rows.filter((r) => r.archived).map((r) => r.conversationId),
      muted: rows.filter((r) => r.muted).map((r) => r.conversationId)
    };
    for (const id of legacy) {
      const row = rowFor(local, id);
      if (row.pinned) next.starred.push(id);
      if (row.archived) next.archived.push(id);
      if (row.muted) next.muted.push(id);
      void saveConversationPref(uid, row);
    }
    cache[uid] = next;
    persistLocal(uid);
  });
}

function toggle(uid: string, kind: "starred" | "archived" | "muted" | "following", id: string) {
  if (!id) return;
  const p = load(uid);
  const before = p[kind];
  p[kind] = before.includes(id) ? before.filter((x) => x !== id) : [...before, id];
  persistLocal(uid);
  if (kind === "following" || uid === "anon" || !isUuid(id)) return;
  // SIRALI KAYIT: art arda iki değişiklik (sabitle + sessize al) paralel gidince sonra varan eski satır
  // yenisini eziyordu. Aynı sohbetin kayıtları sıraya girer ve her biri gönderildiği andaki SON durumu yazar.
  const qk = `${uid}:${id}`;
  const run = (saveQueue.get(qk) ?? Promise.resolve(true)).then(() => saveConversationPref(uid, rowFor(load(uid), id)));
  saveQueue.set(qk, run);
  void run.then((ok) => {
    if (saveQueue.get(qk) === run) saveQueue.delete(qk);
    if (ok) return;
    // Sunucu reddetti/ağ yok: yalnız bu sohbetin bu tercihini geri al ki ekran gerçeği göstersin.
    const cur = load(uid);
    const wasOn = before.includes(id);
    cur[kind] = wasOn ? (cur[kind].includes(id) ? cur[kind] : [...cur[kind], id]) : cur[kind].filter((x) => x !== id);
    persistLocal(uid);
  });
}
function rec(list: string[]): Record<string, boolean> {
  const r: Record<string, boolean> = {};
  for (const id of list) r[id] = true;
  return r;
}

/** Oturum değişince sunucudan yeniden okunması için (çıkış/giriş). */
export function resetInboxPrefs() {
  for (const k of Object.keys(cache)) delete cache[k];
  serverLoaded.clear();
  listeners.forEach((l) => l());
}

export function useInboxPrefs(userId: string | undefined) {
  const uid = userId || "anon";
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((x) => x + 1);
    listeners.add(l);
    syncFromServer(uid);
    // Başka sekmede yapılan değişiklik: bellek önbelleği bayat kalmasın.
    const onStorage = (e: StorageEvent) => {
      if (!e.key || !e.key.startsWith(`${KEY}:`)) return;
      delete cache[e.key.slice(KEY.length + 1)];
      l();
    };
    const canListen = typeof window !== "undefined" && typeof window.addEventListener === "function";
    if (canListen) window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(l);
      if (canListen) window.removeEventListener("storage", onStorage);
    };
  }, [uid]);
  const p = load(uid);
  return {
    starred: rec(p.starred),
    following: rec(p.following),
    muted: rec(p.muted),
    archivedIds: p.archived,
    toggleStar: (id: string) => toggle(uid, "starred", id),
    toggleFollow: (id: string) => toggle(uid, "following", id),
    toggleArchive: (id: string) => toggle(uid, "archived", id),
    toggleMute: (id: string) => toggle(uid, "muted", id)
  };
}
