import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

import { isMobileApp } from "@/lib/mobile-app";

/**
 * Mağaza puan isteği (App Store / Google Play'in RESMÎ penceresi; uygulama içinde kalır).
 * Puan ve yorum sayısı mağaza aramasında sıralamayı doğrudan etkiler; bu yüzden MUTLU anlarda istenir:
 * ilan yayınlandı, teklif kabul edildi, ortaklık onaylandı, satış kaydedildi.
 *
 * Kurallar (kullanıcıyı rahatsız etmemek için):
 *  - yalnız uygulamada (web'de hiçbir şey yapmaz),
 *  - ilk açılıştan en az 2 gün sonra ve en az 2 olumlu olaydan sonra,
 *  - iki istek arasında en az 90 gün (Apple zaten yılda en çok 3 kez gösterir),
 *  - olaydan 1,5 sn sonra (başarı bildirimi görüldükten sonra), hata asla yutulmadan sessizce geçilir.
 */
export type HappyMoment = "listing_published" | "offer_accepted" | "partnership_approved" | "sale_recorded";

const KEY = "ortaksat_review_prompt_v1";
const MIN_AGE_MS = 2 * 24 * 60 * 60 * 1000;
const GAP_MS = 90 * 24 * 60 * 60 * 1000;
const MIN_EVENTS = 2;

type State = { firstSeen: number; events: number; lastAsked: number };

async function load(): Promise<State> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as State;
  } catch {
    /* sessiz */
  }
  return { firstSeen: Date.now(), events: 0, lastAsked: 0 };
}
async function save(s: State) {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* sessiz */
  }
}

/** Uygulama açılışında çağrılır: ilk görülme zamanını kaydeder. */
export async function noteAppOpened() {
  if (!isMobileApp || Platform.OS === "web") return;
  const s = await load();
  await save(s);
}

export function recordHappyMoment(_moment: HappyMoment) {
  if (!isMobileApp || Platform.OS === "web") return;
  void (async () => {
    const s = await load();
    s.events += 1;
    const now = Date.now();
    const eligible = s.events >= MIN_EVENTS && now - s.firstSeen >= MIN_AGE_MS && now - s.lastAsked >= GAP_MS;
    if (!eligible) { await save(s); return; }
    try {
      const StoreReview = await import("expo-store-review");
      if (!(await StoreReview.hasAction())) { await save(s); return; }
      s.lastAsked = now;
      await save(s);
      setTimeout(() => { void StoreReview.requestReview().catch(() => undefined); }, 1500);
    } catch {
      await save(s);
    }
  })();
}

// İlk açılış zamanı: modül yüklenince (app-store her açılışta yükler) bir kez kaydedilir.
void noteAppOpened();
