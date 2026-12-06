import { validateListingTitle } from "./listing-title";
import { showToast } from "@/lib/toast";
import { storageBody } from "@/lib/storage-body";
﻿import { Platform } from "react-native";
import { ImageManipulator, manipulateAsync, SaveFormat } from "expo-image-manipulator";

import { supabase } from "@/lib/supabase";
import { mapPartnershipRow } from "@/lib/supabase-data";
import type { CategorySuggestion, Conversation, Lead, Listing, ListingStatus, LocationSuggestion, Message, ModerationStatus, Notification, Offer, Partnership, Report, Review, Sale, SuggestionStatus, User } from "@/lib/types";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isLiveUser(user: User) {
  return Boolean(supabase && uuidPattern.test(user.id));
}

const SETTING_COLUMN: Record<string, string> = {
  allowSignups: "allow_signups",
  reviewBeforePublish: "review_before_publish",
  requireEmailVerification: "require_email_verification",
  maintenanceMode: "maintenance_mode"
};

/** Kullanici rolunu gunceller (yalniz admin; RLS harden_profile_roles uygular). */
export async function updateUserRoleLive(userId: string, role: string): Promise<boolean> {
  if (!supabase) return true;
  // Etkilenen satırı geri iste: satır yoksa / RLS 0 satır güncellediyse "başarı" sayılmasın.
  // (profiles SELECT politikası herkese açık + `id` kolonu grant'lı → yönetici satırı geri okuyabilir.)
  const { data, error } = await supabase.from("profiles").update({ role }).eq("id", userId).select("id").maybeSingle();
  if (error) { console.warn("User role update failed", error); return false; }
  return !!data;
}

/** Kullanici durumunu gunceller (active/suspended/deleted; yalniz admin). */
export async function updateUserStatusLive(userId: string, status: string): Promise<boolean> {
  if (!supabase) return true;
  const { data, error } = await supabase.from("profiles").update({ status }).eq("id", userId).select("id").maybeSingle();
  if (error) { console.warn("User status update failed", error); return false; }
  return !!data;
}

/** Kullanici dogrulama rozetini (telefon/kimlik) admin manuel gunceller. */
export async function updateUserVerificationLive(userId: string, field: "verifiedPhone" | "verifiedIdentity", value: boolean): Promise<boolean> {
  if (!supabase) return true;
  const column = field === "verifiedPhone" ? "verified_phone" : "verified_identity";
  const { data, error } = await supabase.from("profiles").update({ [column]: value }).eq("id", userId).select("id").maybeSingle();
  if (error) { console.warn("User verification update failed", error); return false; }
  return !!data;
}

/** Referans linki tiklamasini kaydeder. K1: artik SUNUCU-DOGRULAMALI RPC uzerinden
 *  (record_referral_click) — dogrudan referral_clicks INSERT anon/authenticated'a KAPALI.
 *  RPC ref_code<->aktif partnership eslesmesini dogrular; sahte partnership_id ile tik
 *  enjekte EDILEMEZ ve listing_id sunucudan turetilir (istemci degeri gozardi). */
export async function logReferralClick(_listingId: string | undefined, partnershipId: string | undefined, refCode: string | undefined, channel?: string) {
  if (!supabase || !partnershipId) return;
  // channel (whatsapp/instagram/tiktok/share): hangi kanal dönüşüm getiriyor ölçümü.
  const ch = channel ? String(channel).slice(0, 24) : "link";
  const { error } = await supabase.rpc("record_referral_click", {
    p_partnership_id: partnershipId,
    p_ref_code: refCode ?? null,
    p_channel: ch
  });
  if (error) console.warn("Referral click log failed", error);
}

// Y6: izleyici anahtarı — YALNIZ "aynı cihaz aynı ilanı günde bir kez saysın" (sayaç şişirmeyi önleme) içindir.
// GİZLİLİK: anahtar HER GÜN yenilenir (değer "YYYY-AA-GG:rastgele"). Sunucu zaten günlük tekilleştirdiği için
// işlev aynı kalır, ama cihazda günler boyu yaşayan kalıcı bir tanımlayıcı OLUŞMAZ (kimse günler arası izlenemez).
// Eski kalıcı anahtar (tarihsiz) ilk okumada yenisiyle değiştirilir. localStorage yoksa oturumluk anahtar kullanılır.
let _viewerKey: string | null = null;
let _viewerKeyDay = "";
function viewerKey(): string {
  const today = new Date().toISOString().slice(0, 10);
  if (_viewerKey && _viewerKeyDay === today) return _viewerKey;
  const gen = () =>
    (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
  _viewerKeyDay = today;
  try {
    if (typeof localStorage !== "undefined") {
      const stored = localStorage.getItem("ortaksat_vk");
      if (stored && stored.startsWith(today + ":") && stored.length > today.length + 8) {
        _viewerKey = stored.slice(today.length + 1);
        return _viewerKey;
      }
      const fresh = gen();
      localStorage.setItem("ortaksat_vk", `${today}:${fresh}`);
      _viewerKey = fresh;
      return fresh;
    }
  } catch {
    /* localStorage erişilemez → oturumluk anahtara düş */
  }
  _viewerKey = gen();
  return _viewerKey;
}

/** Y6: İlan görüntülenmesini kaydeder. SUNUCU-doğrulamalı RPC (record_listing_view):
 *  owner kendi ilanını saymaz, aynı izleyici günde bir sayılır (şişirme-dirençli),
 *  listing_public_stats.view_count artırılır. Fire-and-forget. */
export async function recordListingView(listingId: string | undefined) {
  if (!supabase || !listingId) return;
  const { error } = await supabase.rpc("record_listing_view", { p_listing_id: listingId, p_viewer_key: viewerKey() });
  if (error) console.warn("Record listing view failed", error);
}

// Y8: kullanıcı-daveti (arkadaşını davet et). Platform PARA TUTMAZ → sahte ödeme yok; değer
// ağ büyümesi (davet edilen kişi ürünlerine ortak olur ya da sen onun ilanına ortak olursun).
export type MyInvite = { id: string; fullName: string; joinedAt: string; hasListing: boolean; isPartner: boolean };

/** Giriş yapan kullanıcının davet edenini (invited_by) ayarlar — ilk-dokunuş sabit, kendi kodu geçersiz. */
export async function captureInvite(inviteCode: string): Promise<boolean> {
  if (!supabase || !inviteCode) return false;
  const { data, error } = await supabase.rpc("capture_invite", { p_invite_code: inviteCode.trim() });
  if (error) { console.warn("capture_invite failed", error); return false; }
  return Boolean(data);
}

/** Davet ettiğim kullanıcılar + durumları (ilan verdi mi / ortak oldu mu). */
export async function loadMyInvites(): Promise<MyInvite[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("my_invites");
  if (error || !data) return [];
  return (data as Array<{ id: string; full_name: string; joined_at: string; has_listing: boolean; is_partner: boolean }>).map((r) => ({
    id: r.id,
    fullName: r.full_name ?? "OrtakSat kullanıcısı",
    joinedAt: r.joined_at,
    hasListing: Boolean(r.has_listing),
    isPartner: Boolean(r.is_partner)
  }));
}

/** Mağaza takibi (follows). follower_count trigger ile güncellenir. */
export async function followSellerLive(sellerId: string): Promise<boolean> {
  if (!supabase) return true;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return false;
  const { error } = await supabase.from("follows").insert({ follower_id: auth.user.id, seller_id: sellerId });
  return !error;
}
export async function unfollowSellerLive(sellerId: string): Promise<boolean> {
  if (!supabase) return true;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return false;
  const { error } = await supabase.from("follows").delete().eq("follower_id", auth.user.id).eq("seller_id", sellerId);
  return !error;
}
export async function loadMyFollowsLive(userId: string): Promise<string[]> {
  if (!supabase) return [];
  const { data } = await supabase.from("follows").select("seller_id").eq("follower_id", userId);
  return ((data ?? []) as Array<{ seller_id: string }>).map((r) => r.seller_id);
}

/** Ortagin ortakliklarinin tiklama sayilarini dondurur (partnershipId -> adet). */
export async function loadClickCounts(partnershipIds: string[]): Promise<Record<string, number>> {
  if (!supabase || partnershipIds.length === 0) return {};
  const { data, error } = await supabase.from("referral_clicks").select("partnership_id").in("partnership_id", partnershipIds).limit(5000);
  if (error || !data) return {};
  const out: Record<string, number> = {};
  for (const r of data as Array<{ partnership_id: string }>) out[r.partnership_id] = (out[r.partnership_id] ?? 0) + 1;
  return out;
}

/** Ilana herkese acik soru sorar (giris gerekli; RLS asker_id=auth.uid). */
export async function askQuestionLive(listingId: string, askerId: string, askerName: string, question: string): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: "Canlı bağlantı yok." };
  const { error } = await supabase.from("listing_questions").insert({ listing_id: listingId, asker_id: askerId, asker_name: askerName, question: question.trim() });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Ilan sahibi soruyu cevaplar (RLS: yalniz ilan sahibi). */
export async function answerQuestionLive(questionId: string, answer: string): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: "Canlı bağlantı yok." };
  const { error } = await supabase.from("listing_questions").update({ answer: answer.trim(), answered_at: new Date().toISOString() }).eq("id", questionId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/**
 * Tercihleri (bildirim/mağaza ayarları JSONB kolonu) SUNUCUDA birleştirir — rpc `merge_my_preferences`:
 * yalnız yamadaki anahtarlar değişir, `null` değer o anahtarı siler. Birleşmiş TAM tercih nesnesini
 * döner; hata → null. Eskiden istemci tüm JSON'u (bayat olabilen) yerel durumdan yazıyordu → eşzamanlı
 * iki kayıt birbirini eziyordu.
 * RPC kimliği oturumdan (auth.uid()) alır; hesap arada değiştiyse yama BAŞKA hesaba yazılmasın diye
 * çağrıdan hemen önce oturumun `userId`'ye ait olduğu doğrulanır.
 */
export async function mergePreferencesLive(userId: string, patch: Record<string, boolean | string | number | null>): Promise<Record<string, boolean | string | number> | null> {
  if (!supabase) return null;
  try {
    const { data: auth } = await supabase.auth.getSession();
    if (auth.session?.user?.id !== userId) return null;
    const { data, error } = await supabase.rpc("merge_my_preferences", { p_patch: patch });
    if (error) { console.warn("merge_my_preferences failed", error); return null; }
    return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, boolean | string | number>) : null;
  } catch {
    return null;
  }
}

// IBAN/ödeme bilgisi TOPLANMAZ. OrtakSat para tutmaz; komisyon ödemesi ortak ile satıcı
// arasında Platform dışında doğrudan yapılır. (Eski fetchMyPayoutIban/saveMyPayoutIban
// KALDIRILDI — payout_info tablosuna yeni yazım yok.)

/** Kullanicinin e-posta bildirim tercihini gunceller (KVKK: kolay opt-out). */
export async function saveEmailNotificationsLive(userId: string, enabled: boolean): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.from("profiles").update({ email_notifications: enabled }).eq("id", userId);
  if (error) { console.warn("Email notifications update failed", error); return false; }
  return true;
}

/** E-bulten abonesi ekler (herkes; RLS public insert). */
export async function subscribeNewsletterLive(email: string): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: "Canlı bağlantı yok." };
  // Düz insert: anonim rolün UPDATE yetkisi yok (upsert reddedilir). Zaten kayıtlı e-posta (23505) başarı sayılır.
  const { error } = await supabase.from("newsletter_subscribers").insert({ email: email.toLowerCase().trim() });
  if (error && error.code !== "23505") return { ok: false, error: error.message };
  return { ok: true };
}

/** Giris yapmis kullanicinin sifresini gunceller (Supabase Auth). */
export async function changePasswordLive(newPassword: string, currentPassword?: string): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: "Canlı bağlantı yok." };
  if(currentPassword&&!await reauthenticateLive(currentPassword))return {ok:false,error:"Mevcut şifre doğrulanamadı."};
  // Supabase "secure password change" AÇIK: mevcut şifre GEREKLİ. supabase-js
  // updateUser bunu iletmediği için GoTrue PUT /user'a current_password ile
  // doğrudan istek atıyoruz (aktif oturumun token'ıyla).
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return { ok: false, error: "Oturum bulunamadı. Lütfen tekrar giriş yap." };
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const anon = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    // Yedek: eski akış (mevcut şifre gerektirmiyorsa çalışır).
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    return error ? { ok: false, error: translatePwError(error.message) } : { ok: true };
  }
  try {
    const res = await fetch(`${url}/auth/v1/user`, {
      method: "PUT",
      headers: { apikey: anon, Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ password: newPassword, current_password: currentPassword })
    });
    if (res.ok) {
      // Yeni parola sonrası oturumu tazele (mevcut token geçerli kalır ama temiz olsun).
      await supabase.auth.refreshSession().catch(() => undefined);
      return { ok: true };
    }
    const body = (await res.json().catch(() => ({}))) as { msg?: string; error_code?: string; message?: string };
    return { ok: false, error: translatePwError(body.error_code || body.msg || body.message || "") };
  } catch {
    return { ok: false, error: "Bağlantı hatası. Lütfen tekrar dene." };
  }
}

function translatePwError(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes("current_password") || m.includes("current password")) return "Mevcut şifren hatalı.";
  if (m.includes("should be different") || m.includes("different from the old")) return "Yeni şifre mevcut şifreden farklı olmalı.";
  if (m.includes("weak") || m.includes("at least")) return "Yeni şifre yeterince güçlü değil.";
  if (m.includes("reauth") || m.includes("nonce")) return "Güvenlik doğrulaması gerekli. Lütfen çıkış yapıp tekrar giriş yap.";
  return msg || "Şifre güncellenemedi.";
}

/** Admin: birden cok kullaniciya ayni bildirimi ekler (duyuru). */
export async function insertBulkNotifications(rows: Array<{ id: string; userId: string; type: string; title: string; body: string }>) {
  if (!supabase || rows.length === 0) return;
  const payload = rows.map((r) => ({ id: r.id, user_id: r.userId, type: r.type, title: r.title, body: r.body, read: false }));
  const { error } = await supabase.from("notifications").insert(payload);
  if (error) console.warn("Bulk notification insert failed", error);
}

/** Ilani one cikar/geri al (admin; RLS uygular). */
export async function updateListingFeaturedLive(listingId: string, featured: boolean): Promise<boolean> {
  if (!supabase) return true;
  // Etkilenen satırı geri iste: RLS'in SESSİZCE 0 satır güncellemesi "başarı" sayılmasın
  // (updateListingStatusLive ile aynı desen).
  const { data, error } = await supabase.from("listings").update({ featured }).eq("id", listingId).select("id").maybeSingle();
  if (error) { console.warn("Listing featured update failed", error); return false; }
  return !!data;
}

/** Ilani kalici siler (sahibi veya admin; RLS uygular). Iliskili kayitlar FK cascade ile temizlenir. */
export async function deleteListingLive(listingId: string): Promise<boolean> {
  if (!supabase) return true;
  const { error } = await supabase.from("listings").delete().eq("id", listingId);
  if (error) { console.warn("Listing delete failed", error); return false; }
  return true;
}

/**
 * Kullanıcı ilan silme — SUNUCU-OTORİTELİ delete-or-archive (remove_listing RPC).
 * Karar tamamen sunucuda (atomik): geçmiş (komisyon/sipariş/ortaklık/talep) YOKSA ilan
 * GERÇEKTEN silinir; VARSA arşivlenir + aktif ortaklıklar sonlandırılıp ortaklara bildirim gider.
 * İstemcinin geçmişi bilmesine gerek yok → eksik yüklenmiş store yüzünden ortaklık/talep
 * geçmişi CASCADE ile sessizce silinemez, komisyon FK'siyle de patlamaz.
 */
export async function removeListingLive(listingId: string): Promise<"deleted" | "archived" | false> {
  if (!supabase) return "deleted"; // demo/live-değil: yerel silme yeterli
  const { data, error } = await supabase.rpc("remove_listing", { p_listing_id: listingId });
  if (error) { console.warn("Listing remove failed", error); return false; }
  if (data === "deleted" || data === "archived") return data;
  console.warn("Listing remove unexpected result", data);
  return false;
}

/** Ekstra kategori ekle/guncelle (admin). key uniq -> upsert. */
export async function saveCategoryLive(c: { id?: string; key: string; label: string; slug: string; image: string; subcategories: Array<{ label: string; slug: string }>; sortOrder: number; isActive: boolean }) {
  if (!supabase) return;
  const row: Record<string, unknown> = { key: c.key, label: c.label, slug: c.slug, image: c.image, subcategories: c.subcategories, sort_order: c.sortOrder, is_active: c.isActive };
  if (c.id) row.id = c.id;
  const { error } = await supabase.from("categories").upsert(row, { onConflict: "key" });
  if (error) console.warn("Category upsert failed", error);
}
export async function deleteCategoryLive(id: string) {
  if (!supabase) return;
  const { error } = await supabase.from("categories").delete().eq("id", id);
  if (error) console.warn("Category delete failed", error);
}

/** Admin panelden gizlenen kategori key'lerini getirir (gezinme yüzeylerinden gizlenir). */
export async function fetchHiddenCategories(): Promise<string[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from("hidden_categories").select("category_key");
  if (error) { console.warn("Hidden categories fetch failed", error); return []; }
  return (data ?? []).map((r) => r.category_key as string);
}
/** Bir kategoriyi gizle (hidden=true) ya da göster (hidden=false). Admin. */
export async function setHiddenCategoryLive(key: string, hidden: boolean): Promise<void> {
  if (!supabase) return;
  const { error } = hidden
    ? (await supabase.from("hidden_categories").upsert({ category_key: key }, { onConflict: "category_key" }))
    : (await supabase.from("hidden_categories").delete().eq("category_key", key));
  if (error) console.warn("Hidden category update failed", error);
}
/** Toplu ekstra kategori yukleme (JSON ice aktarim). key uniq -> upsert. */
export async function bulkInsertCategoriesLive(rows: Array<{ id: string; key: string; label: string; slug: string; image: string; subcategories: Array<{ label: string; slug: string }>; sortOrder: number; isActive: boolean }>) {
  if (!supabase || rows.length === 0) return;
  const payload = rows.map((c) => ({ id: c.id, key: c.key, label: c.label, slug: c.slug, image: c.image, subcategories: c.subcategories, sort_order: c.sortOrder, is_active: c.isActive }));
  const { error } = await supabase.from("categories").upsert(payload, { onConflict: "key" });
  if (error) console.warn("Bulk category insert failed", error);
}

/** Blog yazisi ekle/guncelle (admin). slug uniq -> upsert. */
export async function saveBlogPostLive(p: { id?: string; slug: string; category: string; title: string; excerpt: string; author: string; authorRole: string; readMin: number; image: string; featured: boolean; body: string[]; status: string }) {
  if (!supabase) return;
  const row: Record<string, unknown> = {
    slug: p.slug, category: p.category, title: p.title, excerpt: p.excerpt, author: p.author, author_role: p.authorRole,
    read_min: p.readMin, image: p.image, featured: p.featured, body: p.body, status: p.status, updated_at: new Date().toISOString()
  };
  if (p.id) row.id = p.id;
  const { error } = await supabase.from("blog_posts").upsert(row, { onConflict: "slug" });
  if (error) console.warn("Blog upsert failed", error);
}
export async function deleteBlogPostLive(id: string) {
  if (!supabase) return;
  const { error } = await supabase.from("blog_posts").delete().eq("id", id);
  if (error) console.warn("Blog delete failed", error);
}
export async function saveContentPageLive(p: { slug: string; title: string; body: string; seoTitle: string; seoDescription: string }) {
  if (!supabase) return;
  const { error } = await supabase.from("content_pages").upsert({ slug: p.slug, title: p.title, body: p.body, seo_title: p.seoTitle, seo_description: p.seoDescription, updated_at: new Date().toISOString() }, { onConflict: "slug" });
  if (error) console.warn("Content page upsert failed", error);
}
export async function saveSeoSettingLive(p: { path: string; metaTitle: string; metaDescription: string; ogImage: string; noindex: boolean }) {
  if (!supabase) return;
  const { error } = await supabase.from("seo_settings").upsert({ path: p.path, meta_title: p.metaTitle, meta_description: p.metaDescription, og_image: p.ogImage, noindex: p.noindex, updated_at: new Date().toISOString() }, { onConflict: "path" });
  if (error) console.warn("SEO upsert failed", error);
}

/** Site duyurusunu (metin + aktiflik) gunceller (yalniz admin). */
export async function updateAnnouncementLive(text: string, active: boolean): Promise<boolean> {
  if (!supabase) return true; // demo/önizleme: yalnız yerel durum
  // Satırı geri iste (platform_settings herkese okunur): RLS'in sessizce 0 satır yazması "başarı" sayılmasın.
  const { data, error } = await supabase
    .from("platform_settings")
    .update({ announcement: text, announcement_active: active, updated_at: new Date().toISOString() })
    .eq("id", 1)
    .select("id")
    .maybeSingle();
  if (error) { console.warn("Announcement update failed", error); return false; }
  return !!data;
}

/** Platform ayarini gunceller (yalniz admin; RLS uygular). */
export async function updatePlatformSettingLive(key: string, value: boolean): Promise<boolean> {
  if (!supabase) return true; // demo/önizleme: yalnız yerel durum
  const column = SETTING_COLUMN[key];
  if (!column) return false; // bilinmeyen ayar: hiçbir şey yazılmadı
  const { data, error } = await supabase
    .from("platform_settings")
    .update({ [column]: value, updated_at: new Date().toISOString() })
    .eq("id", 1)
    .select("id")
    .maybeSingle();
  if (error) { console.warn("Platform setting update failed", error); return false; }
  return !!data;
}

export function makeUuid() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (char) =>
    (Number(char) ^ (Math.random() * 16) >> (Number(char) / 4)).toString(16)
  );
}

export async function ensureProfile(user: User) {
  if (!supabase || !isLiveUser(user)) return;

  // SECURITY DEFINER RPC ile upsert: phone kolon-SELECT grant'ı kaldırıldığından (20260813130000)
  // profiles TABLO-SELECT'i yok → düz upsert (INSERT ON CONFLICT) "permission denied" (42501) verirdi.
  // RPC sahip yetkisiyle yalnız auth.uid()'in kendi satırını yazar. Bkz 20260813160000.
  const { error } = await supabase.rpc("ensure_my_profile", {
    p_full_name: user.name,
    p_phone: user.phone || null,
    p_avatar_url: /^https?:\/\//i.test(user.avatar) ? user.avatar : null,
    p_bio: user.bio
  });

  if (error) console.warn("Supabase profile upsert failed", error);
}

export async function updateProfileLive(user: Pick<User, "id" | "name" | "phone" | "avatar" | "bio" | "verifiedPhone" | "expertiseCategories" | "city" | "username" | "districtId" | "website" | "instagram" | "cover">) {
  if (!supabase || !uuidPattern.test(user.id)) return false;

  const { error } = await supabase
    .from("profiles")
    .update({
      full_name: user.name,
      phone: user.phone || null,
      // Yalnız gerçek adres fotoğraf olarak yazılır (baş harf yer tutucusu ya da yerel dosya yolu yazılmaz).
      avatar_url: /^https?:\/\//i.test(user.avatar) ? user.avatar : null,
      cover_url: user.cover && user.cover.startsWith("https://") ? user.cover : null,
      bio: user.bio,
      verified_phone: user.verifiedPhone,
      expertise_categories: user.expertiseCategories ?? [],
      city: user.city?.trim() ? user.city.trim() : null,
      username:user.username||null,district_id:user.districtId||null,website_url:user.website||null,instagram_handle:user.instagram||null
    })
    .eq("id", user.id);

  if (error) {
    console.warn("Supabase profile update failed", error);
    return false;
  }

  return true;
}

export async function insertListing(listing: Listing): Promise<boolean> {
  return (await insertListingResult(listing)).ok;
}

/** Verilen ilanların sunucudaki durumu (toplu yüklemeden sonra kaçı yayında, kaçı incelemede). */
export async function fetchListingStatuses(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!supabase || !ids.length) return out;
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabase.from("listings").select("id, status").in("id", ids.slice(i, i + 100));
    for (const row of (data ?? []) as Array<{ id: string; status: string }>) out[row.id] = row.status;
  }
  return out;
}

export type ListingQuota = { used: number; limit: number | null; remaining: number | null; perCategory: number | null; fullCategories: string[] };

/** Kullanıcının açık ilan hakkı (sunucu: my_listing_quota). limit null = sınırsız (yönetici). */
export async function fetchMyListingQuota(): Promise<ListingQuota | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("my_listing_quota");
  if (error || !data || typeof data !== "object") return null;
  const row = data as { used?: number; limit?: number | null; remaining?: number | null; per_category?: number | null; full_categories?: unknown };
  return {
    used: Number(row.used) || 0,
    limit: row.limit ?? null,
    remaining: row.remaining ?? null,
    perCategory: row.per_category ?? null,
    fullCategories: Array.isArray(row.full_categories) ? row.full_categories.filter((c): c is string => typeof c === "string") : [],
  };
}

/** Yönetici: hesaba açık ilan hakkı tanır (max null → sınır kalkar). */
export async function adminSetListingLimit(userId: string, max: number | null, note?: string): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.rpc("admin_set_listing_limit", { p_user: userId, p_max: max, p_note: note ?? null });
  if (error) console.warn("admin_set_listing_limit failed", error);
  return !error;
}

/** insertListing + sunucunun ret nedeni (hız sınırı, yasaklı içerik, mükerrer harici kod...). */
export async function insertListingResult(listing: Listing): Promise<{ ok: boolean; code?: string; message?: string }> {
  const titleCheck = validateListingTitle(listing.title);
  if (!titleCheck.ok) return { ok: false, message: titleCheck.error ?? undefined };
  if (!supabase) return { ok: true };

  const { error } = await supabase.from("listings").insert({
    id: listing.id,
    owner_id: listing.ownerId,
    title: titleCheck.title,
    slug: listing.slug,
    description: listing.description,
    price: listing.price,
    currency: listing.currency || "TRY",
    commission_type: listing.commissionType,
    commission_value: listing.commissionValue,
    commission_tiers: listing.commissionTiers && listing.commissionTiers.length ? listing.commissionTiers : null,
    bonus_amount: listing.bonusAmount ?? null,
    bonus_quota: listing.bonusQuota ?? null,
    category: listing.category,
    location: listing.location,
    province_id: listing.provinceId ?? null,
    district_id: listing.districtId ?? null,
    neighborhood_id: listing.neighborhoodId ?? null,
    address_visibility: listing.addressVisibility ?? "neighborhood",
    location_note: listing.locationNote ?? null,
    status: listing.status,
    partnership_mode: listing.partnershipMode,
    external_id: listing.externalId ? listing.externalId : null,
    stock_count: listing.stockCount,
    min_partner_rating: listing.minPartnerRating,
    commission_due_days: listing.commissionDueDays,
    return_window_days: listing.returnWindowDays,
    attribution_window_days: listing.attributionWindowDays ?? 30,
    partner_rules: listing.partnerRules,
    delivery_note: listing.deliveryNote,
    contact_method: listing.contactMethod,
    sales_pitch: listing.salesPitch,
    share_templates: listing.shareTemplates ?? null,
    ad_assets: listing.adAssets ?? [],
    cover_image_url: listing.image || listing.imageUrl || null,
    tags: listing.tags,
    attributes: listing.attributes ?? {}
  });

  if (error) {
    console.warn("Supabase listing insert failed", error);
    return { ok: false, code: error.code, message: error.message };
  }

  return { ok: true };
}

// Yüklemede izin verilen tipler ve boyut sınırları (DB bucket limitiyle uyumlu).
const ALLOWED_IMAGE_TYPES: Record<string, string> = { png: "image/png", webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg" };
const ALLOWED_VIDEO_TYPES: Record<string, string> = { mp4: "video/mp4", mov: "video/quicktime", m4v: "video/x-m4v", webm: "video/webm" };
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024; // 10 MB (video dahil; bucket limiti)

// Görseli canvas ile verilen boyut/kalitede hedef formata çevirir (varsayılan WebP:
// JPEG'e göre ~%25-35 daha küçük, tüm modern tarayıcılar destekler). WebP encode
// başarısızsa (çok eski tarayıcı → toBlob null) OTOMATİK JPEG'e düşer → kayıp yok.
async function renderImage(bitmap: ImageBitmap, maxDim: number, quality: number, mime: string): Promise<{ blob: Blob; type: string } | null> {
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // Saydam PNG (logo, dekupe ürün) JPEG'e çevrilince arka plan SİYAH çıkıyordu → önce beyaz zemin.
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  const encode = (m: string) => new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), m, quality));
  let blob = await encode(mime);
  // toBlob istenen türü desteklemezse tarayıcı PNG döndürebilir veya null; JPEG'e düş.
  if ((!blob || blob.size === 0 || (mime === "image/webp" && blob.type !== "image/webp")) && mime !== "image/jpeg") blob = await encode("image/jpeg");
  if (!blob || blob.size === 0) return null;
  return { blob, type: blob.type || "image/jpeg" };
}

/** HEIC/HEIF (iPhone fotoğrafı) mi? Tür bilgisi boş gelebildiği için ilk baytlara da bakılır. */
async function isHeicBlob(blob: Blob): Promise<boolean> {
  if (/image\/hei[cf]/i.test(blob.type)) return true;
  try {
    const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const brand = String.fromCharCode(...Array.from(head.slice(4, 12)));
    return /^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)/.test(brand);
  } catch {
    return false;
  }
}

let heicLoader: Promise<((o: { blob: Blob; toType: string; quality: number }) => Promise<Blob | Blob[]>) | null> | null = null;
/** HEIC çözücü (public/vendor, ~1,3 MB) YALNIZ HEIC seçildiğinde yüklenir; diğer herkes hiç indirmez. */
function loadHeicConverter() {
  if (heicLoader) return heicLoader;
  heicLoader = new Promise((resolve) => {
    const w = window as unknown as { heic2any?: (o: { blob: Blob; toType: string; quality: number }) => Promise<Blob | Blob[]> };
    if (w.heic2any) return resolve(w.heic2any);
    const el = document.createElement("script");
    el.src = "/vendor/heic2any-0.0.4.min.js";
    el.async = true;
    el.onload = () => resolve(w.heic2any ?? null);
    el.onerror = () => { heicLoader = null; resolve(null); };
    document.head.appendChild(el);
  });
  return heicLoader;
}

/** Tarayıcının çizebileceği görsel: Safari HEIC'i kendisi açar; Chrome/Edge açamazsa JPEG'e çevrilir. */
async function decodeImageBitmap(blob: Blob): Promise<ImageBitmap> {
  const open = async (b: Blob) => {
    // EXIF yönü (telefonda dik çekilen fotoğraf yan yatmasın).
    try { return await createImageBitmap(b, { imageOrientation: "from-image" } as ImageBitmapOptions); }
    catch (e) { if (e instanceof TypeError) return await createImageBitmap(b); throw e; }
  };
  try {
    return await open(blob);
  } catch (e) {
    if (!(await isHeicBlob(blob))) throw e;
    const convert = await loadHeicConverter();
    if (!convert) throw new Error(HEIC_ERROR);
    const out = await convert({ blob, toType: "image/jpeg", quality: 0.92 });
    return await open(Array.isArray(out) ? out[0] : out);
  }
}
const HEIC_ERROR = "Bu fotoğraf (HEIC) açılamadı. JPG olarak kaydedip tekrar dene ya da iPhone'da Ayarlar › Kamera › Biçimler › En Uyumlu'yu seç.";

/**
 * UYGULAMA: görseli UZUN KENARI en fazla maxDim olacak şekilde küçültür (küçük görseli BÜYÜTMEZ,
 * dik fotoğraf 1600×2133 değil 1200×1600 olur), JPEG'e çevirir; hâlâ 5 MB üstündeyse kaliteyi düşürür.
 * Eski yol yalnız genişliğe bakıyordu: küçük görseller şişip bulanıklaşıyor, dik/uzun ekran
 * görüntüleri devasa çıkıyordu.
 */
async function nativeFitImage(uri: string, maxDim: number, compress: number): Promise<{ uri: string; bytes: ArrayBuffer | null; width: number; height: number }> {
  const save = async (q: number, dim: number) => {
    try {
      const ref = await ImageManipulator.manipulate(uri).renderAsync();
      const longest = Math.max(ref.width, ref.height);
      let out = ref;
      if (longest > dim) {
        const scale = dim / longest;
        out = await ImageManipulator.manipulate(ref).resize({ width: Math.max(1, Math.round(ref.width * scale)), height: Math.max(1, Math.round(ref.height * scale)) }).renderAsync();
      }
      const r = await out.saveAsync({ compress: q, format: SaveFormat.JPEG, base64: true });
      return { ...r, width: out.width, height: out.height };
    } catch {
      // Eski sürüm / beklenmeyen hata: önceki yöntem (genişliğe göre).
      const r = await manipulateAsync(uri, [{ resize: { width: dim } }], { compress: q, format: SaveFormat.JPEG, base64: true });
      return { ...r };
    }
  };
  let r = await save(compress, maxDim);
  let bytes = r.base64 ? base64ToArrayBuffer(r.base64) : null;
  if (bytes && bytes.byteLength > MAX_IMAGE_BYTES) {
    r = await save(0.6, Math.round(maxDim * 0.8));
    bytes = r.base64 ? base64ToArrayBuffer(r.base64) : null;
  }
  return { uri: r.uri, bytes: bytes && looksLikeImage(bytes) ? bytes : null, width: r.width, height: r.height };
}

// Web'de görseli en fazla maxDim px + hedef MB altına OTOMATİK sıkıştırır. Hedefe
// ulaşana kadar önce kaliteyi sonra boyutu kademeli düşürür; böylece kullanıcı hiçbir
// zaman "dosya çok büyük" hatası almaz. Native'de (canvas yok) blob aynen döner.
async function compressImageBlob(
  blob: Blob,
  maxDim = 1600,
  quality = 0.82,
  maxBytes = MAX_IMAGE_BYTES,
  mime = "image/webp"
): Promise<{ blob: Blob; contentType: string }> {
  try {
    if (typeof document === "undefined" || typeof createImageBitmap === "undefined") {
      return { blob, contentType: blob.type || "image/jpeg" };
    }
    const bitmap = await decodeImageBitmap(blob);
    let dim = maxDim;
    let q = quality;
    let best: { blob: Blob; type: string } | null = null;
    // En fazla 6 deneme: hedef altına inince dur. Önce kalite (0.82->0.5), sonra
    // boyut (%20 küçült) düşer. Kod pratikte 2-3 denemede biter.
    for (let i = 0; i < 6; i++) {
      const out = await renderImage(bitmap, dim, q, mime);
      if (out && out.blob.size > 0) {
        best = out;
        if (out.blob.size <= maxBytes) break;
      }
      if (q > 0.5) q = Math.max(0.5, q - 0.12);
      else dim = Math.round(dim * 0.8);
    }
    if (best && best.blob.size > 0) return { blob: best.blob, contentType: best.type };
  } catch (e) {
    console.warn("Görsel sıkıştırma atlandı:", (e as Error)?.message);
    // Çözülemeyen HEIC'i "image/jpeg" etiketiyle yüklemek bozuk ilan görseli üretiyordu → açık hata.
    if ((e as Error)?.message === HEIC_ERROR || await isHeicBlob(blob)) throw new Error(HEIC_ERROR);
  }
  return { blob, contentType: blob.type || "image/jpeg" };
}

// Görseli Supabase storage'a yükler ve public URL döndürür. Web (blob:/data:) ve
// native (file:) URI'lerini destekler. Zaten yüklü http(s) URL'leri aynen döner.
/**
 * UYGULAMADA yerel görsel okuma: `fetch(file://…)` YERİNE görsel işleyicinin verdiği base64 kullanılır.
 * Neden: yerel dosyayı fetch ile okumak bazı ortamlarda (Expo Go'nun kodlanmış önbellek yolu) dosya yerine
 * "File not found" metnini döndürüyor; profil fotoğrafı yolu bu yanıtı denetlemeden yüklediği için sunucuya
 * 14 baytlık bozuk dosya yazılıyor, fotoğraf hiç görünmüyordu (2026-11-13, emülatörde doğrulandı).
 */
function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const decoded = atob(base64);
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
  return bytes.buffer;
}

/** Yüklenen şeyin gerçekten görsel olduğunu ilk baytlardan doğrular (JPEG / PNG / WebP / GIF). */
function looksLikeImage(buffer: ArrayBuffer): boolean {
  const b = new Uint8Array(buffer.slice(0, 12));
  if (b.length < 12) return false;
  if (b[0] === 0xff && b[1] === 0xd8) return true; // JPEG
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return true; // PNG
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return true; // GIF
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return true; // WebP
  return false;
}

export async function uploadListingImage(uri: string, userId: string) {
  if (!supabase) return uri;
  if (!uuidPattern.test(userId) || !uri) throw new Error("Görsel için geçerli hesap ve dosya gerekli.");
  // Zaten uzak bir URL ise (ör. Supabase public URL veya stok görsel) tekrar yükleme.
  if (/^https?:\/\//i.test(uri)) return uri;

  const extension = uri.split(".").pop()?.split("?")[0]?.toLowerCase() || "jpg";
  const isVideo = Boolean(ALLOWED_VIDEO_TYPES[extension]);
  let contentType = ALLOWED_IMAGE_TYPES[extension] ?? ALLOWED_VIDEO_TYPES[extension] ?? "image/jpeg";
  let ext = extension;

  // NATIVE görsel: web'deki canvas sıkıştırması native'de çalışmaz (document yok),
  // bu yüzden yükleme öncesi expo-image-manipulator ile 1600px'e ölçekle + sıkıştır.
  // Web'de aşağıdaki compressImageBlob (canvas) yolu kullanılır.
  let workUri = uri;
  let nativeBytes: ArrayBuffer | null = null; // uygulamada: görsel işleyiciden doğrudan baytlar (fetch yok)
  if (!isVideo && Platform.OS !== "web") {
    try {
      const fit = await nativeFitImage(uri, 1600, 0.8);
      workUri = fit.uri;
      contentType = "image/jpeg";
      ext = "jpg";
      nativeBytes = fit.bytes;
    } catch (e) {
      console.warn("Görsel ölçeklenemedi, orijinal yüklenecek:", (e as Error)?.message);
    }
  }

  let body: Blob = new Blob([]);
  if (!nativeBytes) {
    let response: Response;
    try {
      response = await fetch(workUri);
    } catch (e) {
      console.warn("Görsel okunamadı:", (e as Error)?.message);
      throw new Error("Görsel yüklenemedi. Dosyanı ve bağlantını kontrol et.");
    }
    if (response.status && !response.ok) throw new Error("Görsel okunamadı.");
    body = await response.blob();
  }

  // Görselleri (video değil) hedef MB altına OTOMATİK sıkıştır/ölçekle (web: canvas;
  // native: yukarıda zaten ölçeklendi, burada boyut yine yüksekse ikinci geçiş).
  if (!isVideo && !nativeBytes) {
    // ANA görsel WebP (JPEG'e göre ~%25-35 küçük → hızlı LCP + az bant); desteklenmezse JPEG.
    const compressed = await compressImageBlob(body, 1600, 0.82, MAX_IMAGE_BYTES, "image/webp");
    body = compressed.blob;
    contentType = compressed.contentType;
    ext = contentType === "image/webp" ? "webp" : "jpg";
    // Sıkıştırma atlandıysa (bozuk / tanınmayan dosya) içeriği doğrula: görsel değilse YÜKLEME.
    if (!looksLikeImage(await body.slice(0, 12).arrayBuffer())) throw new Error("Bu dosya bir fotoğraf değil ya da bozuk. JPG, PNG veya WebP fotoğraf seç.");
  }

  // Video sıkıştırılamadığı için hard limiti aşarsa reddet. Görsel ise sıkıştırma
  // zaten en aza indirdi; nadiren limit üstü kalırsa yine de yüklemeyi dener
  // (kullanıcıya "çok büyük" hatası çıkarmamak için).
  const bodySize = nativeBytes ? nativeBytes.byteLength : body.size;
  if (!bodySize || bodySize > (isVideo ? MAX_MEDIA_BYTES : MAX_IMAGE_BYTES)) {
    console.warn(`Video çok büyük (${Math.round(bodySize / 1024 / 1024)}MB > ${Math.round(MAX_MEDIA_BYTES / 1024 / 1024)}MB)`);
    throw new Error("Görsel yüklenemedi. Dosyanı ve bağlantını kontrol et.");
  }

  const id = makeUuid();
  const path = `${userId}/${id}.${ext}`;
  const { error } = await supabase.storage.from("listing-images").upload(path, nativeBytes ?? await storageBody(body), { contentType, upsert: false });
  if (error) {
    console.warn("Supabase listing image upload failed", error);
    throw new Error("Görsel yüklenemedi. Dosyanı ve bağlantını kontrol et.");
  }

  // KART VARYANTI (<uuid>-t.jpg): kartlar ~180-256px, ama tam boyut (1600px) görsel
  // indiriliyordu. Supabase görsel dönüşümü bu planda kapalı (render/image → 403), o yüzden
  // küçüğü burada üretip yanına koyuyoruz. Başarısız olursa sorun değil: SafeRemoteImage
  // küçüğü bulamazsa orijinale döner (bkz. lib/image-url.ts).
  if (!isVideo) {
    try {
      let thumbBlob: Blob | null = null;
      let thumbBytes: ArrayBuffer | null = null;
      if (Platform.OS === "web") {
        // Thumbnail JPEG kalır (-t.jpg): cardImageUrl her zaman -t.jpg ister; küçük olduğu
        // için WebP kazancı ihmal edilebilir, format tutarlılığı (eski+yeni) daha değerli.
        const t = await compressImageBlob(body, 512, 0.72, 120 * 1024, "image/jpeg");
        // Kart HER ZAMAN <uuid>-t.jpg ister; yoksa 400/ORB hatası + tam-boyut yükleme (perf
        // kaybı) olur. O yüzden canvas başarıyla küçülttüyse (blob>0, hep JPEG) thumb'ı HER
        // ZAMAN yükle — "yalnız daha küçükse" koşulu yüzünden zaten-ufak/eski görsellerde
        // thumb hiç oluşmuyordu → her kartta ORB hatası. Format tutarlı (canvas→JPEG).
        if (t.blob.size > 0) thumbBlob = t.blob;
      } else {
        // NATIVE: compressImageBlob canvas'a dayanır ve burada blob'u AYNEN döndürür.
        // Gerçek küçültme için image-manipulator şart.
        const small = await nativeFitImage(workUri, 512, 0.7);
        thumbBytes = small.bytes;
        if (!thumbBytes) {
          const smallResponse = await fetch(small.uri);
          if (!smallResponse.status || smallResponse.ok) thumbBlob = await smallResponse.blob();
        }
      }
      if (thumbBytes || (thumbBlob && thumbBlob.size > 0)) {
        // Supabase yükleme hatasında istisna FIRLATMAZ, { error } döndürür. Eskiden sonuç hiç
        // okunmuyordu → geçici bir ağ/zaman aşımı hatası küçük sürümü sessizce kaybettiriyordu
        // (canlıda 10 kart her açılışta 400 + tam boy indirme yapıyordu). Bir kez yeniden dene.
        const thumbBody = thumbBytes ?? await storageBody(thumbBlob!);
        for (let attempt = 0; attempt < 2; attempt++) {
          const { error: thumbError } = await supabase.storage
            .from("listing-images")
            .upload(`${userId}/${id}-t.jpg`, thumbBody, { contentType: "image/jpeg", upsert: true });
          if (!thumbError) break;
          if (attempt === 1) console.warn("Kart varyantı yüklenemedi (orijinal kullanılacak):", thumbError.message);
        }
      }
    } catch (e) {
      console.warn("Kart varyantı üretilemedi (orijinal kullanılacak):", (e as Error)?.message);
    }
  }

  return supabase.storage.from("listing-images").getPublicUrl(path).data.publicUrl;
}

/**
 * TOPLU İLAN / XML: tedarikçinin görsel bağlantısını KENDİ depomuza kopyalar (büyük pazar yerleri gibi).
 * Neden: dış bağlantıda tedarikçi görseli silerse/taşırsa ilan görseli kırılır, kart küçüğü (-t.jpg) de
 * olmadığı için her kart tam boy dış görseli indirir. Kopyalanan görsel normal yükleme hattından geçer
 * (WebP, 1600 px, küçük sürüm). Tedarikçi sunucusu tarayıcıdan indirmeye izin vermezse (CORS), zaman
 * aşımında ya da dosya görsel değilse ORİJİNAL bağlantı aynen döner → yükleme asla bu yüzden düşmez.
 * Yalnız web: uygulamada uzak görseli yerel dosyaya indirmek ayrı izin/akış ister.
 */
export async function rehostListingImage(url: string, userId: string): Promise<string> {
  const clean = String(url ?? "").trim();
  if (!clean) return clean;
  if (Platform.OS !== "web" || typeof document === "undefined" || !/^https:\/\//i.test(clean)) return uploadListingImage(clean, userId);
  if (/\.supabase\.co\/storage\/v1\//i.test(clean)) return clean;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  let objectUrl: string | null = null;
  try {
    const res = await fetch(clean, { mode: "cors", signal: ctrl.signal, credentials: "omit", referrerPolicy: "no-referrer" });
    if (!res.ok) return clean;
    const declared = Number(res.headers.get("content-length") || 0);
    if (declared > 25 * 1024 * 1024) return clean;
    const blob = await res.blob();
    if (!blob.size || blob.size > 25 * 1024 * 1024) return clean;
    const head = await blob.slice(0, 12).arrayBuffer();
    if (!looksLikeImage(head) && !(await isHeicBlob(blob))) return clean;
    objectUrl = URL.createObjectURL(blob);
    return await uploadListingImage(objectUrl, userId);
  } catch {
    return clean;
  } finally {
    clearTimeout(timer);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Profil kapağı: kırpma ekranından gelen 3:1 görseli yükler ve herkese açık adresini döner.
 * Görsel her zaman aynı oranda (1500×500) kaydedildiği için hiçbir ekranda düzeni bozmaz.
 */
export async function uploadProfileCover(uri: string, userId: string) {
  if (!supabase) return uri;
  if (!uuidPattern.test(userId) || !uri) throw new Error("Görsel için geçerli hesap ve dosya gerekli.");
  if (/^https?:\/\//i.test(uri)) return uri;
  const path = `${userId}/cover-${makeUuid()}.jpg`;
  let upload: { body: Blob | ArrayBuffer; contentType: string };
  if (Platform.OS !== "web") {
    let bytes: ArrayBuffer | null = null;
    try {
      bytes = (await nativeFitImage(uri, 1500, 0.84)).bytes;
    } catch (e) {
      console.warn("Kapak işlenemedi:", (e as Error)?.message);
    }
    if (!bytes || !looksLikeImage(bytes)) throw new Error("Görsel okunamadı. Başka bir fotoğraf seçip tekrar dene.");
    if (bytes.byteLength > MAX_IMAGE_BYTES) throw new Error("Görsel en fazla 5 MB olabilir.");
    upload = { body: bytes, contentType: "image/jpeg" };
  } else {
    let response: Response;
    try { response = await fetch(uri); }
    catch { throw new Error("Görsel yüklenemedi. Dosyanı ve bağlantını kontrol et."); }
    if (response.status && !response.ok) throw new Error("Görsel okunamadı. Başka bir fotoğraf seçip tekrar dene.");
    const compressed = await compressImageBlob(await response.blob(), 1500, 0.84, MAX_IMAGE_BYTES);
    if (!compressed.blob.size || compressed.blob.size > MAX_IMAGE_BYTES) throw new Error("Görsel en fazla 5 MB olabilir.");
    upload = { body: await storageBody(compressed.blob), contentType: compressed.contentType };
  }
  const { error } = await supabase.storage.from("profile-avatars").upload(path, upload.body, { contentType: upload.contentType, upsert: false });
  if (error) {
    console.warn("Supabase profile cover upload failed", error);
    throw new Error("Görsel yüklenemedi. Dosyanı ve bağlantını kontrol et.");
  }
  return supabase.storage.from("profile-avatars").getPublicUrl(path).data.publicUrl;
}

export async function uploadProfileAvatar(uri: string, userId: string) {
  if (!supabase) return uri;
  if (!uuidPattern.test(userId) || !uri) throw new Error("Görsel için geçerli hesap ve dosya gerekli.");
  // Zaten uzak URL ise tekrar yükleme (web blob:/data: ve native file: desteklenir).
  if (/^https?:\/\//i.test(uri)) return uri;

  const path = `${userId}/avatar-${makeUuid()}.jpg`;
  let upload: { body: Blob | ArrayBuffer; contentType: string };
  if (Platform.OS !== "web") {
    // UYGULAMA: 512 px'e küçült ve baytları doğrudan görsel işleyiciden al (yerel dosyayı fetch ile okuma).
    let bytes: ArrayBuffer | null = null;
    try {
      bytes = (await nativeFitImage(uri, 512, 0.85)).bytes;
    } catch (e) {
      console.warn("Avatar işlenemedi:", (e as Error)?.message);
    }
    if (!bytes || !looksLikeImage(bytes)) throw new Error("Görsel okunamadı. Başka bir fotoğraf seçip tekrar dene.");
    if (bytes.byteLength > MAX_IMAGE_BYTES) throw new Error("Görsel en fazla 5 MB olabilir.");
    upload = { body: bytes, contentType: "image/jpeg" };
  } else {
    let response: Response;
    try {
      response = await fetch(uri);
    } catch (e) {
      console.warn("Avatar okunamadı:", (e as Error)?.message);
      throw new Error("Görsel yüklenemedi. Dosyanı ve bağlantını kontrol et.");
    }
    if (response.status && !response.ok) throw new Error("Görsel okunamadı. Başka bir fotoğraf seçip tekrar dene.");
    // Avatar için 512px yeterli; hedef MB altına otomatik sıkıştır.
    const compressed = await compressImageBlob(await response.blob(), 512, 0.85, MAX_IMAGE_BYTES);
    const body = compressed.blob;
    if (!body.size || body.size>MAX_IMAGE_BYTES) throw new Error("Görsel en fazla 5 MB olabilir.");
    upload = { body: await storageBody(body), contentType: compressed.contentType };
  }
  const { error } = await supabase.storage.from("profile-avatars").upload(path, upload.body, {
    contentType: upload.contentType,
    upsert: false
  });

  if (error) {
    console.warn("Supabase profile avatar upload failed", error);
    throw new Error("Görsel yüklenemedi. Dosyanı ve bağlantını kontrol et.");
  }

  return supabase.storage.from("profile-avatars").getPublicUrl(path).data.publicUrl;
}

// Ortaklık katılımı SUNUCU-doğrulamalı RPC üzerinden: invite kodu SQL'de doğrulanır,
// onay modu 'pending' yapılır, reddedilen yeniden açılır. Doğrudan insert/update RLS'e
// takılan (ortak UPDATE yapamaz) reopen'ı da çözer. Yeni + reopen için tek yol.
export async function partnerJoinLive(partnership: Partnership, inviteCode?: string): Promise<boolean> {
  if (!supabase) return true;
  const { data, error } = await supabase.rpc("partner_join", {
    p_partnership_id: partnership.id,
    p_listing_id: partnership.listingId,
    p_ref_code: partnership.refCode,
    p_invite_code: inviteCode ?? null,
    p_note: partnership.note ?? "",
    p_share_channel: partnership.shareChannel ?? "",
    p_audience: partnership.audience ?? "",
    p_platform_handle: partnership.platformHandle ?? "",
    p_reach: partnership.reachEstimate ?? 0,
    // Ortağın önerdiği komisyon (ilanın komisyon türüyle aynı birim). Sunucu yalnız onay bekleyen
    // başvuruda saklar; açık/davetli katılımda yok sayar.
    p_proposed_value: partnership.proposedCommissionValue ?? null
  });
  if (error) {
    console.warn("Supabase partner_join RPC failed", error);
    // Günlük başvuru sınırı (yeni üye, 10/gün): sunucunun açıklaması kullanıcıya aynen gösterilir; genel hata metni nedeni söylemiyordu.
    if (/başvuru sınırı/i.test(error.message || "")) showToast(error.message);
    return false;
  }
  const row=Array.isArray(data)?data[0]:data;
  if(!row||!uuidPattern.test(row.r_id)||!["active","pending","blocked","cancelled","rejected","completed"].includes(row.r_status))return false;
  partnership.id=row.r_id;partnership.status=row.r_status;
  // The server snapshots the agreement. Read it back so the immediate detail view
  // uses the committed terms rather than the possibly stale catalogue values.
  // Hesap özeti ve canlı güncellemeyle AYNI eşleyici (bonus kilidi, öneri, özel oran dahil): yeniden açılan
  // başvuruda sunucu özel oranı siler ve şartları tazeler; yerel kayıt da öyle olmalı.
  const stored=await fetchPartnershipLive(row.r_id);
  if(stored)Object.assign(partnership,stored);
  else if(partnership.status!=="active")partnership.approvedAt=undefined;
  return true;
}

/** Sunucudaki ortaklık satırını (tek eşleyiciyle) okur; okunamazsa null. */
export async function fetchPartnershipLive(partnershipId: string): Promise<Partnership | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from("partnerships").select("*").eq("id", partnershipId).maybeSingle();
  if (error || !data) return null;
  return mapPartnershipRow(data);
}

// Sunucunun kullanıcıya yönelik (Türkçe) açıklaması varsa onu, yoksa genel metni döndürür. İç hata
// metinleri (İngilizce, teknik) kullanıcıya gösterilmez.
function serverMessage(error: { message?: string } | null | undefined, fallback: string): string {
  const text = (error?.message ?? "").trim();
  return text && text.length <= 200 && /[çğıöşüÇĞİÖŞÜ]/.test(text) ? text : fallback;
}

export type ApprovePartnershipResult = { ok: true; outcome: "approved" | "approved_with_proposal" | "noop"; partnership: Partnership | null } | { ok: false; message: string };

/**
 * Satıcı başvuruyu onaylar (approve_partnership RPC). `acceptProposal` doğruysa ve ortağın önerisi ilan
 * oranından yüksekse sunucu öneriyi ortağa özel oran olarak yazar. Kontenjan vb. sunucu kuralları hata
 * fırlatabilir; açıklaması kullanıcıya gösterilmek üzere döner.
 */
export async function approvePartnershipLive(partnershipId: string, acceptProposal = false): Promise<ApprovePartnershipResult> {
  const fallback = "Başvuru onayı kaydedilemedi. Kontenjanı kontrol edip tekrar dene.";
  if (!supabase) return { ok: true, outcome: "approved", partnership: null };
  const { data, error } = await supabase.rpc("approve_partnership", { p_id: partnershipId, p_accept_proposal: acceptProposal });
  if (error) { console.warn("Supabase approve_partnership RPC failed", error); return { ok: false, message: serverMessage(error, fallback) }; }
  if (data !== "approved" && data !== "approved_with_proposal" && data !== "noop") return { ok: false, message: fallback };
  return { ok: true, outcome: data, partnership: await fetchPartnershipLive(partnershipId) };
}

// Yalnız durum değişikliği (ör. engeli kaldırma: blocked → cancelled). Öteki alanlara dokunmaz.
export async function setPartnershipStatusLive(partnershipId: string, status: Partnership["status"]): Promise<{ ok: boolean; message?: string }> {
  if (!supabase) return { ok: true };
  const { data, error } = await supabase.from("partnerships").update({ status }).eq("id", partnershipId).select("id").maybeSingle();
  if (error) { console.warn("Supabase partnership status update failed", error); return { ok: false, message: serverMessage(error, "") || undefined }; }
  return { ok: !!data };
}

// Toplu ödeme kaydı: bir ortağın (ops. tek ilan) borçlu komisyonlarını tek işlemde
// seller_paid yapar + payout kaydı oluşturur (record_payout RPC). Platform para tutmaz.
export async function recordPayoutLive(partnerId: string, listingId: string | null): Promise<boolean> {
  if (!supabase) return true;
  const { error } = await supabase.rpc("record_payout", { p_partner_id: partnerId, p_listing_id: listingId, p_note: null });
  if (error) { console.warn("Supabase record_payout RPC failed", error); return false; }
  return true;
}

// insertPartnership KALDIRILDI: ortaklık katılımı artık yalnız partner_join RPC ile
// (sunucu-doğrulamalı). Doğrudan, sertleştirilmemiş insert yolu bırakılmadı.

// Herkese açık ortak liderlik tablosu (RLS'ten bağımsız agregat view). Boş dönerse
// (cold-start / önizleme) çağıran istemci-agregasyonuna düşer.
export type PublicLeaderRow = { partnerId: string; fullName: string; verifiedIdentity: boolean; confirmedSales: number; paidEarned: number };
export async function loadPartnerLeaderboardLive(limit = 10): Promise<PublicLeaderRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("partner_leaderboard_public")
    .select("partner_id, full_name, verified_identity, confirmed_sales, paid_earned")
    .order("confirmed_sales", { ascending: false })
    .limit(limit);
  if (error) { console.warn("Supabase leaderboard load failed", error); return []; }
  return (data ?? []).map((r) => ({
    partnerId: String(r.partner_id),
    fullName: String(r.full_name ?? ""),
    verifiedIdentity: Boolean(r.verified_identity),
    confirmedSales: Number(r.confirmed_sales ?? 0),
    paidEarned: Number(r.paid_earned ?? 0)
  }));
}

// Per-ortak komisyon override (satıcı = ilan sahibi; partnerships UPDATE RLS'i sahibe izinli).
// `onError`: sunucunun açıklaması (ör. "Özel komisyon, anlaşılan komisyonun altında olamaz.") çağırana iletilir.
export async function setPartnershipCommissionLive(partnershipId: string, type: "rate" | "fixed" | null, value: number | null, onError?: (message: string) => void): Promise<boolean> {
  if (!supabase) return true;
  const {data,error}=await supabase.from("partnerships").update({commission_override_type:type,commission_override_value:value}).eq("id",partnershipId).select("id").maybeSingle();
  if(error){console.warn("Supabase commission override update failed",error);const message=serverMessage(error,"");if(message)onError?.(message);return false;}
  return !!data;
}

export async function updatePartnershipStatus(partnership: Partnership): Promise<boolean> {
  if (!supabase) return true;
  const { data,error } = await supabase
    .from("partnerships")
    .update({
      status: partnership.status,
      rejection_reason: partnership.rejectionReason ?? null,
      share_channel: partnership.shareChannel ?? null,
      audience: partnership.audience ?? null,
      platform_handle: partnership.platformHandle ?? null,
      reach_estimate: partnership.reachEstimate ?? 0,
      approved_at: partnership.approvedAt ?? null
    })
    .eq("id", partnership.id).select("id").maybeSingle();
  if (error) { console.warn("Supabase partnership update failed", error); return false; }
  return !!data;
}

// Ortağın KENDİ ortaklığından ayrılması. RLS yalnız ilan-sahibine (satıcı) partnership
// UPDATE izni verir; bu yüzden ortak-iptali SECURITY DEFINER `leave_partnership` RPC'den
// yapılır (yalnız partner_id = auth.uid() iken; aktif ortaklık → 'left', onay bekleyen başvuru →
// 'withdrawn' olarak cancelled'a çekilir).
export async function leavePartnershipLive(partnershipId: string): Promise<boolean> {
  if (!supabase) return true;
  const { data, error } = await supabase.rpc("leave_partnership", { p_id: partnershipId });
  if (error) { console.warn("leave partnership failed", error); return false; }
  return data === "left" || data === "withdrawn";
}

export async function insertLead(lead: Lead): Promise<boolean> {
  if (!supabase) return true;
  const { error } = await supabase.from("leads").insert({
    id: lead.id,
    listing_id: lead.listingId,
    partnership_id: lead.partnershipId,
    buyer_name: lead.buyerName,
    buyer_phone: lead.buyerPhone,
    note: lead.note,
    source: lead.source,
    intent: lead.intent,
    status: lead.status
  });
  if (error) { console.warn("Supabase lead insert failed", error); return false; }
  return true;
}

export type ReferralLink = {
  refCode: string;
  partnershipId: string;
  listingId: string;
  slug: string;
  title: string;
  price: number;
  category: string;
  location: string;
  imageUrl?: string;
  /** Ortaklığın ANLAŞILAN atıf penceresi (join'de kilitlenen snapshot; canlı ilanınki DEĞİL).
   *  Satıcı pencereyi sonradan kısaltsa bile ortak anlaştığı krediyi korur. */
  attributionWindowDays?: number;
  // Landing güven bandı (yabancı ziyaretçinin "kime güveneceğim" bariyeri için).
  partnerName?: string;
  partnerVerified?: boolean;
  partnerSales?: number;
  sellerRating?: number;
  sellerVerified?: boolean;
};

export async function resolveReferralLink(slug: string, refCode: string): Promise<ReferralLink | null> {
  if (!supabase || !slug || !refCode) return null;

  // GÜVENLİK: doğrudan tablo SELECT'i yerine SECURITY DEFINER RPC — (slug, ref_code) çifti
  // SUNUCUDA zorlanır, tek satır döner. Blanket anon SELECT kaldırıldığından tüm-tablo
  // enumerasyonu (ad-soyad + satış hacmi dizini) artık mümkün değil.
  const { data, error } = await supabase.rpc("resolve_referral_link", { p_slug: slug, p_ref_code: refCode });
  const row = Array.isArray(data) ? data[0] : data;

  if (error || !row) {
    if (error) console.warn("Supabase referral resolve failed", error);
    return null;
  }
  const data2 = row as Record<string, unknown> as typeof row & { ref_code: string; partnership_id: string; listing_id: string; slug: string; title: string; price: number; commission_type: string; commission_value: number; category: string; location: string; image_url: string | null; agreed_attribution_window_days: number | null; partner_name: string | null; partner_verified: boolean | null; partner_sales: number | null; seller_rating: number | null; seller_verified: boolean | null };

  return {
    refCode: data2.ref_code,
    partnershipId: data2.partnership_id,
    listingId: data2.listing_id,
    slug: data2.slug,
    title: data2.title,
    price: Number(data2.price ?? 0),
    category: data2.category,
    location: data2.location,
    imageUrl: data2.image_url ?? undefined,
    attributionWindowDays: data2.agreed_attribution_window_days ?? undefined,
    partnerName: data2.partner_name ?? undefined,
    partnerVerified: data2.partner_verified ?? undefined,
    partnerSales: data2.partner_sales ?? undefined,
    sellerRating: data2.seller_rating != null ? Number(data2.seller_rating) : undefined,
    sellerVerified: data2.seller_verified ?? undefined
  };
}

export async function insertReferralLead(input: {
  listingId: string;
  partnershipId: string;
  buyerName: string;
  buyerPhone: string;
  note: string;
}) {
  if (!supabase) return false;

  const { error } = await supabase.from("leads").insert({
    id: makeUuid(),
    listing_id: input.listingId,
    partnership_id: input.partnershipId,
    buyer_name: input.buyerName,
    buyer_phone: input.buyerPhone,
    note: input.note,
    source: "web",
    intent: "warm",
    status: "new"
  });

  if (error) {
    console.warn("Supabase referral lead insert failed", error);
    return false;
  }

  return true;
}

export async function updateLeadStatusLive(lead: Lead): Promise<boolean> {
  if (!supabase) return true;
  const { error } = await supabase.from("leads").update({ status: lead.status }).eq("id", lead.id);
  if (error) { console.warn("Supabase lead update failed", error); return false; }
  return true;
}

// Atomik: order + commission + stok düşümü + lead-dönüşümü TEK RPC/transaction'da.
// Eskiden 3 ayrı yazımdı; commission başarısız olunca yetim order + yanlış stok kalıyordu.
// RPC ayrıca sahiplik/stok/aktiflik doğrulamasını sunucuda yapar. `listing` param'ı artık
// kullanılmıyor (RPC DB'den okur) ama çağrı yerleri değişmesin diye korunuyor.
export async function insertSaleFromLead(sale: Sale, _listing: Listing): Promise<boolean> {
  if (!supabase) return true;
  const { error } = await supabase.rpc("record_sale", {
    p_commission_id: sale.id,
    p_order_id: makeUuid(),
    p_listing_id: sale.listingId,
    p_partnership_id: sale.partnershipId,
    p_lead_id: sale.leadId ?? null,
    p_commission_amount: sale.commissionAmount,
    p_sale_amount: sale.amount,
    p_quantity: sale.quantity ?? 1,
    p_buyer_name: sale.buyerName ?? null,
    p_delivery_status: sale.deliveryStatus ?? "confirmed",
    p_return_until: sale.returnUntil ?? null,
    p_status: sale.status,
    p_approved_at: sale.approvedAt ?? null,
    p_payout_note: sale.payoutNote ?? null
  });
  if (error) { console.warn("Supabase record_sale RPC failed", error); return false; }
  return true;
}

// Faz 2: satış oluşturulduktan sonra alıcı-onay token'ını yaz (satıcı komisyonu RLS ile yönetir).
export async function setBuyerConfirmToken(commissionId: string, token: string): Promise<boolean> {
  if (!supabase) return true;
  const { error } = await supabase.from("commissions").update({ buyer_confirm_token: token, buyer_confirm_status: "awaiting" }).eq("id", commissionId);
  if (error) { console.warn("Supabase buyer token set failed", error); return false; }
  return true;
}

export async function updateSaleStatusLive(sale: Sale): Promise<boolean> {
  if (!supabase) return true;
  const { data, error } = await supabase
    .from("commissions")
    .update({
      status: sale.status,
      approved_at: sale.approvedAt ?? null,
      paid_at: sale.paidAt ?? null,
      seller_marked_paid_at: sale.sellerMarkedPaidAt ?? null,
      partner_confirmed_paid_at: sale.partnerConfirmedPaidAt ?? null,
      payout_note: sale.payoutNote ?? null
    })
    .eq("id", sale.id)
    .select("id");
  if (error) { console.warn("Supabase commission update failed", error); return false; }
  // 0 satır = RLS süzdü ya da kayıt yok → "başarılı" sayma (taraflar ve personel satırı geri okuyabilir).
  return (data?.length ?? 0) > 0;
}

export async function updateListingStatusLive(listing: Listing): Promise<boolean> {
  if (!supabase) return true;
  const {data,error} = await supabase.from("listings").update({ status: listing.status }).eq("id", listing.id).select("id").maybeSingle();
  if (error) { console.warn("Supabase listing status update failed", error); return false; }
  return !!data;
}

/** Satır-içi hızlı düzenleme: yalnız stok ve/veya fiyat günceller (RLS: sahip). */
export async function updateListingStockPriceLive(id: string, patch: { stockCount?: number; price?: number }): Promise<boolean> {
  if (!supabase) return true;
  const payload: Record<string, number> = {};
  if (typeof patch.stockCount === "number") payload.stock_count = patch.stockCount;
  if (typeof patch.price === "number") payload.price = patch.price;
  if (Object.keys(payload).length === 0) return true;
  const { error } = await supabase.from("listings").update(payload).eq("id", id);
  if (error) console.warn("Supabase listing stock/price update failed", error);
  return !error;
}

/** Toplu yükleme SKU eşleştirmesi — satıcının external_id'li ilanları (RLS: sahip kendi satırlarını okur). */
export async function fetchMyListingSkus(ownerId: string): Promise<Array<{ id: string; externalId: string; title: string; status: string; category: string | null; attributes: Record<string, unknown> | null }>> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("listings")
    .select("id, external_id, title, status, category, attributes")
    .eq("owner_id", ownerId)
    .not("external_id", "is", null)
    .limit(5000);
  if (error) { console.warn("fetchMyListingSkus failed", error); return []; }
  return ((data ?? []) as Array<{ id: string; external_id: string | null; title: string; status: string; category: string | null; attributes: unknown }>)
    .filter((r) => r.external_id)
    .map((r) => ({
      id: r.id, externalId: r.external_id as string, title: r.title, status: r.status, category: r.category ?? null,
      attributes: r.attributes && typeof r.attributes === "object" && !Array.isArray(r.attributes) ? (r.attributes as Record<string, unknown>) : null
    }));
}

export type ExportListingRow = {
  externalId: string | null;
  title: string;
  description: string | null;
  price: number;
  category: string | null;
  provinceId: number | null;
  districtId: number | null;
  commissionValue: number;
  stockCount: number;
  status: string;
  /** Kategori yolunu çözmek için (_root/_leaf/_formKey/_path); dışa aktarımda tam yol yazılır. */
  attributes: Record<string, unknown> | null;
};

/** Toplu yükleme DIŞA-AKTARIM — satıcının ilanlarını şablon sütunlarında CSV'ye dökmek için.
 * "Excel'de düzenle → tekrar yükle" (SKU upsert) döngüsünü kapatır. Arşiv/satılmış hariç. */
export async function fetchMyListingsForExport(ownerId: string): Promise<ExportListingRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("listings")
    .select("external_id, title, description, price, category, province_id, district_id, commission_value, stock_count, status, attributes")
    .eq("owner_id", ownerId)
    .not("status", "in", "(archived,sold,rejected)")
    .order("created_at", { ascending: false })
    .limit(5000);
  if (error) { console.warn("fetchMyListingsForExport failed", error); return []; }
  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    externalId: (r.external_id as string) ?? null,
    title: (r.title as string) ?? "",
    description: (r.description as string) ?? null,
    price: Number(r.price) || 0,
    category: (r.category as string) ?? null,
    provinceId: (r.province_id as number) ?? null,
    districtId: (r.district_id as number) ?? null,
    commissionValue: Number(r.commission_value) || 0,
    stockCount: Number(r.stock_count) || 0,
    status: (r.status as string) ?? "",
    attributes: r.attributes && typeof r.attributes === "object" && !Array.isArray(r.attributes) ? (r.attributes as Record<string, unknown>) : null
  }));
}

/**
 * Toplu yükleme upsert güncelleme — SKU eşleşen mevcut ilanın alanlarını günceller (RLS: sahip).
 * `attributesPatch`: mevcut attributes OKUNUR, üstüne sığ birleştirilir, sonra TEK update ile
 * (diğer alanlarla birlikte) yazılır; diğer anahtarlar korunur. Okuma başarısızsa / satır yoksa /
 * değer nesne değilse HİÇBİR ŞEY yazılmaz ve false döner — okunamayan attributes'ın üstüne yalnız
 * yamayı yazıp geri kalanını silmemek için.
 */
export async function updateListingFieldsLive(id: string, patch: { title?: string; description?: string; price?: number; commissionValue?: number; stockCount?: number; category?: string; location?: string; provinceId?: number | null; districtId?: number | null; status?: ListingStatus; attributesPatch?: Record<string, unknown> }): Promise<boolean> {
  if (!supabase) return true;
  const payload: Record<string, unknown> = {};
  if (patch.attributesPatch && Object.keys(patch.attributesPatch).length > 0) {
    const { data: cur, error: readError } = await supabase.from("listings").select("attributes").eq("id", id).maybeSingle();
    if (readError || !cur) { console.warn("updateListingFieldsLive: attributes read failed; nothing written", readError); return false; }
    const current = (cur as { attributes: unknown }).attributes;
    if (current != null && (typeof current !== "object" || Array.isArray(current))) { console.warn("updateListingFieldsLive: unexpected attributes shape; nothing written"); return false; }
    payload.attributes = { ...((current as Record<string, unknown> | null) ?? {}), ...patch.attributesPatch };
  }
  if (patch.title !== undefined) payload.title = patch.title;
  if (patch.description !== undefined) payload.description = patch.description;
  if (patch.price !== undefined) payload.price = patch.price;
  if (patch.commissionValue !== undefined) payload.commission_value = patch.commissionValue;
  if (patch.stockCount !== undefined) payload.stock_count = patch.stockCount;
  if (patch.category !== undefined) payload.category = patch.category;
  if (patch.location !== undefined) payload.location = patch.location;
  if (patch.provinceId !== undefined) payload.province_id = patch.provinceId;
  if (patch.districtId !== undefined) payload.district_id = patch.districtId;
  if (patch.status !== undefined) payload.status = patch.status;
  if (Object.keys(payload).length === 0) return true;
  const { error } = await supabase.from("listings").update(payload).eq("id", id);
  if (error) { console.warn("updateListingFieldsLive failed", error); return false; }
  return true;
}

export async function updateListingInventoryLive(listing: Pick<Listing, "id" | "status" | "stockCount">) {
  if (!supabase) return;
  const { error } = await supabase
    .from("listings")
    .update({
      status: listing.status,
      stock_count: listing.stockCount
    })
    .eq("id", listing.id);
  if (error) console.warn("Supabase listing inventory update failed", error);
}

export async function updateListingLive(listing: Listing) {
  const titleCheck = validateListingTitle(listing.title);
  if (!titleCheck.ok) return false;
  if (!supabase) return false;

  const { error } = await supabase
    .from("listings")
    .update({
      title: titleCheck.title,
      slug: listing.slug,
      description: listing.description,
      price: listing.price,
    currency: listing.currency || "TRY",
      commission_type: listing.commissionType,
      commission_value: listing.commissionValue,
      commission_tiers: listing.commissionTiers && listing.commissionTiers.length ? listing.commissionTiers : null,
      bonus_amount: listing.bonusAmount ?? null,
      bonus_quota: listing.bonusQuota ?? null,
      category: listing.category,
      location: listing.location,
      province_id: listing.provinceId ?? null,
      district_id: listing.districtId ?? null,
      neighborhood_id: listing.neighborhoodId ?? null,
      address_visibility: listing.addressVisibility ?? "neighborhood",
      location_note: listing.locationNote ?? null,
      status: listing.status,
      partnership_mode: listing.partnershipMode,
      stock_count: listing.stockCount,
      min_partner_rating: listing.minPartnerRating,
      commission_due_days: listing.commissionDueDays,
      return_window_days: listing.returnWindowDays,
      attribution_window_days: listing.attributionWindowDays ?? 30,
      partner_rules: listing.partnerRules,
      delivery_note: listing.deliveryNote,
      contact_method: listing.contactMethod,
      sales_pitch: listing.salesPitch,
      share_templates: listing.shareTemplates ?? null,
      ad_assets: listing.adAssets ?? [],
    cover_image_url: listing.image || listing.imageUrl || null,
      tags: listing.tags,
      attributes: listing.attributes ?? {},
      rejection_reason: listing.rejectionReason ?? null
    })
    .eq("id", listing.id);

  if (error) {
    console.warn("Supabase listing update failed", error);
    return false;
  }

  return true;
}

export async function insertFavorite(listingId: string, userId: string, id: string, savedPrice?: number) {
  if (!supabase) return true;
  const { error } = await supabase.from("favorites").insert({ id, listing_id: listingId, user_id: userId, saved_price: savedPrice ?? null });
  if (error) console.warn("Supabase favorite insert failed", error);
  return !error;
}

export async function deleteFavorite(listingId: string, userId: string) {
  if (!supabase) return true;
  const { error } = await supabase.from("favorites").delete().eq("listing_id", listingId).eq("user_id", userId);
  if (error) console.warn("Supabase favorite delete failed", error);
  return !error;
}

/** Birden çok favoriyi tek istekte kaldır (yayından kalkmış ilanları temizle). */
export async function deleteFavorites(listingIds: string[], userId: string) {
  if (!supabase || !listingIds.length) return true;
  const { error } = await supabase.from("favorites").delete().eq("user_id", userId).in("listing_id", listingIds);
  if (error) console.warn("Supabase favorites bulk delete failed", error);
  return !error;
}

/** Kendi bildirimlerini sil (RLS: yalnız user_id = auth.uid()). */
export async function deleteNotificationsLive(ids: string[], userId: string) {
  if (!supabase || !ids.length) return true;
  const { error } = await supabase.from("notifications").delete().eq("user_id", userId).in("id", ids);
  if (error) console.warn("Supabase notifications delete failed", error);
  return !error;
}

// Koleksiyon (favori-klasör) ata/kaldır. null → koleksiyondan çıkar ("Tümü"ne düşer).
export async function updateFavoriteCollection(listingId: string, userId: string, collection: string | null) {
  if (!supabase) return true;
  const { error } = await supabase.from("favorites").update({ collection: collection && collection.trim() ? collection.trim() : null }).eq("listing_id", listingId).eq("user_id", userId);
  if (error) console.warn("Supabase favorite collection update failed", error);
  return !error;
}

export async function insertReview(review: Review): Promise<boolean> {
  if (!supabase) return true;
  const { error } = await supabase.from("reviews").insert({
    id: review.id,
    listing_id: review.listingId,
    reviewer_id: review.reviewerId,
    rating: review.rating,
    comment: review.comment,
    type: review.type ?? "product",
    // Karşılıklı satış puanlaması: hangi satış + kim puanlandı — çift-yorum
    // engeli ve alınan-puan/güven hesabı yeniden yüklemeden sonra da çalışsın.
    sale_id: review.saleId ?? null,
    reviewed_user_id: review.reviewedUserId ?? null
    ,experience_tags:review.experienceTags||[],media_paths:review.mediaPaths||[]
  });
  if(error?.code==="23505"){const existing=await supabase.from("reviews").select("*").eq("id",review.id).eq("reviewer_id",review.reviewerId).is("deleted_at",null).maybeSingle();if(!existing.error&&existing.data){Object.assign(review,mapReviewRow(existing.data));return true;}
    // Aynı satış için bu kullanıcının yorumu ZATEN var (başka sekme/cihaz, bayat istemci durumu): tekil indeks
    // (sale_id, reviewer_id) reddetti. Mevcut yorumu döndür → form "kaydedilemedi" döngüsünde kalmasın.
    if(review.saleId){const same=await supabase.from("reviews").select("*").eq("sale_id",review.saleId).eq("reviewer_id",review.reviewerId).is("deleted_at",null).maybeSingle();if(!same.error&&same.data){Object.assign(review,mapReviewRow(same.data));return true;}}}
  if (error) { console.warn("Supabase review insert failed", error); return false; }
  return true;
}

// Bir kullanıcı HAKKINDA yazılmış (aldığı) yorumları getir — mağaza/profil
// sayfasında ziyaretçilere gösterilir. reviews SELECT politikası herkese açık.
export async function fetchReviewsForUser(userId: string, options: ReviewPageOptions = {}): Promise<Review[]> {
  return (await fetchReviewPage({ userId }, options))?.rows ?? [];
}

export type ReviewPageOptions = {
  /** Atlanacak satır sayısı (sayfalama). */
  offset?: number;
  /** Sayfa boyu (1–100; varsayılan 100 = eski davranış). */
  limit?: number;
  sort?: "recent" | "helpful" | "high" | "low";
  /** Yalnız bu puandaki (1–5) yorumlar; 0/boş = hepsi. */
  star?: number;
  type?: "seller" | "partner" | "product";
};
export type ReviewPage = { rows: Review[]; total: number };

/**
 * Sayfalı yorum sorgusu (ilan ya da kullanıcı hakkında; silinmemişler). Sıralama ve süzgeç SUNUCUDA
 * uygulanır ve sıra `id` ile sabitlenir → art arda sayfalar aynı satırı iki kez getirmez / atlamaz.
 * `total` = süzgece uyan TÜM satırların sayısı. Hata → null (çağıran "tekrar dene" gösterebilsin;
 * boş sayfayla karıştırılmasın). Canlı bağlantı yoksa boş sayfa döner.
 */
export async function fetchReviewPage(target: { listingId?: string; userId?: string }, options: ReviewPageOptions = {}): Promise<ReviewPage | null> {
  if (!supabase || (!target.listingId && !target.userId)) return { rows: [], total: 0 };
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 100)));
  const offset = Math.max(0, Math.floor(options.offset ?? 0));
  let request = supabase
    .from("reviews")
    .select("*, reviewer:profiles!reviews_reviewer_id_fkey(full_name, avatar_url)", { count: "exact" })
    .is("deleted_at", null);
  if (target.listingId) request = request.eq("listing_id", target.listingId);
  if (target.userId) request = request.eq("reviewed_user_id", target.userId);
  if (options.type) request = request.eq("type", options.type);
  if (options.star) request = request.eq("rating", options.star);
  if (options.sort === "helpful") request = request.order("helpful_count", { ascending: false });
  if (options.sort === "high" || options.sort === "low") request = request.order("rating", { ascending: options.sort === "low" });
  const { data, error, count } = await request.order("created_at", { ascending: false }).order("id", { ascending: true }).range(offset, offset + limit - 1);
  if (error) {
    // PGRST103: istenen aralık toplamın ötesinde (arada yorum silinmiş) → hata değil, liste bitti.
    if (error.code === "PGRST103") return { rows: [], total: offset };
    console.warn("Supabase fetch reviews failed", error);
    return null;
  }
  const rows = (data ?? []).map(mapReviewRow);
  return { rows, total: typeof count === "number" ? count : offset + rows.length };
}

// Yorum satırı → Review; yazar profilini FK-embed'den çözer (anon'da bile gerçek ad/avatar).
export function mapReviewRow(row: Record<string, any>): Review {
  const reviewer = row.reviewer ?? null;
  return {
    id: row.id,
    listingId: row.listing_id,
    saleId: row.sale_id ?? undefined,
    reviewerId: row.reviewer_id,
    reviewedUserId: row.reviewed_user_id ?? undefined,
    rating: row.rating,
    comment: row.comment,
    type: row.type ?? "product",
    createdAt: (row.created_at ?? "").slice(0, 10),
    sellerReply: row.seller_reply ?? undefined,
    sellerReplyAt: row.seller_reply_at ?? undefined,
    helpfulCount: Number(row.helpful_count ?? 0),
    reviewerName: (reviewer?.full_name as string) || undefined,
    reviewerAvatar: (reviewer?.avatar_url as string) || undefined
    ,experienceTags:row.experience_tags||[],mediaPaths:row.media_paths||[]
  };
}

// Bir İLANIN yorumları (herkese açık — ilan detay sayfası). Eskiden yoktu → ilan sayfası
// yalnız giriş yapanın KENDİ yorumunu gösteriyordu (başkalarınınki hiç çekilmiyordu, sosyal
// kanıt çalışmıyordu + crawler'ın bastığı yıldızlar sayfada görünmüyordu). middleware SEO ile
// AYNI kapsam (listing_id + silinmemiş) → görünür içerik ile işaretleme eşleşir.
export async function fetchReviewsForListing(listingId: string, options: ReviewPageOptions = {}): Promise<Review[]> {
  return (await fetchReviewPage({ listingId }, options))?.rows ?? [];
}

// Satıcı yorumuna yanıt yazar/günceller (RPC: yalnız yorumun hakkında olduğu kişi).
export async function replyToReviewLive(reviewId: string, reply: string): Promise<boolean> {
  if (!supabase) return true;
  const { error } = await supabase.rpc("reply_to_review", { p_review_id: reviewId, p_reply: reply });
  if (error) { console.warn("reply_to_review failed", error); return false; }
  return true;
}

// "Faydalı" oyunu aç/kapat (RPC toggle); güncel sayacı döndürür (null=hata).
export async function toggleReviewHelpfulLive(reviewId: string): Promise<number | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("toggle_review_helpful", { p_review_id: reviewId });
  if (error) { console.warn("toggle_review_helpful failed", error); return null; }
  return Number(data ?? 0);
}

// Kendi yorumunu düzenle (RPC: yalnız reviewer_id=auth.uid()).
export async function editReviewLive(reviewId: string, rating: number, comment: string): Promise<boolean> {
  if (!supabase) return true;
  const { data, error } = await supabase.rpc("edit_own_review", { p_review_id: reviewId, p_rating: rating, p_comment: comment });
  if (error) { console.warn("edit_own_review failed", error); return false; }
  return data === true;
}

// Kendi yorumunu sil (soft delete; RPC yalnız sahibini etkiler).
export async function deleteReviewLive(reviewId: string): Promise<boolean> {
  if (!supabase) return true;
  const { data, error } = await supabase.rpc("delete_own_review", { p_review_id: reviewId });
  if (error) { console.warn("delete_own_review failed", error); return false; }
  return data === true;
}

// Kullanıcıyı engelle / engeli kaldır / engellenenleri getir.
export async function blockUserLive(blockedId: string, reason?: string): Promise<boolean> {
  if (!supabase) return true;
  const { data: auth } = await supabase.auth.getUser();
  const me = auth.user?.id;
  if (!me) return false;
  const { error } = await supabase.from("blocked_users").insert({ blocker_id: me, blocked_id: blockedId,reason:reason?.trim()||null });
  if(error?.code==="23505"){const existing=await supabase.from("blocked_users").select("blocked_id").eq("blocker_id",me).eq("blocked_id",blockedId).maybeSingle();return !existing.error&&!!existing.data;}
  if (error) { console.warn("block user failed", error); return false; }
  return true;
}
export async function unblockUserLive(blockedId: string): Promise<boolean> {
  if (!supabase) return true;
  const { data: auth } = await supabase.auth.getUser();
  const me = auth.user?.id;
  if (!me) return false;
  const { error } = await supabase.from("blocked_users").delete().eq("blocker_id", me).eq("blocked_id", blockedId);
  if (error) { console.warn("unblock user failed", error); return false; }
  return true;
}
export async function fetchBlockedUsers(userId: string): Promise<string[]> {
  if (!supabase || !userId) return [];
  const { data, error } = await supabase.from("blocked_users").select("blocked_id").eq("blocker_id", userId);
  if (error) { console.warn("fetch blocked failed", error); return []; }
  return (data ?? []).map((r) => r.blocked_id as string);
}

// Engellenen kullanıcıları görünen profil bilgisiyle getir (yönetim ekranı için).
// SECURITY DEFINER `my_blocked_profiles` yalnız çağıranın engellediklerini döndürür.
export type BlockedProfile = { id: string; name: string; avatarUrl?: string; role?: string; blockedAt?: string };
export async function fetchBlockedProfiles(strict=false): Promise<BlockedProfile[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("my_blocked_profiles");
  if (error) { if(strict)throw error; console.warn("fetch blocked profiles failed", error); return []; }
  return ((data ?? []) as Array<{ id: string; full_name: string | null; avatar_url: string | null; role: string | null; blocked_at: string | null }>).map((r) => ({
    id: r.id,
    name: r.full_name?.trim() || "Kullanıcı",
    avatarUrl: r.avatar_url ?? undefined,
    role: r.role ?? undefined,
    blockedAt: r.blocked_at ?? undefined
  }));
}

// Native push token'ını kaydet (upsert). Web'de çağrılmaz.
export async function savePushTokenLive(token: string, platform: string): Promise<void> {
  if (!supabase || !token) return;
  const { data: auth } = await supabase.auth.getUser();
  const me = auth.user?.id;
  if (!me) return;
  const { error } = await supabase.from("push_tokens").upsert({ user_id: me, token, platform, updated_at: new Date().toISOString() });
  if (error) console.warn("push token save failed", error);
}

/**
 * Konuşmayı oluşturur. Dönüş: sunucudaki GEÇERLİ konuşma id'si (çoğunlukla kendi id'si) ya da
 * başarısızsa null.
 *
 * Aynı ilan + aynı iki kişi için sunucuda ZATEN bir konuşma varsa (başka cihazda açılmış, çift
 * dokunuş yarışı, ya da tekil indeks 23505 ile reddetti) yenisini açmak yerine mevcut olanın
 * id'si döner; çağıran yerel konuşmayı ona eşler. Böylece aynı kişiyle aynı ilan için iki ayrı
 * thread oluşmaz.
 */
export async function insertConversation(conversation: Conversation): Promise<string | null> {
  if (!supabase) return conversation.id;
  const findExisting = async (): Promise<string | null> => {
    if (!supabase) return null;
    const { data } = await supabase.from("conversations").select("id")
      .eq("listing_id", conversation.listingId).contains("participant_ids", conversation.participantIds)
      .order("created_at", { ascending: true }).limit(1);
    return (data?.[0]?.id as string | undefined) ?? null;
  };
  try {
    const existing = await findExisting();
    if (existing) return existing;
  } catch { /* okuma hatası → insert'i yine dene */ }
  const { error } = await supabase.from("conversations").insert({
    id: conversation.id,
    listing_id: conversation.listingId,
    seller_id: conversation.sellerId,
    buyer_id: conversation.buyerId ?? null,
    partner_id: conversation.partnerId ?? null,
    participant_ids: conversation.participantIds,
    status: conversation.status
    // last_message_at GÖNDERİLMEZ: istemci damgası saat dilimsiz YEREL metindi → sunucu UTC sayıp
    // TR'de 3 saat İLERİ yazıyordu (mesajsız konuşma listenin tepesine yapışıyordu). DB default now().
  });
  if (!error) return conversation.id;
  if (error.code === "23505") {
    try { return await findExisting(); } catch { return null; }
  }
  console.warn("Supabase conversation insert failed", error);
  noteSendBlock(conversation.id, error);
  return null;
}

export async function insertMessage(message: Message): Promise<boolean> {
  return (await insertMessageResult(message)).ok;
}
// insertMessage + Postgres hata kodu. P0001 = sunucu hız-limiti (trg_throttle_messages):
// "bağlantı" sorunu DEĞİL → çağıran kullanıcıya doğru sebebi söyleyebilsin.
// Sunucunun mesajlaşmayı AÇIK bir Türkçe iletiyle reddettiği son durum, sohbet bazında (askıdaki hesap,
// saatlik yeni sohbet sınırı, geçersiz ek…). Arayüz bunu "Gönderilemedi" yerine aynen gösterir; böylece
// kullanıcı neden gönderemediğini görür ve aynı duvara tekrar tekrar çarpmaz. Başarılı gönderimde silinir.
const serverSendBlocks = new Map<string, string>();
function noteSendBlock(conversationId: string, error: { code?: string; message?: string } | null) {
  const text = (error?.message ?? "").trim();
  if ((error?.code === "42501" || error?.code === "P0001") && /[çğıöşüÇĞİÖŞÜ]/.test(text)) serverSendBlocks.set(conversationId, text);
}
export function serverSendBlockReason(conversationId: string | undefined): string | null {
  return conversationId ? serverSendBlocks.get(conversationId) ?? null : null;
}

export async function insertMessageResult(message: Message): Promise<{ ok: boolean; code?: string }> {
  if (!supabase) return { ok: true };
  const payload: Record<string, unknown> = {
    id: message.id,
    conversation_id: message.conversationId,
    listing_id: message.listingId,
    sender_id: message.senderId,
    receiver_id: message.receiverId,
    body: message.body,
    read: message.read
  };
  // Ek alanlarini yalnizca ek varsa gonder (migration uygulanmamis ortamlarda
  // metin mesajlari etkilenmesin).
  if (message.attachmentUrl) {
    payload.attachment_url = message.attachmentUrl;
    payload.attachment_type = message.attachmentType ?? "image";
    if (message.attachmentName) payload.attachment_name = message.attachmentName;
  }
  if (message.replyToId) payload.reply_to_id = message.replyToId;
  const { error } = await supabase.from("messages").insert(payload);
  // 23505 = bu id ZATEN yazılmış: önceki deneme sunucuda tamamlandı ama yanıtı kayboldu (zaman aşımı).
  // Kimlik istemcide üretilen UUID olduğundan başka bir satırla çakışamaz → başarı say; yoksa
  // ulaşmış mesaj "Gönderilemedi"de takılır ve her "tekrar dene" yine 23505 alır.
  if (error?.code === "23505") return { ok: true };
  if (error) { console.warn("Supabase message insert failed", error); noteSendBlock(message.conversationId, error); return { ok: false, code: error.code }; }
  serverSendBlocks.delete(message.conversationId);
  return { ok: true };
}

/**
 * Mesaj gönderimi KALICI olarak imkânsız mı (yeniden denemek anlamsız mı)?
 *
 * Örnek: ilan silinince `conversations`/`messages` CASCADE ile SİLİNİR, ama istemcinin
 * belleğindeki konuşma durur → kullanıcı hâlâ o sohbete yazabiliyor, her denemede
 * insert FK/RLS'e takılıyor ve "bağlantını kontrol et" gibi YANILTICI bir hata alıyor
 * (bağlantı gayet iyi; konuşma yok). Bunları ayırt edip kullanıcıya doğru şeyi söyleriz.
 *
 * 23503 = foreign_key_violation (konuşma/ilan artık yok)
 * 42501 = insufficient_privilege / RLS reddi (artık katılımcı değil)
 */
export async function messageSendBlockedReason(message: Message): Promise<"gone" | "denied" | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("conversations")
    .select("id, status")
    .eq("id", message.conversationId)
    .maybeSingle();
  if (error) return null;              // ağ/geçici → normal "tekrar dene" akışı
  if (!data) return "gone";            // konuşma sunucuda YOK (ilan silinmiş → cascade)
  if (data.status !== "open") return "denied"; // kapalı
  // ENGELLEME: blockUser yalnız blocked_users'a yazar; conversations.status hiç 'blocked'
  // yapılmıyor → engellenen tarafın insert'i RESTRICTIVE policy ile 42501 reddedilir ama status
  // "open" kalır → eskiden null (geçici) dönüp sonsuz "tekrar dene" oluyordu. is_blocked ile ayırt et.
  try {
    const { data: blk } = await supabase.rpc("is_blocked", { a: message.senderId, b: message.receiverId });
    if (blk === true) return "denied";
  } catch { /* RPC yok/hata → geçici say */ }
  return null;
}

/**
 * Mesaj eki yukler (gorsel/video). Mevcut listing-images bucket'ini kullanir;
 * sikistirma + boyut siniri uploadListingImage ile ayni. Canli olmayan modda
 * (uuid olmayan userId) yerel uri'yi aynen dondurur, boylece onizleme calisir.
 */
export async function uploadMessageAttachment(uri: string, userId: string): Promise<string | null> {
  const result = await uploadListingImage(uri, userId);
  // uploadListingImage başarısızlıkta ORİJİNAL yerel uri'yi döndürür (ilan akışında optimistik
  // fallback kabul). Mesaj ekinde yerel file://‌/blob: alıcıya ULAŞMAZ + yenilemede kaybolur →
  // uzak http(s) değilse BAŞARISIZ say. Çağıran null görünce hata gösterip göndermeyi iptal eder
  // (eskiden kırık-URL'li "görsel" mesajı sessizce DB'ye yazılıyordu; alıcı hiç göremiyordu).
  if (!result || !/^https?:\/\//i.test(result)) return null;
  return result;
}


/** Sohbete belge (PDF) yükle → "message-files" deposu (<kullanıcı>/<uuid>.pdf). Başarısızsa null. */
export const MESSAGE_FILE_MAX_BYTES = 10 * 1024 * 1024;
export async function uploadMessageFile(uri: string, userId: string, mime: string): Promise<string | null> {
  if (!supabase || !uuidPattern.test(userId) || !uri) return null;
  if (mime !== "application/pdf") return null;
  try {
    const response = await fetch(uri);
    const blob = await response.blob();
    if (!blob.size || blob.size > MESSAGE_FILE_MAX_BYTES) return null;
    const path = `${userId}/${makeUuid()}.pdf`;
    const { error } = await supabase.storage.from("message-files").upload(path, await storageBody(blob), { contentType: mime, upsert: false });
    if (error) { console.warn("message file upload failed", error); return null; }
    return supabase.storage.from("message-files").getPublicUrl(path).data.publicUrl;
  } catch (e) {
    console.warn("message file read failed", (e as Error)?.message);
    return null;
  }
}

/** Karşı tarafın son görülme zamanı (profiles.last_seen_at; giriş yapmış kullanıcıya açık). */
export async function fetchLastSeen(userId: string): Promise<string | null> {
  if (!supabase || !uuidPattern.test(userId)) return null;
  const { data, error } = await supabase.from("profiles").select("last_seen_at").eq("id", userId).maybeSingle();
  if (error || !data) return null;
  return (data as { last_seen_at: string | null }).last_seen_at ?? null;
}

export async function markMessageReadLive(message: Message) {
  if (!supabase) return;
  const { error } = await supabase.from("messages").update({ read: true }).eq("id", message.id);
  if (error) console.warn("Supabase message read update failed", error);
}
// Bir konuşmanın TÜM okunmamış mesajlarını TEK istekle okundu yap (eskiden mesaj başına
// ayrı UPDATE atılıyordu → 50 okunmamışta 50 istek). RLS "alıcı okundu-update" izin verir.
export async function markConversationReadLive(conversationId: string, userId: string) {
  if (!supabase) return;
  const { error } = await supabase.from("messages").update({ read: true })
    .eq("conversation_id", conversationId).eq("receiver_id", userId).eq("read", false);
  if (error) console.warn("Supabase mark conversation read failed", error);
}
/** Gönderilen mesajı geri al (yalnız gönderen, 15 dk içinde). Sunucu yanıtı: ok | expired | forbidden | not_found | auth. */
export type UnsendResult = "ok" | "expired" | "forbidden" | "not_found" | "auth" | "error";
export async function unsendMessageLive(messageId: string): Promise<UnsendResult> {
  if (!supabase) return "ok";
  const { data, error } = await supabase.rpc("unsend_message", { p_message_id: messageId });
  if (error) { console.warn("unsend_message failed", error); return "error"; }
  return (typeof data === "string" ? data : "error") as UnsendResult;
}

/** Mesajı düzenle (yalnız gönderen, 15 dk). Yanıt: ok | expired | forbidden | deleted | empty | objectionable | not_found | auth. */
export async function editMessageLive(messageId: string, body: string): Promise<string> {
  if (!supabase) return "ok";
  const { data, error } = await supabase.rpc("edit_message", { p_message_id: messageId, p_body: body });
  if (error) { console.warn("edit_message failed", error); return "error"; }
  return typeof data === "string" ? data : "error";
}

/** Sohbet tercihleri (sabitle / arşiv / sessiz) — kullanıcıya özel, cihazlar arası. */
export type ConversationPrefRow = { conversationId: string; pinned: boolean; archived: boolean; muted: boolean };
export async function fetchConversationPrefs(): Promise<ConversationPrefRow[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from("conversation_prefs").select("conversation_id,pinned,archived,muted");
  if (error) { console.warn("conversation_prefs fetch failed", error); return null; }
  return (data ?? []).map((r: { conversation_id: string; pinned: boolean; archived: boolean; muted: boolean }) => ({ conversationId: r.conversation_id, pinned: r.pinned, archived: r.archived, muted: r.muted }));
}
export async function saveConversationPref(userId: string, pref: ConversationPrefRow): Promise<boolean> {
  if (!supabase) return true;
  const { error } = await supabase.from("conversation_prefs").upsert({
    user_id: userId, conversation_id: pref.conversationId, pinned: pref.pinned, archived: pref.archived, muted: pref.muted, updated_at: new Date().toISOString()
  }, { onConflict: "user_id,conversation_id" });
  if (error) { console.warn("conversation_prefs save failed", error); return false; }
  return true;
}

export async function insertNotification(notification: Notification): Promise<boolean> {
  if (!supabase) return true;
  const { error } = await supabase.from("notifications").insert({
    id: notification.id,
    user_id: notification.userId,
    type: notification.type,
    title: notification.title,
    body: notification.body,
    read: notification.read,
    // Client kaynaklı bildirimlerde metadata varsa koru; yoksa DB default '{}' uygular.
    ...(notification.metadata ? { metadata: notification.metadata } : {})
  });
  if (error) console.warn("Supabase notification insert failed", error);
  // true = sunucu HATA vermedi. Alıcı bu türü sessize aldıysa tetikleyici satırı sessizce düşürür (0 satır,
  // hata yok) ve bu başarıdan AYIRT EDİLEMEZ: gönderen başkasının bildirimini geri okuyamaz (RLS: user_id = auth.uid()).
  return !error;
}

export async function markNotificationReadLive(notification: Notification): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { data, error } = await supabase.from("notifications").update({ read: true }).eq("id", notification.id).eq("user_id", notification.userId).select("id").maybeSingle();
    return !error && data?.id === notification.id;
  } catch { return false; }
}

// Kullanıcının TÜM okunmamış bildirimlerini TEK istekle okundu yapar (eskiden bildirim başına ayrı
// UPDATE atılıyordu → 80 okunmamışta 80 istek). RLS kullanıcıya yalnız kendi satırlarını güncelletir.
// true = sunucu hata vermedi (okunmamış satır kalmamış olması da başarıdır).
export async function markAllNotificationsReadLive(userId: string): Promise<boolean> {
  if (!supabase || !uuidPattern.test(userId)) return false;
  try {
    const { error } = await supabase.from("notifications").update({ read: true }).eq("user_id", userId).eq("read", false);
    if (error) console.warn("Supabase mark all notifications read failed", error);
    return !error;
  } catch { return false; }
}

export async function insertReport(input: {
  id?: string;
  attachments?: string[];
  reporterId: string;
  listingId?: string;
  reportedUserId?: string;
  reason: string;
  details?: string;
}) {
  if (!supabase || !uuidPattern.test(input.reporterId)) return null;
  const id = input.id || makeUuid();

  const { error } = await supabase.from("reports").insert({
    id,
    reporter_id: input.reporterId,
    listing_id: input.listingId ?? null,
    reported_user_id: input.reportedUserId ?? null,
    reason: input.reason,
    details: input.details ?? "",
    ...(input.attachments ? {attachments:input.attachments} : {})
  });

  if (error) {
    if(error.code==="23505"&&input.id){const prior=await supabase.from("reports").select("id").eq("id",id).eq("reporter_id",input.reporterId).maybeSingle();if(!prior.error&&prior.data)return id;}
    console.warn("Supabase report insert failed", error);
    return null;
  }

  return id;
}

// ---------------------------------------------------------------------------
// ADMIN — SUNUCU GERÇEĞİ. Admin paneli eskiden TÜM verisini istemci bellek
// penceresinden okuyordu (≤1000 ilan/kullanıcı, ≤500 komisyon…) → sayılar ölçekte
// YANLIŞ, kayıtlar EKSİKti ve ilanlar herkese-açık view'den geldiği için pasif/
// arşiv ilanlar hiç görünmüyordu. Bu RPC'ler gerçek tablolardan, sunucuda
// sayar/arar/sayfalar (is_admin() korumalı).
// ---------------------------------------------------------------------------
export type AdminOverview = {
  listings: Record<string, number> | null;
  listings_total: number;
  users_total: number;
  /** Duyuru alıcıları: yalnız aktif (askıda/silinmiş hariç) hesaplar. */
  users_active?: number;
  users_by_role: Record<string, number> | null;
  users_suspended: number;
  partnerships: Record<string, number> | null;
  commissions: Record<string, number> | null;
  gmv: number;
  orders_total: number;
  commission_volume: number;
  reports_open: number;
  reports_total: number;
  leads_total: number;
  cat_suggestions_pending: number;
  loc_suggestions_pending: number;
};

export async function fetchAdminOverview(): Promise<AdminOverview | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("admin_overview");
  if (error) { console.warn("admin_overview failed", error); return null; }
  return (data ?? null) as AdminOverview | null;
}

// "Site Kayıtları" — sitede olup admin bölümü olmayan varlıklar (teklif/yorum/soru-cevap/
// talep/ortak-talep) tek admin-gated RPC ile. Operatör görsün + kontrol etsin.
export type AdminSiteRecords = {
  offers_count: number;
  offers: Array<{ id: string; listingId: string; amount: number; counterAmount: number | null; status: string; note: string | null; createdAt: string }> | null;
  reviews_count: number;
  reviews: Array<{ id: string; listingId: string; rating: number; comment: string | null; type: string | null; deleted: boolean; createdAt: string }> | null;
  questions_count: number;
  questions: Array<{ id: string; listingId: string; askerName: string | null; question: string; answer: string | null; createdAt: string }> | null;
  leads_count: number;
  leads: Array<{ id: string; listingId: string; buyerName: string | null; note: string | null; source: string | null; intent: string | null; status: string; createdAt: string }> | null;
  partner_requests_count: number;
  partner_requests: Array<{ id: string; title: string; category: string | null; commissionHint: string | null; location: string | null; status: string; createdAt: string }> | null;
};
export async function fetchAdminSiteRecords(): Promise<AdminSiteRecords | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("admin_site_records");
  if (error) { console.warn("admin_site_records failed", error); return null; }
  return (data ?? null) as AdminSiteRecords | null;
}

// "Ortak Satış Talepleri" — PLATFORM GENELİ ortaklıklar (admin-gated RPC). Eskiden bölüm
// yalnız admin'in KENDİ ortaklıklarını (client, RLS-scoped) gösteriyordu → başlık "N toplam"
// derken liste BOŞ kalıyordu. Bu RPC hepsini ilan/sahip/ortak birleşimiyle döndürür.
export type AdminPartnershipRow = {
  id: string;
  listingId: string;
  listingTitle: string | null;
  ownerId: string | null;
  ownerName: string | null;
  partnerId: string | null;
  partnerName: string | null;
  status: string;
  commissionType: string | null;
  commissionValue: number | null;
  currency: string | null;
  createdAt: string;
  endsAt?: string | null;
};
export async function fetchAdminPartnerships(): Promise<AdminPartnershipRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("admin_list_partnerships");
  if (error) { console.warn("admin_list_partnerships failed", error); return []; }
  return (Array.isArray(data) ? data : []) as AdminPartnershipRow[];
}
// Admin herhangi bir ortaklığın durumunu değiştirir (onayla=active, reddet=rejected,
// sonlandır=cancelled, engelle=blocked). RLS "yalnız ilan-sahibi" olduğundan client
// updatePartnershipStatus admin için çalışmaz → bu SD RPC (app.trusted_join bypass'lı).
export async function adminSetPartnershipStatus(id: string, status: "active" | "rejected" | "cancelled" | "blocked", reason?: string): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.rpc("admin_set_partnership_status", { p_id: id, p_status: status, p_reason: reason ?? null });
  if (error) { console.warn("admin_set_partnership_status failed", error); return false; }
  return true;
}

// "Site Kayıtları" MODERASYON aksiyonları (admin-gated RPC) — izleme → gerçek kontrol.
export async function adminModerateReview(id: string, deleted: boolean): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.rpc("admin_moderate_review", { p_id: id, p_deleted: deleted });
  if (error) { console.warn("admin_moderate_review failed", error); return false; }
  return true;
}
export async function adminDeleteQuestion(id: string): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.rpc("admin_delete_question", { p_id: id });
  if (error) { console.warn("admin_delete_question failed", error); return false; }
  return true;
}
export async function adminClosePartnerRequest(id: string): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.rpc("admin_close_partner_request", { p_id: id });
  if (error) { console.warn("admin_close_partner_request failed", error); return false; }
  return true;
}

export type AdminListingRow = {
  id: string; title: string; status: string; price: number; category: string; location: string;
  owner_id: string; owner_name: string | null; created_at: string; featured: boolean;
  lead_count: number; partner_count: number; total_count: number;
};

export async function fetchAdminListings(opts: { q?: string; status?: string; limit?: number; offset?: number }): Promise<AdminListingRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("admin_search_listings", {
    p_q: opts.q ?? null, p_status: opts.status ?? null, p_limit: opts.limit ?? 50, p_offset: opts.offset ?? 0
  });
  if (error) { console.warn("admin_search_listings failed", error); return []; }
  return (data ?? []) as AdminListingRow[];
}

export type AdminUserRow = {
  id: string; name: string | null; email: string | null; role: string; status: string; rating: number;
  verified_phone: boolean; verified_identity: boolean; created_at: string;
  listing_count: number; total_count: number;
};

export async function fetchAdminUsers(opts: { q?: string; role?: string; limit?: number; offset?: number }): Promise<AdminUserRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("admin_search_users", {
    p_q: opts.q ?? null, p_role: opts.role ?? null, p_limit: opts.limit ?? 50, p_offset: opts.offset ?? 0
  });
  if (error) { console.warn("admin_search_users failed", error); return []; }
  return (data ?? []) as AdminUserRow[];
}

/** Sunucu-taraflı duyuru: TÜM kullanıcılara ulaşır (eskiden ≤1000 ile sınırlıydı). Ulaşan sayıyı döndürür. */
export async function adminBroadcastLive(title: string, body: string, role?: string): Promise<number | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("admin_broadcast", { p_title: title, p_body: body, p_role: role ?? null });
  if (error) { console.warn("admin_broadcast failed", error); return null; }
  return Number(data ?? 0);
}

export type AdminMessageRow = {
  id: string; conversation_id: string; body: string; created_at: string;
  sender_id: string; sender_name: string | null; receiver_id: string; receiver_name: string | null;
  listing_id: string | null; listing_title: string | null; total_count: number;
};

/** PLATFORM GENELİ mesajlar (adminin kendi kutusu DEĞİL — eski bölüm bunu gösteriyordu). */
export async function fetchAdminMessages(opts: { q?: string; limit?: number; offset?: number }): Promise<AdminMessageRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("admin_recent_messages", {
    p_q: opts.q ?? null, p_limit: opts.limit ?? 100, p_offset: opts.offset ?? 0
  });
  if (error) { console.warn("admin_recent_messages failed", error); return []; }
  return (data ?? []) as AdminMessageRow[];
}

export async function fetchAdminMessageStats(): Promise<{ conversations: number; messages: number; messages_24h: number; blocked_pairs: number } | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("admin_message_stats");
  if (error) { console.warn("admin_message_stats failed", error); return null; }
  return (data ?? null) as { conversations: number; messages: number; messages_24h: number; blocked_pairs: number } | null;
}

// Sunucu günlük serisi (admin_timeseries RPC; yalnız yetkili — değilse 'not authorized' hatası).
// Günler Europe/Istanbul takvimine göre, eskiden yeniye; SON gün (bugün) henüz TAMAMLANMAMIŞTIR.
export type AdminTimeseriesDay = { day: string; active: number; signups: number; listings: number; messages: number; leads: number; orders: number; gmv: number; commission: number };
export type AdminTimeseries = {
  range: number; // sunucunun uyguladığı gün sayısı (7..365'e sıkıştırılır)
  days: AdminTimeseriesDay[];
  messages_24h: number;
  messages_prev_24h: number;
  leads_7d: number;
  leads_prev_7d: number;
  orders_7d: number;
  orders_prev_7d: number;
  reports_7d: number;
  reports_prev_7d: number;
  views_total: number;
  leads_total: number;
  root_categories: Array<{ root: string; n: number }>; // aktif ilanlar, kök kategoriye göre
  top_sellers: Array<{ name: string; n: number }>; // aktif ilan sayısına göre ilk 8
};

/** Hata / yetkisiz / bozuk yanıt → null (çağıran hata durumunu gösterir; sayı UYDURULMAZ). */
export async function fetchAdminTimeseries(days: number): Promise<AdminTimeseries | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("admin_timeseries", { p_days: days });
  if (error) { console.warn("admin_timeseries failed", error); return null; }
  const raw = data as (Record<string, unknown> & { days?: unknown }) | null;
  if (!raw || !Array.isArray(raw.days)) { console.warn("admin_timeseries returned an unexpected shape"); return null; }
  const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  return {
    range: num(raw.range) || raw.days.length,
    days: (raw.days as Array<Record<string, unknown>>).map((d) => ({
      day: String(d.day ?? ""), active: num(d.active), signups: num(d.signups), listings: num(d.listings), messages: num(d.messages),
      leads: num(d.leads), orders: num(d.orders), gmv: num(d.gmv), commission: num(d.commission)
    })),
    messages_24h: num(raw.messages_24h), messages_prev_24h: num(raw.messages_prev_24h),
    leads_7d: num(raw.leads_7d), leads_prev_7d: num(raw.leads_prev_7d),
    orders_7d: num(raw.orders_7d), orders_prev_7d: num(raw.orders_prev_7d),
    reports_7d: num(raw.reports_7d), reports_prev_7d: num(raw.reports_prev_7d),
    views_total: num(raw.views_total), leads_total: num(raw.leads_total),
    // json_agg satır yokken NULL döner → boş dizi (uydurma değil: gerçekten kayıt yok).
    root_categories: Array.isArray(raw.root_categories) ? (raw.root_categories as Array<Record<string, unknown>>).map((r) => ({ root: String(r.root ?? ""), n: num(r.n) })) : [],
    top_sellers: Array.isArray(raw.top_sellers) ? (raw.top_sellers as Array<Record<string, unknown>>).map((r) => ({ name: String(r.name ?? ""), n: num(r.n) })) : []
  };
}


// ---------------------------------------------------------------------------
// TEKLİFLER — alıcının ilana verdiği yapılandırılmış, tutarlı öneri.
// Eskiden teklif yalnız sohbette serbest metindi: satıcı takip edemiyor,
// kabul/ret edemiyordu, mesaj geçmişinde kayboluyordu.
// ---------------------------------------------------------------------------
export function mapOffer(r: Record<string, unknown>): Offer {
  return {
    id: String(r.id),
    listingId: String(r.listing_id),
    buyerId: String(r.buyer_id),
    sellerId: String(r.seller_id),
    amount: Number(r.amount ?? 0),
    note: (r.note as string) ?? undefined,
    status: (r.status as Offer["status"]) ?? "pending",
    counterAmount: r.counter_amount != null ? Number(r.counter_amount) : undefined,
    respondedAt: (r.responded_at as string) ?? undefined,
    createdAt: String(r.created_at ?? "")
  };
}

/** Teklif ver. Aynı ilana ikinci BEKLEYEN teklif DB'de engellidir (spam). */
export async function createOfferLive(input: { listingId: string; sellerId: string; amount: number; note?: string }): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: true };
  const { data: auth } = await supabase.auth.getUser();
  const me = auth.user?.id;
  if (!me) return { ok: false, error: "Teklif vermek için giriş yapmalısın." };
  const { error } = await supabase.from("offers").insert({
    listing_id: input.listingId,
    buyer_id: me,
    seller_id: input.sellerId,
    amount: input.amount,
    note: input.note?.trim() || null
  });
  if (error) {
    // 23505 = benzersizlik → zaten bekleyen teklifi var.
    if (error.code === "23505") return { ok: false, error: "Bu ilana zaten bekleyen bir teklifin var." };
    // 22023 = sunucu kuralı (ör. "Teklif ilan fiyatını aşamaz.") → metni aynen göster.
    if (error.code === "22023" && error.message) return { ok: false, error: error.message };
    console.warn("offer insert failed", error);
    return { ok: false, error: "Teklif gönderilemedi. Tekrar dene." };
  }
  return { ok: true };
}

/** Kullanıcının TARAF olduğu tüm teklifler (alıcı veya satıcı) — RLS zaten süzer. */
export async function fetchOffersLive(): Promise<Offer[]> {
  return (await fetchOffersResultLive()) ?? [];
}
/** fetchOffersLive ile aynı; sorgu BAŞARISIZSA null döner (çağıran eldeki teklifleri boş listeyle ezmesin). */
export async function fetchOffersResultLive(): Promise<Offer[] | null> {
  if (!supabase) return [];
  try {
    const { data, error } = await supabase.from("offers").select("*").order("created_at", { ascending: false }).limit(300);
    if (error) { console.warn("offers fetch failed", error); return null; }
    return (data ?? []).map((r) => mapOffer(r as Record<string, unknown>));
  } catch {
    return null;
  }
}

/**
 * SATICI yanıtı — kabul / ret / karşı teklif.
 *
 * GÜVENLİK: Eskiden istemci `offers` satırını DOĞRUDAN update ediyordu ve RLS
 * yalnız "taraflardan biri" kontrolü yapıyordu → ALICI kendi teklifini
 * status='accepted' yapıp amount'u 1 TL'ye çekebiliyordu. Artık tüm durum
 * geçişleri SECURITY DEFINER RPC'den geçer; kimin neyi yapabileceğini ve
 * anlaşma tutarını SUNUCU belirler (istemci tutar gönderemez).
 */
export async function offerSellerRespondLive(offerId: string, action: "accepted" | "rejected" | "countered", counterAmount?: number): Promise<boolean> {
  if (!supabase) return true;
  const { data, error } = await supabase.rpc("offer_seller_respond", {
    p_offer_id: offerId, p_action: action, p_counter_amount: counterAmount ?? null
  });
  if (error) { console.warn("offer_seller_respond failed", error); return false; }
  return data === true;
}

/** ALICI eylemi — geri çek, ya da satıcının karşı teklifini kabul/ret. */
export async function offerBuyerActionLive(offerId: string, action: "withdrawn" | "accept_counter" | "reject_counter"): Promise<boolean> {
  if (!supabase) return true;
  const { data, error } = await supabase.rpc("offer_buyer_action", { p_offer_id: offerId, p_action: action });
  if (error) { console.warn("offer_buyer_action failed", error); return false; }
  return data === true;
}

export async function updateReportStatusLive(report: Pick<Report, "id">, status: ModerationStatus, resolverId: string, resolutionNote?: string) {
  if (!supabase || !uuidPattern.test(resolverId)) return false;

  const { error } = await supabase
    .from("reports")
    .update({
      status,
      resolved_by: status === "resolved" || status === "rejected" ? resolverId : null,
      resolved_at: status === "resolved" || status === "rejected" ? new Date().toISOString() : null,
      // Sonuç notu AYNI güncellemede yazılır: bildirim tetikleyicisi (notify_report_outcome) notu bu satırdan okur.
      ...(resolutionNote !== undefined ? { resolution_note: resolutionNote.trim().slice(0, 1000) || null } : {})
    })
    .eq("id", report.id);

  if (error) {
    console.warn("Supabase report update failed", error);
    return false;
  }

  return true;
}

export async function recordLegalConsentLive(userId: string, documentType: "privacy" | "terms" | "kvkk" | "seller_rules", acceptedAt = new Date().toISOString()) {
  if (!supabase || !uuidPattern.test(userId)) return false;

  // onConflict ŞART: unique constraint (user_id+document_type+version) PK değil; belirtilmezse
  // upsert varsayılan PK'ye bakar → aynı onay 2. kez gelince INSERT edip 23505 (duplicate key) atardı.
  // Çakışma hedefini vererek yeniden-onay accepted_at'i günceller (hata değil).
  const { error } = await supabase.from("legal_consents").upsert({
    user_id: userId,
    document_type: documentType,
    version: "2026-06-11",
    accepted: true,
    accepted_at: acceptedAt
  }, { onConflict: "user_id,document_type,version" });

  if (error) {
    console.warn("Supabase legal consent upsert failed", error);
    return false;
  }

  return true;
}

export async function createSupportTicketLive(input: { userId: string; subject: string; message: string; id?: string; category?: string; attachments?: string[] }) {
  if (!supabase || !uuidPattern.test(input.userId)) return false;

  const { error } = await supabase.from("support_tickets").insert({
    id: input.id || makeUuid(),
    user_id: input.userId,
    subject: input.subject,
    message: input.message,
    ...(input.category ? { category: input.category } : {}),
    ...(input.attachments ? { attachments: input.attachments } : {})
  });

  if (error) {
    if (error.code === "23505" && input.id) {
      const prior=await supabase.from("support_tickets").select("id").eq("id",input.id).eq("user_id",input.userId).maybeSingle();
      return !prior.error && !!prior.data;
    }
    console.warn("Supabase support ticket insert failed", error);
    return false;
  }

  return true;
}

/**
 * Hassas işlem öncesi yeniden kimlik doğrulama: mevcut oturumun e-postası ile
 * girilen şifreyi doğrular. Hesap silme gibi geri alınması zor işlemlerde kullanılır.
 */
export async function reauthenticateLive(password: string): Promise<boolean> {
  if (!supabase || !password) return false;
  try {
    const { data } = await supabase.auth.getUser();
    const email = data?.user?.email;
    if (!email) return false;
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return !error;
  } catch {
    return false;
  }
}

// ---- Hesap silme (sunucu-otoriteli) ---------------------------------------
// Talep `request_account_deletion` RPC'siyle açılır (idempotent): sunucu profili askıya alır,
// kullanıcının aktif ilanlarını duraklatır ve push token'larını siler. 30 gün içinde
// `cancel_account_deletion` ile geri alınabilir; süre sonunda hesap kalıcı olarak anonimleştirilir.

/** Kullanıcının bekleyen silme talebi (yoksa `pending: false`). */
export type AccountDeletionState = { pending: boolean; requestedAt?: string; scheduledFor?: string };

function mapAccountDeletionState(raw: unknown): AccountDeletionState {
  const row = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    pending: row.pending === true,
    requestedAt: typeof row.requested_at === "string" ? row.requested_at : undefined,
    scheduledFor: typeof row.scheduled_for === "string" ? row.scheduled_for : undefined
  };
}

/** Silme talebini açar. Başarısızsa null; başarılıysa planlanan kalıcı silme tarihiyle durum döner. */
export async function requestAccountDeletionDetailedLive(input: { userId: string; reason: string }): Promise<AccountDeletionState | null> {
  if (!supabase || !uuidPattern.test(input.userId)) return null;
  try {
    const { data, error } = await supabase.rpc("request_account_deletion", { p_reason: input.reason });
    if (error) { console.warn("Supabase account deletion request failed", error); return null; }
    const row = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    if (row.ok !== true) return null;
    return { ...mapAccountDeletionState(row), pending: true };
  } catch {
    return null;
  }
}

export async function requestAccountDeletionLive(input: { userId: string; reason: string }) {
  return (await requestAccountDeletionDetailedLive(input)) !== null;
}

/** Oturumdaki kullanıcının silme talebi durumu. Okunamazsa null (çağıran "bilinmiyor" sayar). */
export async function fetchMyAccountDeletionLive(): Promise<AccountDeletionState | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc("my_account_deletion");
    if (error) return null;
    return mapAccountDeletionState(data);
  } catch {
    return null;
  }
}

/** Bekleyen silme talebini iptal eder: profil yeniden aktif olur, talebin duraklattığı ilanlar geri açılır. */
export async function cancelAccountDeletionLive(): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { data, error } = await supabase.rpc("cancel_account_deletion");
    return !error && data === true;
  } catch {
    return false;
  }
}

export type AdminAccountDeletion = {
  id: string;
  userId: string;
  name: string;
  reason: string;
  status: string;
  requestedAt?: string;
  scheduledFor?: string;
  completedAt?: string;
  note?: string;
  listingCount: number;
};

/** Yönetim: hesap silme talepleri kuyruğu (yalnız staff). Okunamazsa null. */
export async function fetchAdminAccountDeletionsLive(): Promise<AdminAccountDeletion[] | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc("admin_account_deletions");
    if (error || !Array.isArray(data)) return null;
    const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);
    return (data as Array<Record<string, unknown>>).filter((row) => typeof row?.id === "string").map((row) => ({
      id: String(row.id),
      userId: String(row.userId ?? ""),
      name: text(row.name) ?? "",
      reason: text(row.reason) ?? "",
      status: text(row.status) ?? "open",
      requestedAt: text(row.requestedAt),
      scheduledFor: text(row.scheduledFor),
      completedAt: text(row.completedAt),
      note: text(row.note),
      listingCount: Number(row.listingCount ?? 0) || 0
    }));
  } catch {
    return null;
  }
}

/** Yönetim: talebi reddet (hesabı geri açar) ya da hemen kalıcı sil (yalnız admin/super_admin). */
export async function adminResolveAccountDeletionLive(id: string, action: "reject" | "delete_now"): Promise<boolean> {
  if (!supabase || !uuidPattern.test(id)) return false;
  try {
    const { data, error } = await supabase.rpc("admin_resolve_account_deletion", { p_id: id, p_action: action });
    return !error && data === true;
  } catch {
    return false;
  }
}


// ---- Kategori / konum önerileri (kalıcı) ---------------------------------
// RLS: kullanıcı kendi önerisini insert eder (user_id = auth.uid()); durum
// güncellemesini yalnız admin yapabilir (is_admin). Tablolar 20260630120000
// migration'ında tanımlı (category_suggestions / location_suggestions).

export async function insertCategorySuggestion(s: CategorySuggestion): Promise<boolean> {
  if (!supabase) return true;
  const { error } = await supabase.from("category_suggestions").insert({
    id: s.id,
    user_id: s.userId,
    listing_id: s.listingId ?? null,
    suggested_path: s.suggestedPath,
    note: s.note ?? null,
    status: s.status
  });
  if (error) { console.warn("Supabase category suggestion insert failed", error); return false; }
  return true;
}

export async function insertLocationSuggestion(s: LocationSuggestion): Promise<boolean> {
  if (!supabase) return true;
  const { error } = await supabase.from("location_suggestions").insert({
    id: s.id,
    user_id: s.userId,
    province_id: s.provinceId ?? null,
    district_id: s.districtId ?? null,
    suggested_name: s.suggestedName,
    type: s.type,
    note: s.note ?? null,
    status: s.status
  });
  if (error) { console.warn("Supabase location suggestion insert failed", error); return false; }
  return true;
}

export async function updateCategorySuggestionStatusLive(id: string, status: SuggestionStatus, reviewerId?: string): Promise<boolean> {
  if (!supabase) return true;
  const now = new Date().toISOString();
  const { error } = await supabase.from("category_suggestions").update({ status, reviewed_by: reviewerId ?? null, reviewed_at: now, updated_at: now }).eq("id", id);
  if (error) { console.warn("Supabase category suggestion update failed", error); return false; }
  return true;
}

export async function updateLocationSuggestionStatusLive(id: string, status: SuggestionStatus, reviewerId?: string): Promise<boolean> {
  if (!supabase) return true;
  const now = new Date().toISOString();
  const { error } = await supabase.from("location_suggestions").update({ status, reviewed_by: reviewerId ?? null, reviewed_at: now, updated_at: now }).eq("id", id);
  if (error) { console.warn("Supabase location suggestion update failed", error); return false; }
  return true;
}
