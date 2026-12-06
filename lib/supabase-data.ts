import { supabase } from "@/lib/supabase";
import { getDemoProductImageMeta } from "@/lib/demo-product-images";
import { msgStamp } from "@/lib/format";
import { nameInitial } from "@/lib/name-initial";
import { noteThreadActivity } from "@/lib/inbox-model";
import { displayText, repairTurkishText } from "@/lib/text";
import type { CategorySuggestion, Conversation, Favorite, Lead, Listing, LocationSuggestion, Message, Notification, NotificationMeta, Order, Partnership, Report, Review, Sale, SuggestionStatus, User } from "@/lib/types";

export type PublicListingCardRow = {
  id: string;
  owner_id: string;
  title: string;
  slug: string;
  description: string;
  sales_pitch: string[] | null;
  share_templates?: Listing["shareTemplates"] | null;
  ad_assets?: string[] | null;
  tags: string[] | null;
  attributes?: Record<string, string | number | boolean | string[]> | null;
  price: number | string;
  currency?: string | null;
  demo?: boolean | null;
  commission_type: Listing["commissionType"];
  commission_value: number | string;
  commission_tiers?: Array<{ min?: number | string; minSales?: number | string; rate?: number | string }> | null;
  bonus_amount?: number | string | null;
  bonus_quota?: number | string | null;
  category: string;
  location: string;
  province_id?: number | null;
  district_id?: number | null;
  neighborhood_id?: number | null;
  status: Listing["status"];
  partnership_mode: Listing["partnershipMode"];
  stock_count: number | null;
  min_partner_rating: number | string | null;
  commission_due_days: number | null;
  return_window_days: number | null;
  attribution_window_days: number | null;
  partner_rules: string[] | null;
  delivery_note: string | null;
  contact_method: Listing["contactMethod"];
  created_at: string;
  image_url: string | null;
  partner_count: number | string | null;
  lead_count: number | string | null;
  favorite_count: number | string | null;
  review_count: number | string | null;
  view_count: number | string | null;
  featured?: boolean | null;
};

type ProfileRow = {
  username?:string|null;district_id?:number|null;website_url?:string|null;instagram_handle?:string|null;
  id: string;
  full_name: string;
  phone: string | null;
  avatar_url: string | null;
  bio: string | null;
  verified_phone: boolean;
  verified_identity: boolean;
  verified_instagram?: boolean | null;
  created_at?: string | null;
  rating: number | string | null;
  response_rate: number | null;
  role?: User["role"] | null;
  status?: string | null;
  successful_sales?: number | null;
  follower_count?: number | null;
  invite_code?: string | null;
  expertise_categories?: string[] | null;
  city?: string | null;
  cover_url?: string | null;
};

// Herkese açık (anon dahil) profil okumalarında yalnızca gösterime uygun kolonlar
// çekilir. `phone` ve `preferences` KASITEN dışarıda: anon role'de bu kolonlar
// DB'de geri alınmıştır (bkz. migration 20260704120000_profiles_phone_privacy),
// telefon yalnızca iletişim anında girişli kullanıcıya `fetchSellerPhone` ile verilir.
// created_at → herkese-açık profilde "üye olma tarihi" (X yıldır üye) güven sinyali.
// anon'a kolon-bazlı SELECT grant'ı ZATEN var (doğrulandı) → 401 riski yok; mapProfile
// zaten row.created_at'i okur (bkz [[anon-column-grant-gotcha]]).
const PUBLIC_PROFILE_COLUMNS =
  "id, full_name, avatar_url, bio, verified_phone, verified_identity, verified_instagram, rating, response_rate, role, status, successful_sales, follower_count, invite_code, expertise_categories, city, created_at, username, district_id, website_url, instagram_handle, cover_url" as const;

export async function fetchPublicProfiles(ids:string[]):Promise<User[]>{
 if(!supabase)throw Error("Service unavailable");const keys=[...new Set(ids.filter(Boolean))].slice(0,300);if(!keys.length)return [];
 const{data,error}=await supabase.from("profiles").select(PUBLIC_PROFILE_COLUMNS).in("id",keys);if(error)throw error;return (data||[]).map(row=>mapProfile(row as ProfileRow));
}

export async function fetchPublicSeller(id:string):Promise<User|null>{
  if(!supabase)return null;
  const{data,error}=await supabase.from("profiles").select(PUBLIC_PROFILE_COLUMNS).eq("id",id).maybeSingle();
  if(error)throw error;
  return data?mapProfile(data as ProfileRow):null;
}

export type MarketplaceSnapshot = {
  listings: Listing[];
  users: User[];
};

export type AccountSnapshot = {
  partnerships: Partnership[];
  leads: Lead[];
  sales: Sale[];
  orders: Order[];
  reviews: Review[];
  favorites: Favorite[];
  conversations: Conversation[];
  messages: Message[];
  notifications: Notification[];
  reports: Report[];
  /**
   * Sorgusu BAŞARISIZ olan dilimler (o dilim `[]` döner ama "gerçekten boş" DEĞİLDİR). Tam başarılı
   * yüklemede boş nesnedir. Yenileme yapan çağıran, işaretli dilimi state'e YAZMAMALI — yoksa geçici
   * bir ağ hatası iyi veriyi (konuşmalar, bildirimler…) boş listeyle ezer.
   */
  failed?: Partial<Record<AccountSlice, true>>;
};
export type AccountSlice = "partnerships" | "leads" | "sales" | "orders" | "reviews" | "favorites" | "conversations" | "messages" | "notifications" | "reports";

/** Bildirim metadata'sını (jsonb → nesne) güvenli çözer; boşsa undefined. */
export function parseNotifMeta(raw: unknown): NotificationMeta | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const m = raw as Record<string, unknown>;
  const pick = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  // DB trigger'ları snake_case yazar (ortak-aranıyor: request_id), istemci camelCase → ikisini de oku.
  const meta: NotificationMeta = { listingId: pick(m.listingId), leadId: pick(m.leadId), partnershipId: pick(m.partnershipId), conversationId: pick(m.conversationId), requestId: pick(m.requestId ?? m.request_id), ticketId: pick(m.ticketId), reportId: pick(m.reportId), kind: pick(m.kind) };
  return meta.listingId || meta.leadId || meta.partnershipId || meta.conversationId || meta.requestId || meta.ticketId || meta.reportId ? meta : undefined;
}

function toNumber(value: number | string | null | undefined, fallback = 0) {
  if (value === null || value === undefined) return fallback;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

const optNumber = (value: unknown) => (value === null || value === undefined ? undefined : toNumber(value as number | string));
const day = (value: unknown) => (typeof value === "string" && value ? value.slice(0, 10) : undefined);

/**
 * partnerships satırı → Partnership. TEK eşleyici: hesap özeti ve canlı (realtime) güncelleme aynı
 * işlevi kullanır. Eskiden canlı güncelleme kendi kısa eşlemesini yapıyor, özel komisyonu ve kilitli
 * anlaşma şartlarını DÜŞÜRÜYORDU → satır değişince kart ilanın güncel oranına geri dönüyordu.
 */
export function mapPartnershipRow(row: Record<string, any>): Partnership {
  return {
    id: row.id,
    listingId: row.listing_id,
    partnerId: row.partner_id,
    refCode: row.ref_code,
    status: row.status,
    note: row.note ?? "",
    shareChannel: row.share_channel ?? undefined,
    audience: row.audience ?? undefined,
    platformHandle: row.platform_handle ?? undefined,
    reachEstimate: toNumber(row.reach_estimate),
    rejectionReason: row.rejection_reason ?? undefined,
    approvedAt: day(row.approved_at),
    createdAt: day(row.created_at) ?? "",
    commissionOverrideType: row.commission_override_type ?? undefined,
    commissionOverrideValue: optNumber(row.commission_override_value),
    agreedCommissionType: row.agreed_commission_type ?? undefined,
    agreedCommissionValue: optNumber(row.agreed_commission_value),
    agreedCommissionTiers: row.agreed_commission_tiers ?? undefined,
    agreedAttributionWindowDays: row.agreed_attribution_window_days ?? undefined,
    agreedReturnWindowDays: row.agreed_return_window_days ?? undefined,
    agreedCommissionDueDays: row.agreed_commission_due_days ?? undefined,
    agreedBonusAmount: optNumber(row.agreed_bonus_amount),
    agreedBonusQuota: optNumber(row.agreed_bonus_quota),
    agreedAt: day(row.agreed_at),
    proposedCommissionValue: optNumber(row.proposed_commission_value),
    endedAt: day(row.ended_at),
    // Ortaklık bitişi (tam zaman damgası; yalnız satıcı set_partnership_end ile değiştirir).
    endsAt: row.ends_at ?? undefined
  };
}

/** commissions satırı → Sale. Hesap özeti ve canlı güncelleme için tek eşleyici. */
export function mapSaleRow(row: Record<string, any>): Sale {
  return {
    id: row.id,
    listingId: row.listing_id,
    partnershipId: row.partnership_id,
    leadId: row.lead_id ?? "",
    amount: toNumber(row.sale_amount, toNumber(row.amount)),
    quantity: toNumber(row.quantity, 1),
    commissionAmount: toNumber(row.amount),
    createdAt: day(row.created_at),
    status: row.status,
    buyerName: row.buyer_name ?? undefined,
    deliveryStatus: row.delivery_status ?? undefined,
    returnUntil: day(row.return_until),
    approvedAt: day(row.approved_at),
    paidAt: day(row.paid_at),
    sellerMarkedPaidAt: day(row.seller_marked_paid_at),
    partnerConfirmedPaidAt: day(row.partner_confirmed_paid_at),
    payoutNote: row.payout_note ?? undefined,
    disputeReason: typeof row.dispute_reason === "string" && row.dispute_reason.trim() ? row.dispute_reason : undefined,
    disputeOpenedBy: row.dispute_opened_by ?? undefined,
    disputeOpenedAt: day(row.dispute_opened_at),
    buyerConfirmToken: row.buyer_confirm_token ?? undefined,
    buyerConfirmedAt: day(row.buyer_confirmed_at),
    buyerConfirmStatus: row.buyer_confirm_status ?? undefined,
    buyerId: row.buyer_id ?? undefined
  };
}

const initials = nameInitial;

function mapProfile(row: ProfileRow): User {
  const name = displayText(row.full_name, "OrtakSat kullanıcısı");

  return {
    id: row.id,
    name,
    phone: row.phone ?? "",
    avatar: row.avatar_url || initials(name) || "O",
    bio: repairTurkishText(row.bio ?? ""),
    verifiedPhone: row.verified_phone,
    verifiedIdentity: row.verified_identity,
    createdAt: row.created_at ? String(row.created_at).slice(0, 10) : undefined,
    verifiedInstagram: Boolean(row.verified_instagram),
    rating: toNumber(row.rating),
    listingCount: 0,
    successfulSales: toNumber(row.successful_sales),
    followerCount: toNumber(row.follower_count),
    inviteCode: row.invite_code ?? undefined,
    expertiseCategories: row.expertise_categories ?? [],
    username:row.username||undefined,districtId:row.district_id||undefined,website:row.website_url||undefined,instagram:row.instagram_handle||undefined,
    city: typeof row.city === "string" && row.city.trim() ? row.city : undefined,
    cover: typeof row.cover_url === "string" && row.cover_url.startsWith("https://") ? row.cover_url : undefined,
    responseRate: row.response_rate ?? 0,
    role: row.role ?? "user",
    status: (row.status as User["status"]) ?? "active"
  };
}

export function mapListing(row: PublicListingCardRow): Listing {
  const baseImage = row.image_url?.trim() || (Array.isArray(row.ad_assets) ? row.ad_assets.find(uri => typeof uri === "string" && uri.trim())?.trim() : "") || "";
  const title = displayText(row.title);
  const category = displayText(row.category);
  const demoImage = Boolean(row.demo) ? getDemoProductImageMeta({ title, category, image: baseImage }) : undefined;

  return {
    id: row.id,
    ownerId: row.owner_id,
    title,
    slug: row.slug,
    description: repairTurkishText(row.description),
    salesPitch: (row.sales_pitch ?? []).map(repairTurkishText),
    shareTemplates: row.share_templates ?? undefined,
    adAssets: row.ad_assets ?? [],
    tags: (row.tags ?? []).map(repairTurkishText),
    attributes: row.attributes ?? undefined,
    price: toNumber(row.price),
    currency: (row.currency as Listing["currency"]) ?? "TRY",
    demo: Boolean(row.demo),
    commissionType: row.commission_type,
    commissionValue: toNumber(row.commission_value),
    commissionTiers: Array.isArray(row.commission_tiers)
      ? row.commission_tiers.map((t) => ({ minSales: toNumber(t.minSales ?? t.min ?? 0), rate: toNumber(t.rate ?? 0) })).filter((t) => t.rate > 0).sort((a, b) => a.minSales - b.minSales)
      : undefined,
    bonusAmount: row.bonus_amount != null ? toNumber(row.bonus_amount) : undefined,
    bonusQuota: row.bonus_quota != null ? toNumber(row.bonus_quota) : undefined,
    category,
    location: displayText(row.location),
    provinceId: row.province_id ?? undefined,
    districtId: row.district_id ?? undefined,
    neighborhoodId: row.neighborhood_id ?? undefined,
    image: demoImage?.imageUrl ?? baseImage,
    imageUrl: demoImage?.imageUrl ?? baseImage,
    imageAlt: demoImage?.imageAlt ?? `${title} ilan görseli`,
    fallbackCategoryImage: demoImage?.fallbackCategoryImage,
    status: row.status,
    partnershipMode: row.partnership_mode,
    stockCount: row.stock_count ?? 0,
    minPartnerRating: toNumber(row.min_partner_rating),
    commissionDueDays: row.commission_due_days ?? 0,
    returnWindowDays: row.return_window_days ?? 0,
    attributionWindowDays: row.attribution_window_days ?? 30,
    partnerRules: (row.partner_rules ?? []).map(repairTurkishText),
    partnerCount: toNumber(row.partner_count),
    leadCount: toNumber(row.lead_count),
    favoriteCount: toNumber(row.favorite_count),
    reviewCount: toNumber(row.review_count),
    viewCount: toNumber(row.view_count),
    deliveryNote: repairTurkishText(row.delivery_note ?? ""),
    contactMethod: row.contact_method,
    createdAt: row.created_at.slice(0, 10),
    featured: Boolean(row.featured)
  };
}
// Tek bir ilanı id ile çeker (paylaşılan link herkeste açılsın diye). Aktif ilanlar
// listing_public_cards (RLS-güvenli, public) üzerinden gelir; sahibi de getirilir.
export async function fetchListingById(id: string): Promise<{ listing: Listing; owner?: User } | { error: true } | null> {
  if (!supabase || !id) return null;
  // /ilan/<başlık-slug> biçimli adres (ilanın slug alanı) da açılsın: UUID olmayan değer `id`
  // sütununa giderse Postgres 400 verir → eskiden "ağ hatası" sayılıp ziyaretçi sonsuz
  // "Tekrar dene" ekranında kalıyordu. UUID değilse slug ile ara; yoksa düzgün "bulunamadı".
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  if (!isUuid && !/^[a-z0-9-]{3,200}$/i.test(id)) return null;
  const { data, error } = await supabase.from("listing_public_cards").select("*").eq(isUuid ? "id" : "slug", id).maybeSingle();
  // Ağ/RLS hatası "bulunamadı" DEĞİL → çağıran retry gösterebilsin (paylaşılan linkte geçici
  // ağ hatası ilanı "silinmiş" gibi gösterip affiliate dönüşümünü öldürüyordu).
  if (error) return { error: true };
  if (!data) return null;
  const listing = mapListing(data as PublicListingCardRow);
  let owner: User | undefined;
  const prof = await supabase.from("profiles").select(PUBLIC_PROFILE_COLUMNS).eq("id", listing.ownerId).maybeSingle();
  if (prof.data) owner = mapProfile(prof.data as ProfileRow);
  return { listing, owner };
}

// Satıcı telefonunu YALNIZCA iletişim anında, ayrı ve dar bir sorguyla çeker.
// `phone` kolonu anon role'de DB'de geri alındığı için giriş yapmamış ziyaretçi
// boş ("") alır → uygulama uygulama-içi mesaja/girişe düşer. Girişli kullanıcı
// gerçek numarayı alıp WhatsApp/tel bağlantısını kurar. Telefon hiçbir zaman
// listeleme/feed yanıtında taşınmaz (kazıma yüzeyi kapalı).
export async function fetchSellerPhone(ownerId: string, reportErrors = false): Promise<string> {
  if (!supabase || !ownerId) return "";
  // Telefon artık SECURITY DEFINER RPC ile döner: doğrudan profiles.phone SELECT grant'ı
  // KALDIRILDI (girişli kullanıcı `select phone from profiles` ile TÜM numaraları
  // toplayabiliyordu → PII sızıntısı). RPC tek-satıcı/id başına döner. Bkz migration
  // 20260813130000_phone_reveal_rpc.
  const { data, error } = await supabase.rpc("reveal_seller_phone", { p_seller: ownerId });
  if (error && reportErrors) throw error;
  if (error || !data) return "";
  return typeof data === "string" ? data : "";
}

export type AuditEntry = { id: number; userId: string | null; action: string; entityType: string | null; entityId: string | null; createdAt: string };

// Admin denetim kayıtları (activity_logs). RLS yalnızca admin'e okuma verir;
// admin değilse boş döner. Son 50 kayıt + son 1 saatteki hız-limiti olay sayısı.
export async function fetchAdminAudit(): Promise<{ logs: AuditEntry[]; rateHits: number } | null> {
  if (!supabase) return null;
  const [logsRes, rateRes] = await Promise.all([
    supabase.from("activity_logs").select("id,user_id,action,entity_type,entity_id,created_at").order("created_at", { ascending: false }).limit(50),
    supabase.from("rate_limits").select("id", { count: "exact", head: true }).gte("occurred_at", new Date(Date.now() - 3600_000).toISOString())
  ]);
  if (logsRes.error) return null; // admin değil / erişim yok
  const logs: AuditEntry[] = (logsRes.data ?? []).map((r: { id: number; user_id: string | null; action: string; entity_type: string | null; entity_id: string | null; created_at: string }) => ({
    id: r.id, userId: r.user_id, action: r.action, entityType: r.entity_type, entityId: r.entity_id, createdAt: (r.created_at || "").slice(0, 16).replace("T", " ")
  }));
  return { logs, rateHits: rateRes.count ?? 0 };
}

/**
 * Admin/moderator veri yükü: TUM ilanlar (her statu) + kullanicilar (moderasyon/arama icin).
 * Profiller PUBLIC_PROFILE_COLUMNS ile cekilir — `phone` DAHIL DEGIL (doğrudan phone kolon
 * grant'ı güvenlik için kaldırıldı; toplu telefon kazıma kapalı). Admin bir kullanıcının
 * telefonuna gerekirse `reveal_seller_phone` RPC'siyle tek-tek erişir. Bkz migration
 * 20260813130000. (`select("*")` kullanılmıyor: revoke sonrası "permission denied" verirdi.)
 */
export async function loadAdminSnapshot(limit = 1000): Promise<{ listings: Listing[]; users: User[] } | null> {
  if (!supabase) return null;
  const [listingsResult, profilesResult, phonesResult] = await Promise.all([
    supabase.from("listing_public_cards").select("*").order("created_at", { ascending: false }).limit(limit),
    supabase.from("profiles").select(PUBLIC_PROFILE_COLUMNS).order("updated_at", { ascending: false }).limit(limit),
    // Telefon yalnız is_admin-korumalı RPC ile (toplu phone SELECT grant'ı kaldırıldı) →
    // admin CSV/detay için geri getirilir; normal kullanıcıda boş döner. Bkz 20260813150000.
    supabase.rpc("admin_user_phones")
  ]);
  if (listingsResult.error && profilesResult.error) return null;
  const listings = ((listingsResult.data ?? []) as PublicListingCardRow[]).map(mapListing);
  const phoneMap = new Map(((phonesResult.data ?? []) as Array<{ id: string; phone: string | null }>).map((r) => [r.id, r.phone ?? ""]));
  const users = ((profilesResult.data ?? []) as ProfileRow[]).map(mapProfile).map((u) => ({ ...u, phone: phoneMap.get(u.id) ?? u.phone }));
  const counts = listings.reduce<Record<string, number>>((acc, l) => { acc[l.ownerId] = (acc[l.ownerId] ?? 0) + 1; return acc; }, {});
  return { listings, users: users.map((u) => ({ ...u, listingCount: counts[u.id] ?? u.listingCount })) };
}

/** Kategori + konum önerilerini çeker. RLS: kullanıcı kendi önerilerini, admin
 *  hepsini görür (user_id=auth.uid() OR is_admin()). Giriş yoksa/hata boş döner. */
export async function loadSuggestions(): Promise<{ categorySuggestions: CategorySuggestion[]; locationSuggestions: LocationSuggestion[] }> {
  if (!supabase) return { categorySuggestions: [], locationSuggestions: [] };
  const [catRes, locRes] = await Promise.all([
    supabase.from("category_suggestions").select("*").order("created_at", { ascending: false }).limit(500),
    supabase.from("location_suggestions").select("*").order("created_at", { ascending: false }).limit(500)
  ]);
  const categorySuggestions = ((catRes.data ?? []) as Array<Record<string, any>>).map((r) => ({
    id: String(r.id),
    userId: String(r.user_id ?? ""),
    listingId: r.listing_id ?? undefined,
    suggestedPath: String(r.suggested_path ?? ""),
    note: r.note ?? undefined,
    status: (r.status ?? "pending") as SuggestionStatus,
    createdAt: String(r.created_at ?? "").slice(0, 10)
  }));
  const locationSuggestions = ((locRes.data ?? []) as Array<Record<string, any>>).map((r) => ({
    id: String(r.id),
    userId: String(r.user_id ?? ""),
    provinceId: r.province_id ?? undefined,
    districtId: r.district_id ?? undefined,
    suggestedName: String(r.suggested_name ?? ""),
    type: String(r.type ?? "neighborhood"),
    note: r.note ?? undefined,
    status: (r.status ?? "pending") as SuggestionStatus,
    createdAt: String(r.created_at ?? "").slice(0, 10)
  }));
  return { categorySuggestions, locationSuggestions };
}

export type DbBlogPost = { id: string; slug: string; category: string; title: string; excerpt: string; author: string; authorRole: string; readMin: number; image: string; featured: boolean; body: string[]; status: string; createdAt: string };
export type DbContentPage = { slug: string; title: string; body: string; seoTitle: string; seoDescription: string };
export type DbSeoSetting = { path: string; metaTitle: string; metaDescription: string; ogImage: string; noindex: boolean };

export type ListingQuestion = { id: string; listingId: string; askerId: string | null; askerName: string; question: string; answer: string | null; answeredAt: string | null; createdAt: string };
export async function loadListingQuestions(listingId: string): Promise<ListingQuestion[]> {
  if (!supabase || !listingId) return [];
  const { data, error } = await supabase.from("listing_questions").select("*").eq("listing_id", listingId).order("created_at", { ascending: false }).limit(50);
  if (error || !data) return [];
  return (data as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id), listingId: String(r.listing_id), askerId: (r.asker_id as string) ?? null,
    askerName: displayText((r.asker_name as string) ?? "Kullanıcı"), question: repairTurkishText(String(r.question ?? "")),
    answer: r.answer ? repairTurkishText(String(r.answer)) : null, answeredAt: (r.answered_at as string) ?? null, createdAt: String(r.created_at ?? "")
  }));
}

export type ExtraCategory = { id: string; key: string; label: string; slug: string; image: string; subcategories: Array<{ label: string; slug: string }>; sortOrder: number; isActive: boolean };
export async function loadCategories(): Promise<ExtraCategory[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from("categories").select("*").order("sort_order", { ascending: true }).limit(200);
  if (error || !data) return [];
  return data.map((r) => ({
    id: r.id, key: r.key, label: r.label, slug: r.slug ?? "", image: r.image ?? "",
    subcategories: Array.isArray(r.subcategories) ? r.subcategories : [], sortOrder: r.sort_order ?? 0, isActive: Boolean(r.is_active)
  }));
}

export async function loadBlogPosts(): Promise<DbBlogPost[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from("blog_posts").select("*").order("created_at", { ascending: false }).limit(500);
  if (error || !data) return [];
  return data.map((r) => ({
    id: r.id, slug: r.slug, category: r.category, title: r.title, excerpt: r.excerpt ?? "", author: r.author ?? "OrtakSat",
    authorRole: r.author_role ?? "Editör", readMin: r.read_min ?? 3, image: r.image ?? "", featured: Boolean(r.featured),
    body: Array.isArray(r.body) ? r.body : [], status: r.status ?? "published", createdAt: (r.created_at ?? "").slice(0, 10)
  }));
}

export async function loadContentPages(): Promise<DbContentPage[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from("content_pages").select("*").limit(100);
  if (error || !data) return [];
  return data.map((r) => ({ slug: r.slug, title: r.title ?? "", body: r.body ?? "", seoTitle: r.seo_title ?? "", seoDescription: r.seo_description ?? "" }));
}

export async function loadSeoSettings(): Promise<DbSeoSetting[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from("seo_settings").select("*").limit(200);
  if (error || !data) return [];
  return data.map((r) => ({ path: r.path, metaTitle: r.meta_title ?? "", metaDescription: r.meta_description ?? "", ogImage: r.og_image ?? "", noindex: Boolean(r.noindex) }));
}

export async function loadPlatformSettings(): Promise<import("@/lib/types").PlatformSettings | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from("platform_settings").select("*").eq("id", 1).maybeSingle();
  if (error || !data) return null;
  return {
    allowSignups: data.allow_signups ?? true,
    reviewBeforePublish: data.review_before_publish ?? false,
    requireEmailVerification: data.require_email_verification ?? false,
    maintenanceMode: data.maintenance_mode ?? false,
    announcement: data.announcement ?? "",
    announcementActive: data.announcement_active ?? false,
    appleWebLogin: data.apple_web_login === true,
    iosAppLink: data.ios_app_link === true,
    adsEnabled: data.ads_enabled === true
  };
}

type PrefetchBag = { listings: Promise<unknown>; profiles: Promise<unknown> };

/**
 * İlk açılışta besleme isteği, JS bundle inip çalışana kadar (~1,07sn) HİÇ başlamıyordu.
 * app/+html.tsx belge ayrıştırılırken (~50ms) aynı iki isteği başlatıp promise'leri
 * window.__osPrefetch'e koyar. Burada onları TÜKETİRİZ — böylece istek iki kez gitmez.
 * Ön-çekim yoksa/başarısızsa sessizce normal yola düşülür (yanlış veri riski yok).
 */
async function takePrefetched(): Promise<MarketplaceSnapshot | null> {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { __osPrefetch?: PrefetchBag | null };
  const bag = w.__osPrefetch;
  if (!bag) return null;
  w.__osPrefetch = null; // yalnız ilk açılış; sonraki yenilemeler canlı veri çeker
  try {
    const [rawListings, rawProfiles] = await Promise.all([bag.listings, bag.profiles]);
    if (!Array.isArray(rawListings) || !Array.isArray(rawProfiles)) return null;
    const listings = (rawListings as PublicListingCardRow[]).map(mapListing);
    const users = (rawProfiles as ProfileRow[]).map(mapProfile);
    const counts = listings.reduce<Record<string, number>>((acc, l) => { acc[l.ownerId] = (acc[l.ownerId] ?? 0) + 1; return acc; }, {});
    return { listings, users: users.map((u) => ({ ...u, listingCount: counts[u.id] ?? u.listingCount })) };
  } catch {
    return null;
  }
}

export async function loadMarketplaceSnapshot(): Promise<MarketplaceSnapshot | null> {
  if (!supabase) return null;

  const prefetched = await takePrefetched();
  if (prefetched) return prefetched;

  const [listingsResult, profilesResult] = await Promise.all([
    supabase
      .from("listing_public_cards")
      .select("*")
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(90),
    supabase.from("profiles").select(PUBLIC_PROFILE_COLUMNS).limit(200)
  ]);

  if (listingsResult.error || profilesResult.error) {
    return null;
  }

  const listings = ((listingsResult.data ?? []) as PublicListingCardRow[]).map(mapListing);
  const users = ((profilesResult.data ?? []) as ProfileRow[]).map(mapProfile);

  // NOT: sıfır satır HATA DEĞİLDİR — yeni/boş katalog geçerli bir durumdur. Yalnız gerçek
  // `.error` (yukarıda) null döner → "bağlantı hatası" ekranı yalnız gerçekten kopukken çıkar;
  // boş katalogda gerçek "ilk ilanı sen ver" empty-state'i gösterilir.

  const listingCounts = listings.reduce<Record<string, number>>((acc, listing) => {
    acc[listing.ownerId] = (acc[listing.ownerId] ?? 0) + 1;
    return acc;
  }, {});

  return {
    listings,
    users: users.map((user) => ({ ...user, listingCount: listingCounts[user.id] ?? user.listingCount }))
  };
}

/**
 * Kullanıcının KENDİ ilanlarını (her statü: active/pending_review/paused/sold)
 * getirir. Katalog snapshot'ı yalnız active çektiğinden, satıcı reload'da kendi
 * onay-bekleyen/duraklatılmış ilanlarını göremiyordu (özellikle toplu yükleme
 * sonrası). RLS `owner_id = auth.uid()` sahibin tüm statüleri görmesine izin verir.
 */
export async function loadOwnListings(userId: string): Promise<Listing[]> {
  if (!supabase || !userId) return [];
  const { data, error } = await supabase
    .from("listing_public_cards")
    .select("*")
    .eq("owner_id", userId)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error || !data) return [];
  const listings = (data as PublicListingCardRow[]).map(mapListing);
  // external_id (SKU) + rejection_reason (red sebebi) + address_visibility (gizlilik) + location_note
  // public view'de YOK (satıcıya özel) → sahibinin kendi ilanları için listings tablosundan çek + birleştir
  // (RLS: owner=self). FIX'ler: (a) rejection_reason → satıcı panosunda GERÇEK red sebebini görür (eskiden
  // hep "İncelemede uygun bulunmadı" jenerik); (b) address_visibility → edit'te seçili gizlilik KORUNUR
  // (eskiden undefined → hep 'neighborhood'a düşüp gizlilik SESSİZCE downgrade oluyordu); denetim #7/#8.
  const { data: ownRows } = await supabase
    .from("listings")
    .select("id, external_id, rejection_reason, address_visibility, location_note")
    .eq("owner_id", userId)
    .limit(1000);
  if (ownRows && ownRows.length) {
    const byId = new Map((ownRows as Array<{ id: string; external_id: string | null; rejection_reason: string | null; address_visibility: string | null; location_note: string | null }>).map((r) => [r.id, r]));
    for (const l of listings) {
      const row = byId.get(l.id);
      if (!row) continue;
      if (row.external_id) l.externalId = row.external_id;
      if (row.rejection_reason) l.rejectionReason = row.rejection_reason;
      if (row.address_visibility) l.addressVisibility = row.address_visibility as Listing["addressVisibility"];
      if (row.location_note) l.locationNote = row.location_note;
    }
  }
  return listings;
}

/**
 * Katalog sayfalama: sunucudan sonraki ilan sayfasini ve o ilanlarin sahiplerini
 * getirir. Sonsuz kaydirma icin `offset` kadar atlar, `limit` kadar okur.
 * Donen liste `limit`'ten azsa katalog bitti demektir (hasMore=false).
 */
export async function loadMarketplacePage(offset: number, limit: number): Promise<{ listings: Listing[]; users: User[] } | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("listing_public_cards")
    .select("*")
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) return null;

  const listings = ((data ?? []) as PublicListingCardRow[]).map(mapListing);
  if (listings.length === 0) return { listings: [], users: [] };

  const ownerIds = Array.from(new Set(listings.map((l) => l.ownerId)));
  const { data: profileData } = await supabase.from("profiles").select(PUBLIC_PROFILE_COLUMNS).in("id", ownerIds);
  const users = ((profileData ?? []) as ProfileRow[]).map(mapProfile);
  return { listings, users };
}

/**
 * Sunucu-tarafli arama/filtre. Tum aktif katalogda calisir (yuklu 90 ile sinirli
 * degil). q basligi/aciklama/kategori/konumda arar; fiyat araligi, "aninda ortak"
 * ve siralama sunucuda uygulanir; sayfalama offset/limit ile.
 */
export async function searchListings(params: {
  q?: string;
  minPrice?: number;
  maxPrice?: number;
  openOnly?: boolean;
  sort?: "new" | "priceAsc" | "priceDesc" | "recommended" | "commission";
  offset?: number;
  limit?: number;
}): Promise<{ listings: Listing[]; users: User[] } | null> {
  if (!supabase) return null;
  const q = params.q?.trim();
  const offset = params.offset ?? 0;
  const limit = params.limit ?? 40;
  // Sorguyu temizle (RPC/PostgREST için güvenli).
  const safe = (q ?? "").replace(/[,*%()]/g, " ").replace(/\s+/g, " ").trim();

  // Sunucu-tarafı Türkçe-DUYARSIZ + trigram-sıralı arama RPC'si: lower(unaccent(...)) ile
  // "sarj"→"şarj", "guclu"→"güçlü" eşleşir; ilgi (similarity) sırasına dizilir. Fiyat/açık/
  // sıralama/konum gibi diğer filtreleri istemci (activeListings) serverResults üzerinde
  // zaten yeniden uygular; bu yüzden RPC sade tutulur.
  if (safe) {
    const { data, error } = await supabase.rpc("search_listings", { q: safe, lim: limit, off: offset });
    if (error) return null;
    const listings = ((data ?? []) as PublicListingCardRow[]).map(mapListing);
    if (listings.length === 0) return { listings: [], users: [] };
    const ownerIds = Array.from(new Set(listings.map((l) => l.ownerId)));
    const { data: profileData } = await supabase.from("profiles").select(PUBLIC_PROFILE_COLUMNS).in("id", ownerIds);
    const users = ((profileData ?? []) as ProfileRow[]).map(mapProfile);
    return { listings, users };
  }

  // q yoksa (nadiren çağrılır): en yeni aktif ilanlar.
  const { data, error } = await supabase.from("listing_public_cards").select("*").eq("status", "active").order("created_at", { ascending: false }).range(offset, offset + limit - 1);
  if (error) return null;
  const listings = ((data ?? []) as PublicListingCardRow[]).map(mapListing);
  if (listings.length === 0) return { listings: [], users: [] };
  const ownerIds = Array.from(new Set(listings.map((l) => l.ownerId)));
  const { data: profileData } = await supabase.from("profiles").select(PUBLIC_PROFILE_COLUMNS).in("id", ownerIds);
  const users = ((profileData ?? []) as ProfileRow[]).map(mapProfile);
  return { listings, users };
}

// Belirli ID'lerdeki herkese-açık ilan kartlarını sunucudan getirir (favoriler gibi
// bellek-penceresi [MP_MAX] dışında kalabilecek ilanlar için). listing_public_cards
// yalnız AKTİF ilanları içerir (feed ile parite; satılan/duraklatılan favori görünmez).
export async function fetchListingsByIds(ids: string[]): Promise<{ listings: Listing[]; users: User[] } | null> {
  if (!supabase) return null;
  const uniq = Array.from(new Set(ids.filter(Boolean)));
  if (uniq.length === 0) return { listings: [], users: [] };
  // .in() sorgu-string'i şişmesin: en fazla 300 id (favori penceresi için fazlasıyla yeterli).
  const capped = uniq.slice(0, 300);
  const { data, error } = await supabase.from("listing_public_cards").select("*").in("id", capped);
  if (error) return null;
  const listings = ((data ?? []) as PublicListingCardRow[]).map(mapListing);
  if (listings.length === 0) return { listings: [], users: [] };
  const ownerIds = Array.from(new Set(listings.map((l) => l.ownerId)));
  const { data: profileData } = await supabase.from("profiles").select(PUBLIC_PROFILE_COLUMNS).in("id", ownerIds);
  const users = ((profileData ?? []) as ProfileRow[]).map(mapProfile);
  return { listings, users };
}

// Takip edilen satıcıların aktif ilanları — takip beslemesi (feed) için.
export async function fetchListingsBySellers(sellerIds: string[]): Promise<{ listings: Listing[]; users: User[] } | null> {
  if (!supabase) return null;
  const uniq = Array.from(new Set(sellerIds.filter(Boolean))).slice(0, 100);
  if (uniq.length === 0) return { listings: [], users: [] };
  const { data, error } = await supabase
    .from("listing_public_cards").select("*").in("owner_id", uniq).order("created_at", { ascending: false }).limit(120);
  if (error) return null;
  const feedListings = ((data ?? []) as PublicListingCardRow[]).map(mapListing).filter((l) => l.status === "active");
  // Profiller İSTENEN TÜM satıcılar için: aktif ilanı olmayan takip edilen satıcı da listede
  // (ad/fotoğraf/mağaza bağlantısı/takibi bırak) görünsün; eskiden yalnız ilanı olanlar geliyordu.
  const { data: feedProfiles } = await supabase.from("profiles").select(PUBLIC_PROFILE_COLUMNS).in("id", uniq);
  const feedUsers = ((feedProfiles ?? []) as ProfileRow[]).map(mapProfile);
  return { listings: feedListings, users: feedUsers };
}

// Kategori-bazlı sunucu fetch: bellek penceresi (MP_MAX=600) DIŞINDA kalan kategori ilanlarını
// getirir → 1000+ ilanda kategori sayfası sessizce eksik/boş görünmesin. Yalnız marketplaceHasMore
// iken çağrılır (küçük katalogda gereksiz). category EXACT eşleşme (in-memory fuzzy matchCat'e
// EK; append-only supplement, mevcut davranışı DEĞİŞTİRMEZ).
export async function fetchListingsByCategory(labels: string[]): Promise<{ listings: Listing[]; users: User[] } | null> {
  if (!supabase) return null;
  const uniq = Array.from(new Set(labels.filter(Boolean))).slice(0, 160); // URL uzunluk sınırı için cap
  if (uniq.length === 0) return { listings: [], users: [] };
  const { data, error } = await supabase
    .from("listing_public_cards").select("*").in("category", uniq).order("created_at", { ascending: false }).limit(200);
  if (error) return null;
  const feedListings = ((data ?? []) as PublicListingCardRow[]).map(mapListing).filter((l) => l.status === "active");
  const feedOwnerIds = Array.from(new Set(feedListings.map((l) => l.ownerId)));
  if (feedOwnerIds.length === 0) return { listings: feedListings, users: [] };
  const { data: feedProfiles } = await supabase.from("profiles").select(PUBLIC_PROFILE_COLUMNS).in("id", feedOwnerIds);
  const feedUsers = ((feedProfiles ?? []) as ProfileRow[]).map(mapProfile);
  return { listings: feedListings, users: feedUsers };
}

/** Refresh this inbox independently; a failed query must never replace it with an empty list. */
export async function fetchUserNotifications(userId: string): Promise<Notification[]> {
  if (!supabase) throw new Error("Notifications unavailable");
  const { data, error } = await supabase.from("notifications").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(200);
  if (error) throw error;
  type Row = { id: string; user_id: string; type: Notification["type"]; title: string; body: string; read: boolean; created_at: string; metadata?: unknown };
  return ((data ?? []) as Row[]).map(row => ({ id: row.id, userId: row.user_id, type: row.type, title: row.title, body: row.body, read: row.read, createdAt: row.created_at, metadata: parseNotifMeta(row.metadata) }));
}

export async function loadAccountSnapshot(userId: string): Promise<AccountSnapshot | null> {
  if (!supabase) return null;

  // LİMİT ŞART: aksi halde 100k ilanlı satıcı 100k id'yi `.in(...)` sorgu-string'ine gömer →
  // URL/statement sınırı aşılır, giriş takılır. Hesap-özeti join'leri için en yeni 1000 yeterli.
  const { data: ownedListings, error: ownedListingsError } = await supabase.from("listings").select("id").eq("owner_id", userId).order("created_at", { ascending: false }).limit(1000);
  const ownedListingIds = (ownedListings ?? []).map((item) => item.id as string);

  const [
    partnershipsResult,
    leadsResult,
    commissionsResult,
    ordersResult,
    reviewsResult,
    favoritesResult,
    conversationsResult,
    messagesResult,
    notificationsResult,
    reportsResult
  ] = await Promise.all([
    supabase
      .from("partnerships")
      .select("*")
      .or(`partner_id.eq.${userId}${ownedListingIds.length ? `,listing_id.in.(${ownedListingIds.join(",")})` : ""}`)
      .limit(500),
    // Lead'ler RLS ile scope'lanır ("lead owners and partners read leads"): satıcı
    // kendi ilanlarının, ortak ise getirdiği (partnership_id) lead'lerini görür.
    // Filtresiz select union'ı döndürür — saf ortak da huni/talep geçmişini görür.
    supabase.from("leads").select("*").order("created_at", { ascending: false }).limit(500),
    supabase.from("commissions").select("*").order("created_at", { ascending: false }).limit(500),
    ownedListingIds.length
      ? supabase.from("orders").select("*").in("listing_id", ownedListingIds).order("created_at", { ascending: false }).limit(500)
      : supabase.from("orders").select("*").eq("seller_id", userId).order("created_at", { ascending: false }).limit(500),
    // Yazdığım + HAKKIMDA yazılan yorumlar (eskiden yalnız yazdıklarım → profilde "hakkımda" hep 0, güven puanı alınan yorumu görmüyordu).
    // Tüketiciler "benim yazdığım" için reviewerId === kullanıcı süzgeci kullanır.
    supabase.from("reviews").select("*").or(`reviewer_id.eq.${userId},reviewed_user_id.eq.${userId}`).is("deleted_at", null).order("created_at", { ascending: false }).limit(500),
    supabase.from("favorites").select("*").eq("user_id", userId).limit(500),
    supabase.from("conversations").select("*").contains("participant_ids", [userId]).order("last_message_at", { ascending: false }).limit(200),
    supabase.from("messages").select("*").or(`sender_id.eq.${userId},receiver_id.eq.${userId}`).order("created_at", { ascending: false }).limit(1000),
    supabase.from("notifications").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(200),
    supabase.from("reports").select("*").order("created_at", { ascending: false }).limit(300)
  ]);

  const firstError =
    partnershipsResult.error ??
    leadsResult.error ??
    commissionsResult.error ??
    ordersResult.error ??
    reviewsResult.error ??
    favoritesResult.error ??
    conversationsResult.error ??
    messagesResult.error ??
    notificationsResult.error ??
    reportsResult.error;

  // DİRENÇLİ: tek bir tablo (ör. reports RLS, migration sonrası eksik kolon) hata verse bile
  // DİĞER hesap verisi (mesaj/favori/satış…) yüklensin. Eskiden ilk hata her şeyi null'lıyordu
  // → kullanıcı "her şey boş" görüyordu. Artık her sonuç kendi `.data ?? []` ile map'lenir.
  if (firstError) console.warn("Supabase account load partial failure", firstError);

  // Hangi dilim başarısız? (bkz. AccountSnapshot.failed) Sahip olunan ilan listesi okunamadıysa
  // ortaklık/sipariş sorguları EKSİK süzgeçle çalışmıştır → o iki dilim de güvenilmezdir.
  const failed: Partial<Record<AccountSlice, true>> = {};
  if (partnershipsResult.error || ownedListingsError) failed.partnerships = true;
  if (leadsResult.error) failed.leads = true;
  if (commissionsResult.error) failed.sales = true;
  if (ordersResult.error || ownedListingsError) failed.orders = true;
  if (reviewsResult.error) failed.reviews = true;
  if (favoritesResult.error) failed.favorites = true;
  if (conversationsResult.error) failed.conversations = true;
  if (messagesResult.error) failed.messages = true;
  if (notificationsResult.error) failed.notifications = true;
  if (reportsResult.error) failed.reports = true;

  return {
    failed,
    partnerships: (partnershipsResult.data ?? []).map(mapPartnershipRow),
    leads: (leadsResult.data ?? []).map((row) => ({
      id: row.id,
      listingId: row.listing_id,
      partnershipId: row.partnership_id,
      buyerName: row.buyer_name,
      buyerPhone: row.buyer_phone,
      note: row.note,
      source: row.source,
      intent: row.intent,
      status: row.status,
      createdAt: row.created_at.slice(0, 10)
    })),
    sales: (commissionsResult.data ?? []).map(mapSaleRow),
    orders: (ordersResult.data ?? []).map((row) => ({
      id: row.id,
      listingId: row.listing_id,
      buyerId: row.buyer_id ?? "",
      sellerId: row.seller_id,
      partnershipId: row.partnership_id ?? undefined,
      amount: toNumber(row.amount),
      status: row.status,
      createdAt: row.created_at.slice(0, 10)
    })),
    reviews: (reviewsResult.data ?? []).map((row) => ({
      id: row.id,
      listingId: row.listing_id,
      saleId: row.sale_id ?? undefined,
      reviewerId: row.reviewer_id,
      reviewedUserId: row.reviewed_user_id ?? undefined,
      rating: row.rating,
      comment: row.comment,
      type: row.type ?? "product",
      createdAt: row.created_at.slice(0, 10),
      sellerReply: row.seller_reply ?? undefined,
      sellerReplyAt: row.seller_reply_at ?? undefined,
      helpfulCount: Number(row.helpful_count ?? 0)
    })),
    favorites: (favoritesResult.data ?? []).map((row) => ({
      createdAt: row.created_at ?? undefined,
      id: row.id,
      listingId: row.listing_id,
      userId: row.user_id,
      savedPrice: row.saved_price != null ? toNumber(row.saved_price) : undefined,
      collection: typeof row.collection === "string" && row.collection.trim() ? row.collection : undefined
    })),
    conversations: (conversationsResult.data ?? []).map((row) => {
      // Saniyeye kırpılmadan ÖNCE: mesajı olan konuşma, gelen kutusunda "boş" sayılıp gizlenmesin.
      noteThreadActivity(row.id, row.last_message_at, row.created_at);
      return {
        id: row.id,
        listingId: row.listing_id,
        sellerId: row.seller_id,
        buyerId: row.buyer_id ?? undefined,
        partnerId: row.partner_id ?? undefined,
        participantIds: row.participant_ids ?? [],
        status: row.status,
        lastMessageAt: row.last_message_at ? msgStamp(row.last_message_at) : msgStamp(row.created_at),
        createdAt: msgStamp(row.created_at)
      };
    }),
    messages: (messagesResult.data ?? []).map((row) => ({
      id: row.id,
      conversationId: row.conversation_id ?? `${row.listing_id}-${row.sender_id}-${row.receiver_id}`,
      listingId: row.listing_id,
      senderId: row.sender_id,
      receiverId: row.receiver_id,
      body: row.body,
      createdAt: msgStamp(row.created_at),
      read: row.read,
      attachmentUrl: row.attachment_url ?? undefined,
      attachmentType: row.attachment_type ?? undefined,
      attachmentName: row.attachment_name ?? undefined,
      replyToId: row.reply_to_id ?? undefined,
      deletedAt: row.deleted_at ?? undefined,
      editedAt: row.edited_at ?? undefined
    })),
    notifications: (notificationsResult.data ?? []).map((row) => ({
      id: row.id,
      userId: row.user_id,
      type: row.type,
      title: row.title,
      body: row.body,
      read: row.read,
      // TAM ISO zaman damgası korunur (eskiden .slice(0,10) ile tarihe kırpılıyordu → bugünkü
      // TÜM bildirimler "18 Ağu" görünüp ayırt edilemiyordu; göreli zaman da imkansızdı).
      createdAt: row.created_at,
      metadata: parseNotifMeta(row.metadata)
    })),
    reports: (reportsResult.data ?? []).map((row) => ({
      id: row.id,
      reporterId: row.reporter_id,
      listingId: row.listing_id ?? undefined,
      reportedUserId: row.reported_user_id ?? undefined,
      reason: row.reason,
      details: row.details,
      status: row.status,
      resolvedBy: row.resolved_by ?? undefined,
      resolvedAt: row.resolved_at?.slice(0, 10),
      createdAt: row.created_at.slice(0, 10),
      attachments: Array.isArray(row.attachments) ? (row.attachments as string[]) : undefined,
      resolutionNote: row.resolution_note ?? undefined
    }))
  };
}

// Herkese açık ortak vitrini: bir ortağın aktif promosyon ilanları + her biri için ref_code.
// partner_public_shop/profile SECURITY DEFINER fonksiyonları RLS'i güvenle aşar (yalnız public alan).
export type PartnerShopProfile = { partnerId: string; fullName: string; avatarUrl?: string | null; verifiedIdentity: boolean; verifiedPhone: boolean; rating?: number; confirmedSales: number; activePartnerships: number; completedPartnerships: number; favoriteCount: number; expertiseCategories: string[]; city?: string };
/** Ortak dizini kartı — /ortaklar aranabilir listede. */
export type PartnerDirectoryEntry = { partnerId: string; fullName: string; avatarUrl?: string | null; verifiedIdentity: boolean; verifiedPhone: boolean; rating?: number; confirmedSales: number; paidEarned: number; activePartnerships: number; completedPartnerships: number; favoriteCount: number; expertiseCategories: string[]; city?: string };
export type PartnerShopItem = { listing: Listing; refCode: string; partnershipId: string; attributionWindowDays?: number };
export async function loadPartnerShopLive(partnerId: string): Promise<{ profile: PartnerShopProfile | null; items: PartnerShopItem[] }> {
  if (!supabase || !partnerId) return { profile: null, items: [] };
  const [shopRes, profRes] = await Promise.all([
    supabase.rpc("partner_public_shop", { p_id: partnerId }),
    supabase.rpc("partner_public_profile", { p_id: partnerId })
  ]);
  const rows = (shopRes.data ?? []) as Array<{ listing_id: string; ref_code: string; partnership_id: string; agreed_attribution_window_days?: number }>;
  const ids = rows.map((r) => r.listing_id);
  let cards: Listing[] = [];
  if (ids.length) {
    const { data } = await supabase.from("listing_public_cards").select("*").in("id", ids);
    cards = ((data ?? []) as PublicListingCardRow[]).map(mapListing);
  }
  const byId = new Map(cards.map((c) => [c.id, c]));
  const items: PartnerShopItem[] = rows
    .map((r): PartnerShopItem | null => {
      const listing = byId.get(r.listing_id);
      if (!listing) return null;
      return { listing, refCode: String(r.ref_code ?? ""), partnershipId: String(r.partnership_id ?? ""), attributionWindowDays: r.agreed_attribution_window_days ?? undefined };
    })
    .filter((x): x is PartnerShopItem => x !== null);
  const p = (profRes.data ?? [])[0] as Record<string, unknown> | undefined;
  const profile: PartnerShopProfile | null = p
    ? {
        partnerId: String(p.partner_id),
        fullName: String(p.full_name ?? ""),
        avatarUrl: (p.avatar_url as string) ?? null,
        verifiedIdentity: Boolean(p.verified_identity),
        verifiedPhone: Boolean(p.verified_phone),
        rating: p.rating != null ? Number(p.rating) : undefined,
        confirmedSales: Number(p.confirmed_sales ?? 0),
        activePartnerships: Number(p.active_partnerships ?? 0),
        completedPartnerships: Number(p.completed_partnerships ?? 0),
        favoriteCount: Number(p.favorite_count ?? 0),
        expertiseCategories: Array.isArray(p.expertise_categories) ? (p.expertise_categories as string[]) : [],
        city: typeof p.city === "string" && p.city.trim() ? p.city : undefined
      }
    : null;
  return { profile, items };
}

function mapDirectoryRow(r: Record<string, unknown>): PartnerDirectoryEntry {
  return {
    partnerId: String(r.partner_id),
    fullName: String(r.full_name ?? ""),
    avatarUrl: (r.avatar_url as string) ?? null,
    verifiedIdentity: Boolean(r.verified_identity),
    verifiedPhone: Boolean(r.verified_phone),
    rating: r.rating != null ? Number(r.rating) : undefined,
    confirmedSales: Number(r.confirmed_sales ?? 0),
    paidEarned: Number(r.paid_earned ?? 0),
    activePartnerships: Number(r.active_partnerships ?? 0),
    completedPartnerships: Number(r.completed_partnerships ?? 0),
    favoriteCount: Number(r.favorite_count ?? 0),
    expertiseCategories: Array.isArray(r.expertise_categories) ? (r.expertise_categories as string[]) : [],
    city: typeof r.city === "string" && r.city.trim() ? r.city : undefined
  };
}

/** Ortak dizini — kategori/performansa göre aranabilir uzman ortak listesi. */
export async function loadPartnerDirectory(opts?: { category?: string | null; sort?: "performance" | "favorites"; limit?: number; city?: string | null }): Promise<PartnerDirectoryEntry[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("partner_directory", {
    p_category: opts?.category ?? null,
    p_sort: opts?.sort ?? "performance",
    p_limit: opts?.limit ?? 60,
    p_city: opts?.city ?? null
  });
  if (error || !Array.isArray(data)) return [];
  return (data as Array<Record<string, unknown>>).map(mapDirectoryRow);
}

/** Çağıranın favorilediği ortaklar (Favori Ortaklarım). */
export async function loadMyFavoritePartners(): Promise<PartnerDirectoryEntry[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("my_favorite_partners");
  if (error || !Array.isArray(data)) return [];
  return (data as Array<Record<string, unknown>>).map(mapDirectoryRow);
}

/** Çağıranın favorilediği ortak id'leri (kalp durumu için hızlı set). */
export async function loadMyFavoritePartnerIds(): Promise<Set<string>> {
  if (!supabase) return new Set();
  const { data } = await supabase.from("partner_favorites").select("partner_id");
  return new Set(((data ?? []) as Array<{ partner_id: string }>).map((r) => String(r.partner_id)));
}

/** Ortağı favorile / favoriden çıkar. on=true ekler, false siler. Giriş gerekli. */
export async function togglePartnerFavorite(partnerId: string, on: boolean): Promise<boolean> {
  if (!supabase || !partnerId) return false;
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth?.user?.id;
  if (!uid || uid === partnerId) return false;
  if (on) {
    const { error } = await supabase.from("partner_favorites").upsert({ favoriter_id: uid, partner_id: partnerId }, { onConflict: "favoriter_id,partner_id" });
    return !error;
  }
  const { error } = await supabase.from("partner_favorites").delete().eq("favoriter_id", uid).eq("partner_id", partnerId);
  return !error;
}

// ============================================================================
// İLANSIZ "ORTAK ARANIYOR" TALEBİ — satıcı ilan olmadan ortak çağrısı açar
// ============================================================================
export type PartnerRequestFeedItem = { id: string; sellerId: string; sellerName: string; sellerAvatar?: string | null; sellerVerified: boolean; title: string; description?: string | null; category?: string | null; commissionHint?: string | null; location?: string | null; createdAt: string; applicationCount: number; mineApplied: boolean; isOwner: boolean };
export type MyPartnerRequest = { id: string; title: string; description?: string | null; category?: string | null; commissionHint?: string | null; location?: string | null; status: string; createdAt: string; applicationCount: number; pendingCount: number };
export type PartnerRequestApplicant = { applicationId: string; partnerId: string; partnerName: string; partnerAvatar?: string | null; partnerVerified: boolean; confirmedSales: number; expertiseCategories: string[]; message?: string | null; status: string; createdAt: string };

export async function loadPartnerRequestFeed(opts?: { category?: string | null; limit?: number }): Promise<PartnerRequestFeedItem[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("partner_request_feed", { p_category: opts?.category ?? null, p_limit: opts?.limit ?? 60 });
  if (error || !Array.isArray(data)) return [];
  return (data as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id), sellerId: String(r.seller_id), sellerName: String(r.seller_name ?? ""), sellerAvatar: (r.seller_avatar as string) ?? null,
    sellerVerified: Boolean(r.seller_verified), title: String(r.title ?? ""), description: (r.description as string) ?? null,
    category: (r.category as string) ?? null, commissionHint: (r.commission_hint as string) ?? null, location: (r.location as string) ?? null,
    createdAt: String(r.created_at ?? ""), applicationCount: Number(r.application_count ?? 0), mineApplied: Boolean(r.mine_applied), isOwner: Boolean(r.is_owner)
  }));
}

export async function loadMyPartnerRequests(): Promise<MyPartnerRequest[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("my_partner_requests");
  if (error || !Array.isArray(data)) return [];
  return (data as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id), title: String(r.title ?? ""), description: (r.description as string) ?? null, category: (r.category as string) ?? null,
    commissionHint: (r.commission_hint as string) ?? null, location: (r.location as string) ?? null, status: String(r.status ?? "open"),
    createdAt: String(r.created_at ?? ""), applicationCount: Number(r.application_count ?? 0), pendingCount: Number(r.pending_count ?? 0)
  }));
}

export async function loadPartnerRequestApplicants(requestId: string): Promise<PartnerRequestApplicant[]> {
  if (!supabase || !requestId) return [];
  const { data, error } = await supabase.rpc("partner_request_applicants", { p_request_id: requestId });
  if (error || !Array.isArray(data)) return [];
  return (data as Array<Record<string, unknown>>).map((r) => ({
    applicationId: String(r.application_id), partnerId: String(r.partner_id), partnerName: String(r.partner_name ?? ""), partnerAvatar: (r.partner_avatar as string) ?? null,
    partnerVerified: Boolean(r.partner_verified), confirmedSales: Number(r.confirmed_sales ?? 0),
    expertiseCategories: Array.isArray(r.expertise_categories) ? (r.expertise_categories as string[]) : [], message: (r.message as string) ?? null,
    status: String(r.status ?? "pending"), createdAt: String(r.created_at ?? "")
  }));
}

/** Yeni ortak talebi oluştur. Başarılıysa yeni talebin id'sini döner. */
export async function createPartnerRequest(input: { title: string; description?: string; category?: string | null; commissionHint?: string; location?: string }): Promise<string | null> {
  if (!supabase) return null;
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth?.user?.id;
  if (!uid) return null;
  const { data, error } = await supabase.from("partner_requests").insert({
    seller_id: uid,
    title: input.title.trim(),
    description: input.description?.trim() || null,
    category: input.category || null,
    commission_hint: input.commissionHint?.trim() || null,
    location: input.location?.trim() || null
  }).select("id").single();
  if (error || !data) return null;
  return String((data as { id: string }).id);
}

/** Talebi kapat/tamamlandı işaretle (yalnız sahibi). */
export async function updatePartnerRequestStatus(id: string, status: "open" | "closed" | "fulfilled"): Promise<boolean> {
  if (!supabase || !id) return false;
  const { error } = await supabase.from("partner_requests").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
  return !error;
}

/** Talebe başvur. Dönüş: applied | already | closed | own_request | not_found | auth_required. */
export async function applyToPartnerRequest(requestId: string, message?: string): Promise<string> {
  if (!supabase || !requestId) return "error";
  const { data, error } = await supabase.rpc("apply_to_partner_request", { p_request_id: requestId, p_message: message ?? null });
  if (error) return "error";
  return String(data ?? "error");
}

/** Başvuruyu yanıtla (yalnız talep sahibi). action: accept | decline. */
export async function respondToPartnerApplication(applicationId: string, action: "accept" | "decline"): Promise<string> {
  if (!supabase || !applicationId) return "error";
  const { data, error } = await supabase.rpc("respond_to_partner_application", { p_application_id: applicationId, p_action: action });
  if (error) return "error";
  return String(data ?? "error");
}


// ── Sayfalı geçmiş (hesap özeti yalnız son 1000 mesaj / 200 bildirim getirir) ─────────────────────
// Yoğun kullanıcıda eski sohbetin geçmişi ve eski bildirimler hiç yüklenmiyordu ("Henüz mesaj yok").
type PagedMessageRow = { id: string; conversation_id: string | null; listing_id: string; sender_id: string; receiver_id: string; body: string; created_at: string; read: boolean; attachment_url?: string | null; attachment_type?: "image" | "file" | null; attachment_name?: string | null; reply_to_id?: string | null; deleted_at?: string | null; edited_at?: string | null };

/** Bir sohbetin `before` damgasından ESKİ mesajlarını (en yeniden geriye) getirir. null = ağ/RLS hatası. */
export async function fetchConversationMessages(conversationId: string, before?: string, limit = 50): Promise<{ messages: Message[]; hasMore: boolean } | null> {
  if (!supabase || !conversationId) return null;
  let q = supabase.from("messages").select("*").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(limit + 1);
  if (before) q = q.lt("created_at", before);
  const { data, error } = await q;
  if (error) return null;
  const rows = (data ?? []) as PagedMessageRow[];
  const page = rows.slice(0, limit).map((row): Message => ({
    id: row.id,
    conversationId: row.conversation_id ?? `${row.listing_id}-${row.sender_id}-${row.receiver_id}`,
    listingId: row.listing_id,
    senderId: row.sender_id,
    receiverId: row.receiver_id,
    body: row.body,
    createdAt: msgStamp(row.created_at),
    read: row.read,
    attachmentUrl: row.attachment_url ?? undefined,
    attachmentType: row.attachment_type ?? undefined,
    attachmentName: row.attachment_name ?? undefined,
    replyToId: row.reply_to_id ?? undefined,
    deletedAt: row.deleted_at ?? undefined,
    editedAt: row.edited_at ?? undefined,
  }));
  return { messages: page, hasMore: rows.length > limit };
}

/** `before` damgasından ESKİ bildirimler. null = hata. */
export async function fetchOlderNotifications(userId: string, before: string, limit = 100): Promise<{ notifications: Notification[]; hasMore: boolean } | null> {
  if (!supabase || !userId || !before) return null;
  const { data, error } = await supabase.from("notifications").select("*").eq("user_id", userId).lt("created_at", before).order("created_at", { ascending: false }).limit(limit + 1);
  if (error) return null;
  type Row = { id: string; user_id: string; type: Notification["type"]; title: string; body: string; read: boolean; created_at: string; metadata?: unknown };
  const rows = (data ?? []) as Row[];
  return {
    notifications: rows.slice(0, limit).map((row) => ({ id: row.id, userId: row.user_id, type: row.type, title: row.title, body: row.body, read: row.read, createdAt: row.created_at, metadata: parseNotifMeta(row.metadata) })),
    hasMore: rows.length > limit,
  };
}

/** Sunucudaki GERÇEK bildirim sayıları (yüklenen 200'le sınırlı değil). null = hata. */
export async function fetchNotificationCounts(userId: string): Promise<{ total: number; unread: number } | null> {
  if (!supabase || !userId) return null;
  const [all, unread] = await Promise.all([
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId),
    supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("read", false),
  ]);
  if (all.error || unread.error) return null;
  return { total: all.count ?? 0, unread: unread.count ?? 0 };
}


/**
 * Yönetim şikâyet kuyruğu SUNUCUDAN, durum filtreli ve sayfalı. Hesap özeti yalnız son 300 kaydı
 * getiriyordu → eski açık şikâyetler kuyruktan düşüp işlem yapılamıyordu. RLS: is_admin() okur.
 */
export async function fetchAdminReportsPage(status: "open" | "resolved" | "rejected" | "all", offset: number, limit = 50): Promise<{ rows: Report[]; total: number } | null> {
  if (!supabase) return null;
  let q = supabase.from("reports").select("*", { count: "exact" }).order("created_at", { ascending: false }).range(offset, offset + limit - 1);
  if (status === "open") q = q.in("status", ["open", "reviewing"]);
  else if (status !== "all") q = q.eq("status", status);
  const { data, error, count } = await q;
  if (error) return null;
  type Row = { id: string; reporter_id: string; listing_id: string | null; reported_user_id: string | null; reason: string; details: string; status: Report["status"]; resolved_by: string | null; resolved_at: string | null; created_at: string; attachments: string[] | null; resolution_note: string | null };
  const rows = ((data ?? []) as Row[]).map((row) => ({
    id: row.id, reporterId: row.reporter_id, listingId: row.listing_id ?? undefined, reportedUserId: row.reported_user_id ?? undefined,
    reason: row.reason, details: row.details, status: row.status, resolvedBy: row.resolved_by ?? undefined,
    resolvedAt: row.resolved_at?.slice(0, 10), createdAt: row.created_at.slice(0, 10),
    attachments: Array.isArray(row.attachments) ? row.attachments : undefined, resolutionNote: row.resolution_note ?? undefined,
  }));
  return { rows, total: count ?? rows.length };
}
