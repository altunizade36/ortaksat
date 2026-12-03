import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState, Platform } from "react-native";

import { isMobileApp } from "@/lib/mobile-app";

/**
 * Mağaza puan isteği — App Store / Google Play'in RESMÎ "Yıldız ver, yorum yap" penceresi (uygulama içinde kalır).
 * Puan ve yorum sayısı mağaza aramasındaki sıralamayı doğrudan etkiler.
 *
 * KURAL (kullanıcı isteği 2026-12-03): ABARTMADAN, ÖMÜR BOYU BİR KEZ, uygulama KULLANILDIKTAN sonra sorulur.
 * İki yoldan biri tetikler (hangisi önce gelirse; ikinci kez hiç sorulmaz):
 *  1) Kullanım: uygulama en az 3 FARKLI günde açılmış + ilk açılıştan ≥2 gün geçmiş + bu oturumda ≥30 sn kullanılmış.
 *  2) Mutlu an: ilan yayınlandı / teklif kabul edildi / ortaklık onaylandı / satış kaydedildi
 *     (ilk açılıştan ≥2 gün sonra) — başarı bildirimi görüldükten 1,5 sn sonra.
 * Yalnız uygulamada; web'de hiçbir şey yapmaz. Apple/Google ayrıca kendi sıklık sınırını uygular.
 */
export type HappyMoment = "listing_published" | "offer_accepted" | "partnership_approved" | "sale_recorded";

const KEY = "ortaksat_review_prompt_v2";
const DAY = 24 * 60 * 60 * 1000;
const MIN_AGE_MS = 2 * DAY;
const MIN_USE_DAYS = 3;
const SESSION_USE_MS = 30_000;

type State = { firstSeen: number; days: string[]; asked: boolean };

const active = isMobileApp && Platform.OS !== "web";
const today = () => new Date().toISOString().slice(0, 10);

async function load(): Promise<State> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<State>;
      return { firstSeen: s.firstSeen ?? Date.now(), days: Array.isArray(s.days) ? s.days : [], asked: s.asked === true };
    }
  } catch {
    /* sessiz */
  }
  return { firstSeen: Date.now(), days: [], asked: false };
}
async function save(s: State) {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* sessiz */
  }
}

let asking = false;
async function ask(delayMs: number) {
  if (asking) return;
  asking = true;
  try {
    const s = await load();
    if (s.asked || Date.now() - s.firstSeen < MIN_AGE_MS) return;
    const StoreReview = await import("expo-store-review");
    if (!(await StoreReview.hasAction())) return;
    s.asked = true; // ÖNCE kaydet: pencere açılmasa bile ikinci kez denenmez (bir kere kuralı)
    await save(s);
    setTimeout(() => { void StoreReview.requestReview().catch(() => undefined); }, delayMs);
  } catch {
    /* sessiz: puan isteği hiçbir akışı bozmaz */
  } finally {
    asking = false;
  }
}

/** Mutlu an — başarılı işlemden sonra çağrılır. */
export function recordHappyMoment(_moment: HappyMoment) {
  if (!active) return;
  void ask(1500);
}

/** Kullanım günü sayacı + oturumda 30 sn kullanım sonrası (uygulama ön plandayken) istek. */
let sessionTimer: ReturnType<typeof setTimeout> | null = null;
async function onForeground() {
  const s = await load();
  if (s.asked) return;
  const d = today();
  if (!s.days.includes(d)) { s.days = [...s.days, d].slice(-10); await save(s); }
  if (s.days.length < MIN_USE_DAYS || Date.now() - s.firstSeen < MIN_AGE_MS) return;
  if (sessionTimer) clearTimeout(sessionTimer);
  sessionTimer = setTimeout(() => { if (AppState.currentState === "active") void ask(0); }, SESSION_USE_MS);
}

if (active) {
  void onForeground();
  AppState.addEventListener("change", (st) => {
    if (st === "active") void onForeground();
    else if (sessionTimer) { clearTimeout(sessionTimer); sessionTimer = null; }
  });
}
