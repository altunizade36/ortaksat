export type CommissionType = "rate" | "fixed";
export type ListingStatus = "draft" | "pending_review" | "active" | "paused" | "sold" | "rejected" | "expired" | "archived";
// "none" = ortak satışa KAPALI, normal ilan (komisyon yok, ortaklık talebi alınmaz).
export type PartnershipMode = "none" | "open" | "approval" | "invite";
export type PartnershipStatus = "active" | "pending" | "rejected" | "blocked" | "cancelled" | "completed";
export type LeadStatus = "new" | "contacted" | "appointment" | "offer_made" | "interested" | "converted" | "lost";
export type LeadSource = "whatsapp" | "instagram" | "web" | "phone";
export type PurchaseIntent = "hot" | "warm" | "cold";
export type OrderStatus = "pending" | "confirmed" | "delivered" | "cancelled";
export type SaleStatus = "pending" | "return_pending" | "approved" | "seller_paid" | "paid" | "cancelled" | "disputed";
export type NotificationType = "application" | "lead" | "sale" | "message" | "payout" | "review" | "price_drop" | "sold" | "follow" | "offer" | "question" | "saved_search" | "system";
export type UserRole = "user" | "seller" | "partner" | "moderator" | "admin" | "super_admin";
export type ModerationStatus = "open" | "reviewing" | "resolved" | "rejected";
export type ConversationStatus = "open" | "closed" | "blocked";
export type ConversationRole = "buyer" | "seller" | "partner" | "admin";
export type ReviewType = "seller" | "partner" | "product";

export type User = {
  username?: string; districtId?: number; website?: string; instagram?: string;
  id: string;
  name: string;
  phone: string;
  avatar: string;
  bio: string;
  createdAt?: string; // hesap kayıt tarihi (admin snapshot select('*') doldurur; cohort/aylık trend)
  verifiedPhone: boolean;
  verifiedIdentity: boolean;
  verifiedInstagram?: boolean;
  rating: number;
  listingCount: number;
  successfulSales: number;
  followerCount: number;
  // Y8: kullanıcının kişisel davet kodu (davet linki). Yalnız kendi profilinde dolu okunur.
  inviteCode?: string;
  // Ortağın uzman olduğu kategoriler (üst-kategori etiketleri) — satıcı deneyimli ortağı seçer.
  expertiseCategories?: string[];
  // Bölgesel ortaklık: kullanıcının ili (TR_PROVINCES adı). Şehir-bazlı ortak eşleştirme/sıralama.
  city?: string;
  // Kullanıcının kendi yüklediği kapak görseli (3:1). Yoksa herkes standart kapağı görür.
  cover?: string;
  responseRate: number;
  role?: UserRole;
  status?: "active" | "suspended" | "deleted";
  emailNotifications?: boolean;
  preferences?: Record<string, boolean | string | number>;
};

export type Listing = {
  id: string;
  ownerId: string;
  title: string;
  slug: string;
  description: string;
  salesPitch: string[];
  shareTemplates?: {
    instagram: string;
    whatsapp: string;
    tiktok: string;
  };
  adAssets?: string[];
  tags: string[];
  // Yapısal kategori özellikleri (emlak: m²/oda/imar/tapu…). Form alan anahtarıyla
  // (grossM2, rooms, zoning…) saklanır; filtreleme ve özellik tablosunda kullanılır.
  attributes?: Record<string, string | number | boolean | string[]>;
  price: number;
  currency?: "TRY" | "USD" | "EUR";
  demo?: boolean;
  commissionType: CommissionType;
  commissionValue: number;
  // Kademeli komisyon (yalnız rate): ortağın o ilandaki kümülatif satış sayısına göre oran.
  // min'e göre artan sıralı; uygulanan = min <= satışSayısı olan en yüksek tier.
  commissionTiers?: Array<{ minSales: number; rate: number }>;
  // Teşvik bonusu: ilk `bonusQuota` satışı yapan ortaklara komisyona ek olarak
  // `bonusAmount` (ilan para birimi) ödenir. Satıcının taahhüdüdür; platform tutmaz.
  bonusAmount?: number;
  bonusQuota?: number;
  category: string;
  location: string;
  // Yapısal konum (filtreleme/index için). location ise insan-okur tek satırdır.
  provinceId?: number;
  districtId?: number;
  neighborhoodId?: number;
  addressVisibility?: "city_only" | "district_only" | "neighborhood" | "full_address_private";
  locationNote?: string;
  image: string;
  imageUrl?: string;
  imageAlt?: string;
  fallbackCategoryImage?: string;
  status: ListingStatus;
  rejectionReason?: string; // admin reddi / yasaklı içerik sebebi (satıcıya gösterilir; edit'te yeniden taranır)
  partnershipMode: PartnershipMode;
  // Satıcının harici ürün kodu (SKU). Toplu yüklemede upsert anahtarı; (owner_id, external_id) tekil.
  externalId?: string;
  stockCount: number;
  minPartnerRating: number;
  commissionDueDays: number;
  returnWindowDays: number;
  // Ortak referans linkinin geçerlilik (atıf) süresi — bu süre içinde gelen alıcı ortağa atfedilir.
  attributionWindowDays: number;
  partnerRules: string[];
  partnerCount: number;
  leadCount: number;
  favoriteCount: number;
  reviewCount: number;
  // Y6: ilanın toplam görüntülenme sayısı (owner-hariç, günlük-dedup; sosyal kanıt + "en çok görüntülenen").
  viewCount: number;
  deliveryNote: string;
  contactMethod: "whatsapp" | "phone" | "message";
  createdAt: string;
  featured?: boolean;
};

export type Partnership = {
  id: string;
  listingId: string;
  partnerId: string;
  refCode: string;
  status: PartnershipStatus;
  note: string;
  shareChannel?: string;
  audience?: string;
  platformHandle?: string;
  reachEstimate?: number;
  rejectionReason?: string;
  approvedAt?: string;
  createdAt: string;
  // Satıcının bu ortağa ÖZEL komisyonu (ilan varsayılanını ezer). İkisi de tanımlıysa uygulanır.
  commissionOverrideType?: CommissionType;
  commissionOverrideValue?: number;
  // Faz 3: ortak katılınca KİLİTLENEN şartlar. Satıcı ilanı sonradan düzenlese de bu ortağın
  // anlaşması değişmez (komisyon bu snapshot'tan hesaplanır). Eski ortaklıklarda tanımsız → canlı ilana düşer.
  agreedCommissionType?: CommissionType;
  agreedCommissionValue?: number;
  agreedCommissionTiers?: Array<{ minSales: number; rate: number }>;
  agreedAttributionWindowDays?: number;
  agreedReturnWindowDays?: number;
  agreedCommissionDueDays?: number;
  // Bonus da anlaşmaya kilitlenir (ilk `agreedBonusQuota` satışta +`agreedBonusAmount`); satış kaydında
  // sunucu buradan okur. Tanımsızsa (eski kayıt) ilandaki güncel değere düşülür.
  agreedBonusAmount?: number;
  agreedBonusQuota?: number;
  agreedAt?: string;
  // Ortağın başvururken önerdiği komisyon (ilanın komisyon türüyle aynı birim). Yalnız onay bekleyen
  // başvuruda anlamlıdır; satıcı "öneriyle kabul" ederse ortağa özel oran olarak yazılır.
  proposedCommissionValue?: number;
  /** Ortaklığın bitiş anı (ISO). Yoksa süresiz. Gece görevi süresi dolanı 'completed' yapar. */
  endsAt?: string;
  // Ortaklığın bittiği gün (sonlandırma / ayrılma / ret / engel) — sunucu yazar.
  endedAt?: string;
};

export type Lead = {
  id: string;
  listingId: string;
  partnershipId: string;
  buyerName: string;
  buyerPhone: string;
  note: string;
  source: LeadSource;
  intent: PurchaseIntent;
  status: LeadStatus;
  createdAt: string;
};

export type Sale = {
  id: string;
  listingId: string;
  partnershipId: string;
  leadId?: string; // doğrudan (ortağa atanan) satışta lead olmayabilir
  amount: number;
  quantity?: number;
  createdAt?: string; // komisyon/satış kayıt tarihi (aylık trend + saleDate fallback)
  commissionAmount: number; // taban komisyon + varsa başlangıç bonusu (satıcının toplam borcu)
  bonusApplied?: number; // commissionAmount içindeki başlangıç bonusu payı (gösterim)
  status: SaleStatus;
  buyerName?: string;
  deliveryStatus?: OrderStatus;
  returnUntil?: string;
  approvedAt?: string;
  paidAt?: string;
  sellerMarkedPaidAt?: string;
  partnerConfirmedPaidAt?: string;
  payoutNote?: string;
  // Anlaşmazlık: gerekçe, açan taraf ve tarih açıldığı anda sunucuda kilitlenir (not alanı sonra değişse de kalır).
  disputeReason?: string;
  disputeOpenedBy?: string;
  disputeOpenedAt?: string;
  // Alıcı-taraflı doğrulama (Faz 2): tokenlı onay linki. Alıcı hesabından ya da link ile onaylar.
  buyerConfirmToken?: string;
  buyerConfirmedAt?: string;
  buyerConfirmStatus?: "awaiting" | "confirmed" | "disputed";
  buyerId?: string; // hesabı olan alıcı → uygulama-içi bildirim
};

export type Order = {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  partnershipId?: string;
  amount: number;
  status: OrderStatus;
  createdAt: string;
};

export type Review = {
  experienceTags?: string[];
  mediaPaths?: string[];
  id: string;
  listingId: string;
  saleId?: string;
  reviewerId: string;
  reviewedUserId?: string;
  rating: number;
  comment: string;
  type?: ReviewType;
  createdAt: string;
  sellerReply?: string;
  sellerReplyAt?: string;
  helpfulCount?: number;
  // Yazar kimliği — PostgREST FK-embed ile doldurulur (reviews_reviewer_id_fkey → profiles).
  // Anon ziyaretçide findUser boş dönebilir; embed sayesinde gerçek ad/avatar her zaman gelir.
  reviewerName?: string;
  reviewerAvatar?: string;
};

export type Favorite = {
  createdAt?: string;
  id: string;
  listingId: string;
  userId: string;
  // Favoriye eklendiği andaki ilan fiyatı (fiyat düşüşü/artışı göstergesi için).
  savedPrice?: number;
  // Koleksiyon (favori-klasör) adı, emoji dahil (ör. "🚗 Satılacak Araçlar"). Boşsa "Tümü"nde.
  collection?: string;
};

export type Conversation = {
  id: string;
  listingId: string;
  sellerId: string;
  buyerId?: string;
  partnerId?: string;
  participantIds: string[];
  status: ConversationStatus;
  lastMessageAt: string;
  createdAt: string;
};

export type PlatformSettings = {
  allowSignups: boolean;
  reviewBeforePublish: boolean;
  requireEmailVerification: boolean;
  maintenanceMode: boolean;
  announcement: string;
  announcementActive: boolean;
  /** Apple ile giriş web'de ve Android'de açık mı (sunucuda Services ID kurulunca true). iOS'tan bağımsız. */
  appleWebLogin: boolean;
  /** Web sitesinde "App Store'dan indir" bağlantıları görünsün mü (scripts/app-link.py). Uygulamanın içinde hiç çizilmez. */
  iosAppLink: boolean;
  /** Web sitesinde yan reklam alanları açık mı (scripts/ads.py). Kimlikler lib/ads-config.ts; uygulamada reklam yok. */
  adsEnabled: boolean;
};

export type Message = {
  id: string;
  conversationId: string;
  listingId: string;
  senderId: string;
  receiverId: string;
  body: string;
  createdAt: string;
  read: boolean;
  attachmentUrl?: string;
  attachmentType?: "image" | "file";
  attachmentName?: string;
  /** Yanıtlanan mesaj (aynı sohbette). Sunucu başka sohbete işaret eden kimliği düşürür. */
  replyToId?: string;
  /** Gönderen geri aldıysa (unsend_message): metin/ek boşaltılmıştır, baloncuk "geri alındı" çizilir. */
  deletedAt?: string;
  /** Gönderen 15 dk içinde düzenlediyse (edit_message). */
  editedAt?: string;
  // Yalnız istemci: gönderim başarısızsa "failed" (DB'ye yazılmaz). Tekrar-dene UX'i için.
  status?: "failed";
};

// Bildirimin ilgili olduğu kayıtlar (derin link için). DB trigger notify_on_lead
// bunları jsonb metadata olarak yazar; istemci bildirime tıklayınca ilana götürür.
export type NotificationMeta = { trust_transaction_id?: string; trust_agreement_id?: string; trust_event?: string; trust_action?: string; listingId?: string; leadId?: string; partnershipId?: string; conversationId?: string; requestId?: string; ticketId?: string; reportId?: string; kind?: string };

export type Notification = {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
  metadata?: NotificationMeta;
};

export type Report = {
  id: string;
  reporterId: string;
  listingId?: string;
  reportedUserId?: string;
  reason: string;
  details: string;
  status: ModerationStatus;
  resolvedBy?: string;
  resolvedAt?: string;
  createdAt: string;
  /** Şikâyete eklenen kanıt görselleri (depolama yolları). */
  attachments?: string[];
  /** Yönetimin sonuç açıklaması (şikâyet eden görür). */
  resolutionNote?: string;
};



export type SuggestionStatus = "pending" | "approved" | "rejected";

export type CategorySuggestion = {
  id: string;
  userId: string;
  userName?: string;
  listingId?: string;
  suggestedPath: string;
  note?: string;
  status: SuggestionStatus;
  createdAt: string;
};

export type LocationSuggestion = {
  id: string;
  userId: string;
  userName?: string;
  provinceId?: number;
  districtId?: number;
  suggestedName: string;
  type: string;
  note?: string;
  status: SuggestionStatus;
  createdAt: string;
};

/**
 * TEKLİF — alıcının ilana verdiği, tutarı olan yapılandırılmış öneri.
 * (leads ORTAK ATIFI içindir; bu ayrı bir kavramdır.)
 * Platform para tutmaz: kabul edilse bile ödeme/teslimat taraflar arasındadır,
 * burada tutulan yalnızca ANLAŞMA KAYDIdır.
 */
export type OfferStatus = "pending" | "accepted" | "rejected" | "countered" | "withdrawn";
export type Offer = {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  amount: number;
  note?: string;
  status: OfferStatus;
  counterAmount?: number;
  respondedAt?: string;
  createdAt: string;
};
