import { parseListingMoney, parseListingRate, listingCommissionError, LISTING_MONEY_ERROR } from "@/lib/listing-numbers";
import { LISTING_DRAFT_PREFIX, LISTING_DRAFT_TTL_MS, LISTING_VIDEO_ENABLED, deleteListingVideo, isListingVideoUrl, listingDraftKey, listingVideoExists, withListingVideo, type ListingVideoValue } from "@/lib/listing-video";
import { ListingVideoField, type ListingVideoStatus } from "@/components/listing-video-field";
import { categoryLegalNotice } from "@/lib/category-legal-notice";
import { categoryPathAttributes, isLeafCategoryPath, resolveCategoryPath, searchCategoryTree } from "@/lib/category-path";
import { CategoryNudge } from "@/components/category-nudge";
import { ListingLocationFields } from "@/components/listing-location-fields";
import { displayListingTitle, validateListingTitle } from "@/lib/listing-title";
import { ListingTitleInput } from "@/components/listing-title-input";
import { isMobileApp } from "@/lib/mobile-app";
import { MobileCreateFlow } from "@/components/mobile/create-flow";
import { MobileScreen, MobileButton, MobileCard } from "@/components/mobile/ui";
import { showToast } from "@/lib/toast";
import { MaterialCommunityIcons } from "@/components/icons";
import { useListingQuota } from "@/components/listing-limit";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { getCategoryIcon } from "@/lib/categories";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { Mascot } from "@/components/brand/Mascot";
import { colors } from "@/components/colors";
import { AnchoredDropdown, useAnchor } from "@/components/anchored-dropdown";
import { OptionSheet } from "@/components/option-sheet";
import { LegalDisclaimerAccept } from "@/components/legal-disclaimer";
import { type LocationValue } from "@/components/location-selector";
import { SafeRemoteImage } from "@/components/safe-remote-image";
import { modelsForSchema, deriveFieldsFromPath, getFormSchema, resolveFormKey, type CategoryNode, type FieldDef } from "@/lib/category-tree";
import { moneyIn, partnerInviteUrl, productUrl, listingShareTemplates, type CurrencyCode } from "@/lib/format";
import { TR_PROVINCES } from "@/lib/cities";
import { metaTrack } from "@/lib/meta-pixel";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { formatLocation, getProvince, validateListingLocation } from "@/lib/locations";
import { uploadListingImage } from "@/lib/live-service";
import { autoFillListing } from "@/lib/listing-autofill";
import { categoryRisk, moderateListingText, MODERATION_MESSAGES, scanTextLocal } from "@/lib/moderation";
import { computeListingRisk } from "@/lib/risk";
import { rateLimit } from "@/lib/rate-limit";
import { shareOrCopy } from "@/lib/share";
import { useIsWideWeb } from "@/lib/layout";
import type { CommissionType, Listing, PartnershipMode } from "@/lib/types";
import { useStore } from "@/lib/use-store";
import { LIMITS, parseTrPrice, validateListing } from "@/lib/validation";

// İlan fotoğraf limiti: kapak dahil en fazla 5. Galeri, sürükle-bırak ve yapıştırma
// aynı sabiti kullanır; fotoğraf listesine video kabul edilmez. İsteğe bağlı TEK video ayrı tutulur
// (ListingVideoField) ve bu sayıya DAHİL DEĞİLDİR.
const MAX_PHOTOS = 5;
// MİNİMAL İLAN DETAYLARI (mockup): formda + zorunlulukta YALNIZ bu alanlar. Kategoriye özel
// Form, kategorinin ZORUNLU alanlarını gösterir: sade ürünlerde (elektronik/pet) yalnız
// başlık/durum/fiyat/açıklama; araba/evde ise yıl/km/m²/oda gibi kategoriye özel zorunlular
// da eklenir (şemada required=true olanlar). Opsiyonel detaylar (renk/donanım/kat…) formda
// yok — açıklamaya yazılır. Böylece hem sade hem eksiksiz + arama/filtre için yapısal veri.
const RECOMMENDED_PHOTOS = 3;
const CONDITION_IMG = "https://images.unsplash.com/photo-1556742502-ec7c0e9f34b1?w=1200";

// Kategoriye göre önerilen komisyon aralığı (%). Yüksek-tutarlı kategoriler (emlak/
// vasıta) düşük oran, dijital/hizmet yüksek oran. Bilgi amaçlı öneri — zorlayıcı değil.
const SUGGESTED_COMMISSION: Record<string, [number, number]> = {
  "Emlak": [1, 3],
  "Vasıta": [2, 6],
  "Yedek Parça, Aksesuar, Donanım & Tuning": [8, 15],
  "İkinci El & Sıfır Alışveriş": [8, 18],
  "İş Makineleri & Sanayi": [3, 10],
  "Ustalar & Hizmetler": [10, 20],
  "Özel Ders & Eğitim": [10, 20],
  "Hayvanlar Alemi": [8, 15],
  "İş İlanları": [5, 12],
  "Yardımcı Arayanlar": [8, 15],
  "Arayanlar / Talep İlanları": [6, 15]
};

// Başlık boşken gösterilen ÖRNEK (kategoriye göre). Sahibinden gibi: kullanıcıya iyi bir
// başlığın nasıl olduğunu gösterir, ama alanı doldurmaz — kendi yazar.
const TITLE_EXAMPLES: Record<string, string> = {
  "Emlak": "Örn. Bahçelievler'de 3+1 Ara Kat Cephe Daire",
  "Vasıta": "Örn. 2018 BMW 320i, 45.000 km, tam bakımlı",
  "Yedek Parça, Aksesuar, Donanım & Tuning": "Örn. Passat B8 Orijinal Far Takımı, sıfır",
  "İkinci El & Sıfır Alışveriş": "Örn. iPhone 13 128GB, kutulu, garantili",
  "İş Makineleri & Sanayi": "Örn. 2015 CAT 320D Ekskavatör, 6.500 saat",
  "Ustalar & Hizmetler": "Örn. Boya Badana ve Alçı Ustası — İstanbul",
  "Özel Ders & Eğitim": "Örn. Lise Matematik Özel Ders — birebir/online",
  "Hayvanlar Alemi": "Örn. Golden Retriever Yavru, aşıları tam",
  "İş İlanları": "Örn. Kadıköy Mağaza Satış Danışmanı — tam zamanlı",
  "Yardımcı Arayanlar": "Örn. Haftada 3 Gün Çocuk Bakımı İçin Yardımcı",
  "Arayanlar / Talep İlanları": "Örn. 2018 sonrası otomatik vites araç arıyorum"
};
const titlePlaceholderFor = (topLabel?: string) => (topLabel && TITLE_EXAMPLES[topLabel]) || "Örn. Ürünü, modeli ve öne çıkan özelliğini yaz";

// Açıklama için tek-dokunuş madde şablonu (kategoriye göre). Boş açıklamayı doldurur;
// kullanıcı üzerine yazar. Alıcının en çok sorduğu şeyleri hazır satır olarak verir.
const DESC_TEMPLATES: Record<string, string> = {
  "Emlak": "• Oda / salon: \n• m² (net/brüt): \n• Bulunduğu kat / bina yaşı: \n• Isıtma: \n• Aidat: \n• Krediye uygun mu: \n• Eşyalı mı: \n• Öne çıkanlar (asansör, otopark, cephe): ",
  "Vasıta": "• Model yılı / km: \n• Yakıt / vites: \n• Değişen–boyalı parça: \n• Tramer kaydı: \n• Bakım geçmişi: \n• Lastik durumu: \n• Ekstralar (cam tavan, kamera…): \n• Takas / kredi: ",
  "İkinci El & Sıfır Alışveriş": "• Ürün / model: \n• Durumu (sıfır / az kullanılmış): \n• Garanti / fatura: \n• Kutu–aksesuar tam mı: \n• Kullanım süresi: \n• Kusur (varsa): \n• Kargo / elden teslim: ",
  "İş Makineleri & Sanayi": "• Marka / model / yıl: \n• Çalışma saati: \n• Bakım durumu: \n• Arıza / eksik: \n• Ekipman / ataşman: \n• Teslim yeri: ",
  "Yedek Parça, Aksesuar, Donanım & Tuning": "• Parça / aksesuar adı: \n• OEM / parça numarası: \n• Uyumlu marka-model-yıl: \n• Orijinal / muadil / çıkma: \n• Sağ-sol / ön-arka konumu: \n• Garanti / fatura: \n• Kargo / montaj: ",
  "Ustalar & Hizmetler": "• Hizmet kapsamı: \n• Hizmet bölgesi: \n• Keşif / randevu: \n• Deneyim / belge: \n• Malzeme dahil mi: \n• Garanti / fatura: \n• Başlangıç fiyatı: ",
  "Özel Ders & Eğitim": "• Ders / branş: \n• Seviye: \n• Online / yüz yüze: \n• Ders süresi: \n• Deneyim / mezuniyet: \n• Uygun gün-saat: \n• Saatlik ücret: ",
  "İş İlanları": "• Pozisyon / departman: \n• Çalışma tipi / modeli: \n• Deneyim beklentisi: \n• Maaş aralığı / yan haklar: \n• Çalışma gün-saatleri: \n• Başvuru yöntemi: \n• Başlangıç tarihi: ",
  "Hayvanlar Alemi": "• Tür / ırk / yaş: \n• Aşı / sağlık durumu: \n• Mikroçip / karne: \n• Sahiplendirme şartları: \n• Uygun ev ortamı: \n• Teslim koşulu: \n• Ücret / masraf: ",
  "Yardımcı Arayanlar": "• Aranan görev: \n• Çalışma şekli: \n• Gün / saat: \n• Bakılacak kişi / ev bilgisi: \n• Maaş / sigorta: \n• Deneyim / referans: \n• Ek beklentiler: ",
  "Arayanlar / Talep İlanları": "• Aradığın ürün / hizmet: \n• Marka-model / özellik: \n• Kabul edilen durum: \n• Bütçe aralığı: \n• Teslim / konum tercihi: \n• Aciliyet: \n• Bulana ödül / komisyon: "
};
const descTemplateFor = (topLabel?: string) =>
  (topLabel && DESC_TEMPLATES[topLabel]) ||
  "• Ürün / hizmet: \n• Durumu: \n• Öne çıkan özellikler: \n• Neden satıyorsun: \n• Teslim / iletişim: ";
const DEFAULT_COMMISSION_RANGE: [number, number] = [8, 20];

// Ortaklık: komisyonun HANGİ koşulda hak edildiği (mockup dropdown). attributes._commissionCondition.
const COMMISSION_CONDITIONS = ["İlk müşteriyi getiren kazanır", "Satış tamamlanınca", "Nitelikli talep/randevu getiren"];
// Bölge sınırlaması dropdown seçenekleri: "Tüm Türkiye" (varsayılan, yazılmaz) + 81 il.
const PARTNER_REGIONS = ["Tüm Türkiye", ...TR_PROVINCES];

// Yarım kalan ilan taslağı — cihazda saklanır, kullanıcı geri döndüğünde devam eder.
// TASLAK ANAHTARI KULLANICIYA ÖZEL olmalı: eskiden sabit anahtardı ve çıkışta
// silinmiyordu → A kullanıcısının yarım ilanı (başlık/fiyat/fotoğraf/konum) aynı
// cihazda B kullanıcısına "yarım kalan ilanın var" diye açılıyordu.
// Anahtar ve ömür lib/listing-video ile ORTAK: sahipsiz video temizliği aynı taslağı okuyup videosunu korur
// ve "sahipsiz" yaşını taslak ömründen uzun tutar (yaşayan taslağın videosu süpürülemez).
const DRAFT_PREFIX = LISTING_DRAFT_PREFIX;
const draftKeyFor = listingDraftKey;
// Anonim kullanıcı "Yayınla" deyip kayda yönlendirilince taslak BURAYA yazılır; kayıt/giriş
// sonrası /create'e dönünce kullanıcının kendi anahtarına taşınır (anon→user migrasyonu).
// ANON_USER.id'den bağımsız sabit anahtar → hangi guest kimliği olursa olsun kaybolmaz.
const ANON_PENDING_KEY = `${DRAFT_PREFIX}:anon-pending`;
const DRAFT_TTL_MS = LISTING_DRAFT_TTL_MS; // 7 gün

type Values = Record<string, string | boolean | string[]>;

type DraftShape = {
  savedAt: number;
  step: number;
  path: Array<Pick<CategoryNode, "key" | "label" | "slug" | "formKey" | "image">>;
  values: Values;
  images: string[];
  loc: LocationValue;
  visibility: "city_only" | "district_only" | "neighborhood" | "full_address_private";
  currency: CurrencyCode;
  commissionType: CommissionType;
  commissionValue: string;
  bonusAmount: string;
  bonusQuota: string;
  partnershipMode: PartnershipMode;
  partnerNote: string;
  contactMethod: "message" | "whatsapp" | "phone";
  attributionWindow?: string;
  tiers?: Array<{ minSales: string; rate: string }>;
  customCategory?: string;
  urgentDays?: number;
  // Ortaklık (mockup) yeni alanları — attributes JSONB'ye yazılır.
  commissionCondition?: string;
  partnerRegion?: string;
  maxPartners?: string;
  // İsteğe bağlı TEK video: yalnız YÜKLENMİŞ herkese açık URL saklanır (blob: URL asla yazılmaz).
  video?: ListingVideoValue | null;
};

export function DesktopCreateFlow({ initialIntent }: { initialIntent?: "sell" | "seek" } = {}) {
  const { language } = useLanguage();
  const isWideWeb = useIsWideWeb();
  const router = useRouter();
  const { createListing, addCategorySuggestion, addLocationSuggestion, currentUser, isAuthenticated, listings, categoryTree, backendMode } = useStore();
  // Video yalnız canlı + girişli hesapta yüklenebilir (depolama klasörü kullanıcı kimliğidir).
  const canUploadVideo = isAuthenticated && backendMode === "supabase" && !!currentUser?.id && currentUser.id.includes("-");
  const DRAFT_KEY = draftKeyFor(currentUser?.id);
  const [step, setStep] = useState(0);
  // İlan niyeti: "sell" (ürün/hizmet satıyorum) | "seek" (bir şey arıyorum = talep/buluş komisyonu).
  // seek → CategoryPicker "Arayanlar / Talep İlanları" kökünden başlar. Harici link /create?intent=seek.
  const [intent, setIntent] = useState<"sell" | "seek">(initialIntent === "seek" ? "seek" : "sell");
  // Mobilde alan-grubu aç/kapa (Emlak/Vasıta uzun formları). Anahtar yoksa varsayılan kullanılır.
  // "Donanım & Özellikler" (opsiyonel, en şişkin bölüm) mobilde varsayılan KAPALI.
  // Varsayılan AÇIK: kullanıcı "ilan verirken özellikler açılsın" dedi; Sahibinden de bu bilgileri açık gösterir.
  // Kapalıyken kategoriye özgü alanlar (menzil, karavan tipi, oda/ısıtma…) görünmüyor, ilanlar eksik kalıyordu.
  const [openFeatures, setOpenFeatures] = useState(true);
  const [path, setPath] = useState<CategoryNode[]>([]);
  // Emlak / vasıta / iş ilanı köklerinde yayın adımında gösterilen yasal uyarı.
  const categoryNotice = categoryLegalNotice(path[0]?.slug);
  // "Diğer" seçildiğinde kullanıcı ARADIĞI kategoriyi yazar → admin ÖNERİ HAVUZUNA düşer.
  const [customCategory, setCustomCategory] = useState("");
  const [values, setValues] = useState<Values>({});
  const [images, setImages] = useState<string[]>([]);
  // İsteğe bağlı TEK video (yüklenmiş URL) + yükleme durumu. Fotoğraf sayısına dahil değildir.
  const [video, setVideo] = useState<ListingVideoValue | null>(null);
  const [videoStatus, setVideoStatus] = useState<ListingVideoStatus>("idle");
  // Taslak geri yüklenince video alanı YENİDEN kurulur (key): alanın içindeki yarım/başarısız yükleme,
  // üst durum "idle"a çekilirken geride kalıp yayını sessizce serbest bırakmasın.
  const [videoFieldKey, setVideoFieldKey] = useState(0);
  // Geri yüklenen taslağın videosu depoda hâlâ var mı diye bakılırken (en fazla birkaç saniye) yayın bekler.
  const [videoChecking, setVideoChecking] = useState(false);
  const videoCheckToken = useRef(0);
  // İlan oluşturulduktan sonra yerel taslak YENİDEN yazılmasın (video artık canlı ilana ait).
  const draftClosed = useRef(false);
  // Fotoğraf hataları fotoğraf kartının İÇİNDE gösterilir (eskiden sayfanın en altındaki genel
  // hata şeridine düşüyordu; mobilde fotoğraf bloğu en üstte olduğu için kullanıcı görmüyordu).
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [loc, setLoc] = useState<LocationValue>({});
  const [visibility, setVisibility] = useState<"city_only" | "district_only" | "neighborhood" | "full_address_private">("neighborhood");

  const [currency, setCurrency] = useState<CurrencyCode>("TRY");
  const [commissionType, setCommissionType] = useState<CommissionType>("rate");
  const [commissionValue, setCommissionValue] = useState("15");
  const [bonusAmount, setBonusAmount] = useState("");
  const [bonusQuota, setBonusQuota] = useState("");
  // Kademeli komisyon (yalnız yüzde): ortağın kümülatif satışına göre artan oran satırları.
  const [tiers, setTiers] = useState<Array<{ minSales: string; rate: string }>>([]);
  const [partnershipMode, setPartnershipMode] = useState<PartnershipMode>("approval");
  // Atıf (referans) penceresi: ortak linkinin kaç gün geçerli olacağı (7/15/30/60).
  const [attributionWindow, setAttributionWindow] = useState("30");
  const [partnerNote, setPartnerNote] = useState("");
  const [contactMethod, setContactMethod] = useState<"message" | "whatsapp" | "phone">("message");
  // Ortaklık (mockup) yeni alanları: komisyon koşulu · bölge sınırı · maks. ortak (""=sınırsız).
  const [commissionCondition, setCommissionCondition] = useState("İlk müşteriyi getiren kazanır");
  const [partnerRegion, setPartnerRegion] = useState("Tüm Türkiye");
  const [maxPartners, setMaxPartners] = useState("");
  // ACİL SATIŞ: 0 = kapalı; 3/7/14 = N gün içinde acil (attributes._urgentUntil ISO'ya yazılır).
  const [urgentDays, setUrgentDays] = useState(0);
  const [publishing, setPublishing] = useState(false);
  const publishOperation = useRef(false);
  const [pickingPhotos, setPickingPhotos] = useState(false);
  const photoPickerLock = useRef(false);
  const photoPickerToken = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [honeypot, setHoneypot] = useState(""); // bot tuzağı: gerçek kullanıcı boş bırakır
  const [acceptedLegal, setAcceptedLegal] = useState(false); // aracı-platform onay kutucuğu (yayın şartı)
  const [showLegalError, setShowLegalError] = useState(false); // yayın denemesinde işaretsizse uyar
  const [pendingDraft, setPendingDraft] = useState<DraftShape | null>(null); // "devam et?" banner'ı
  const [draftReady, setDraftReady] = useState(false); // ilk yükleme bitti mi (autosave'i geciktir)
  const [published, setPublished] = useState<{ listing: Listing; review: boolean } | null>(null);
  const [shareCopied, setShareCopied] = useState(false); // paylaşım metni kopyalandı bildirimi

  const selectedCategory = path[path.length - 1];
  const categoryComplete = !!selectedCategory && !(selectedCategory.children && selectedCategory.children.length);
  const formKey = categoryComplete ? resolveFormKey(path) : "";
  const schema = formKey ? getFormSchema(formKey) : undefined;
  const leafLabel = categoryComplete && selectedCategory ? selectedCategory.label : "";
  // İlan sınırı tanımlı hesap (aynı ilanı tekrar tekrar verenler): bu kategoride zaten açık ilanı varsa
  // formu doldurtmadan söyle. Sunucu da aynı kuralı zorlar (trg_listing_open_limit).
  const { quota: listingQuota } = useListingQuota();
  const listingCategory = leafLabel || path[0]?.label || "";
  const categoryBlocked = !!(categoryComplete && listingCategory && listingQuota?.perCategory != null && listingQuota.fullCategories.includes(listingCategory));
  // Yolun HERHANGİ bir düğümü "Diğer" ise → kategori listemizde eksik demektir.
  // (Eskiden yalnız path[0]==="Diğer" bakılıyordu; artık "Diğer" her dalda olduğu için
  //  "Emlak › Konut › Diğer" gibi seçimler de havuza düşmeliydi ama düşmüyordu.)
  const isDigerPath = path.some((p) => /^di[ğg]er/i.test(p.label.trim()));
  const coverImage = images[0] || path.find((p) => p.image)?.image || CONDITION_IMG;

  // Anlık moderasyon uyarısı (kullanıcı yazarken): yasaklı = kırmızı, dikkatli = sarı.
  const liveModeration = useMemo(() => {
    const kw = scanTextLocal(`${String(values.title ?? "")} ${String(values.description ?? "")}`);
    // Değişken kısım (eşleşen ifade) çevrilmez; sabit parçalar sözlükten geçer (Türkçede çıktı aynıdır).
    if (kw.verdict === "block") return { level: "block" as const, msg: `${translateCopy("Yasaklı ifade tespit edildi:", language)} "${kw.matched}". ${translateCopy("Bu içerikle ilan yayınlanamaz.", language)}` };
    const cat = categoryRisk(path.map((p) => p.label));
    if (kw.verdict === "review") return { level: "review" as const, msg: `"${kw.matched}" ${translateCopy("ifadesi dikkat gerektirebilir; ilan yönetici onayına düşebilir.", language)}` };
    if (cat === "review") return { level: "review" as const, msg: translateCopy("Bu kategori, güvenlik gereği yayından önce yönetici onayına düşer.", language) };
    return null;
  }, [values.title, values.description, path, language]);

  const setV = (k: string, v: string | boolean | string[]) => setValues((s) => ({ ...s, [k]: v, ...(k === "brand" && s.brand !== v ? { model: "" } : {}) }));
  // Form değerlerinin ait olduğu SON tam kategori şeması (ara seviyeler formu sıfırlamasın).
  const lastLeafFormKey = useRef("");
  const changePath = (next: CategoryNode[]) => {
    // Önceki kategoriden TÜRETİLEN değerler (marka/model/ilan tipi + önerilen başlık) yeni
    // kategoride bayat kalmasın. Eskiden (a) önerilen başlık hiç temizlenmiyordu → BMW'den
    // Audi'ye geçince başlık "BMW 3 Serisi" kalıyordu; (b) eski tohum yalnız yol TAMKEN (schema)
    // hesaplanıyordu. Kullanıcının elle yazdığı/düzelttiği değerler korunur.
    const oldSeed: Record<string, string> = path.length ? deriveFieldsFromPath(path, getFormSchema(resolveFormKey(path))) : {};
    const seeded = (key: string, value: unknown) => key in oldSeed && value === oldSeed[key];
    // Şema karşılaştırması yalnız TAM (yaprak) yollar arasında yapılır. Eskiden her ara adım da
    // karşılaştırılıyordu: bir üst seviyeye dönmek (ör. "Vasıta") formu o an sıfırlıyordu, kullanıcı
    // aynı form tipinde başka bir yaprağı seçse bile yıl/km/m² gibi girdileri kaybediyordu.
    const nextFormKey = isLeafCategoryPath(next) ? resolveFormKey(next) : "";
    if (nextFormKey && lastLeafFormKey.current && nextFormKey !== lastLeafFormKey.current) {
      setValues(previous => ({ title: seeded("title", previous.title) ? "" : previous.title || "", description: previous.description || "", price: previous.price || "" }));
    } else {
      setValues(previous => Object.fromEntries(Object.entries(previous).filter(([key, value]) => !seeded(key, value))));
    }
    if (nextFormKey) lastLeafFormKey.current = nextFormKey;
    setPath(next);
  };

  // Komisyon/kazanç yardımı: fiyattan ortak kazancını ve kategoriye göre önerilen
  // komisyon aralığını canlı hesapla.
  // ETKİN FİYAT ANAHTARI: her şema fiyatı "price" ile tutmuyor (gecelik / kişi başı /
  // başlangıç fiyatı gibi anahtarlar var). publish() bunu zaten türetiyordu ama ÖNİZLEME,
  // canlı komisyon hesabı ve paylaşım metni doğrudan values.price okuyordu → o kategorilerde
  // kullanıcı fiyatı ₺0, ortak kazancını ₺0 görüyor, ilan ise doğru fiyatla yayınlanıyordu.
  const priceKey = useMemo(() => {
    if (!schema) return "price";
    const f =
      schema.fields.find((x) => x.key === "price") ??
      schema.fields.find((x) => x.type === "number" && x.suffix === "₺" && x.required) ??
      schema.fields.find((x) => x.type === "number" && x.suffix === "₺");
    return f?.key ?? "price";
  }, [schema]);
  const priceNum = parseListingMoney(values[priceKey] ? String(values[priceKey]) : 0);
  // KOMİSYON/BONUS TR-SAYI GÜVENLİĞİ: sabit (₺) komisyonu satıcı "1.500" diye yazınca
  // Number("1.500") = 1.5 ₺ olur → sessizce YANLIŞ komisyonla yayınlanır (para modelini bozar).
  // Sabit tutar TR binlik biçimindedir → parseTrPrice. Yüzde (%) için nokta binlik DEĞİL
  // ondalık olabilir (12,5), o yüzden virgülü noktaya çevirip parseFloat. (bkz. tr-number-parse-gotcha)
  const commissionRaw = String(commissionValue);
  const commissionNum = commissionType === "rate"
    ? parseListingRate(commissionRaw)
    : parseListingMoney(commissionRaw);
  const bonusNum = parseTrPrice(String(bonusAmount)) || 0;
  const perSaleCommission = commissionType === "rate"
    ? Math.round((priceNum * commissionNum) / 100)
    : commissionNum;
  const suggestedRange = SUGGESTED_COMMISSION[path[0]?.label ?? ""] ?? DEFAULT_COMMISSION_RANGE;

  /**
   * PİYASA İPUCU + MÜKERRER BAŞLIK UYARISI.
   * Bu iki sinyali risk motoru (lib/risk.ts) ZATEN hesaplıyordu — ama yalnız gizli bir
   * moderasyon puanı olarak: fiyatı medyanın çok altındaysan ya da başlığın başka bir
   * ilanla aynıysa ilanın sessizce "incelemeye" düşüyordu ve NEDENİNİ öğrenemiyordun.
   * Artık yazarken söylüyoruz.
   */
  const peerPrices = useMemo(() => {
    const cat = leafLabel || path[0]?.label;
    if (!cat) return [] as number[];
    return listings
      .filter((l) => l.status === "active" && l.category === cat && l.price > 0)
      .map((l) => l.price)
      .sort((a, b) => a - b);
  }, [listings, leafLabel, path]);

  const priceHint = useMemo(() => {
    if (peerPrices.length < 4) return null; // az örnekle "piyasa" demek yanıltıcı olur
    const q = (f: number) => peerPrices[Math.min(peerPrices.length - 1, Math.floor(peerPrices.length * f))];
    const low = q(0.25);
    const high = q(0.75);
    const median = q(0.5);
    const tooLow = priceNum > 0 && priceNum < median * 0.25;
    return { low, high, median, tooLow, n: peerPrices.length };
  }, [peerPrices, priceNum]);

  const duplicateTitle = useMemo(() => {
    const t = String(values.title ?? "").trim().toLocaleLowerCase("tr-TR");
    if (t.length < 9) return null;
    const dup = listings.find((l) => l.status === "active" && l.title.trim().toLocaleLowerCase("tr-TR") === t);
    if (!dup) return null;
    return dup.ownerId === currentUser?.id ? "own" : "other";
  }, [values.title, listings, currentUser?.id]);


  const missingFields = useMemo(() => (schema ? schema.fields.filter((f) => {
    // Şemanın ZORUNLU işaretlediği HER alan doldurulmalı (yalnız "temel" değil).
    // Böylece otomobil yıl/km/yakıt/vites, konut m²/oda/ilan-tipi, telefon hafıza,
    // iş ilanı çalışma-şekli gibi kategoriye özel zorunlu alanlar da istenir —
    // eskiden ESSENTIAL_KEYS dışındaki zorunlular sessizce atlanıp ilan eksik yayınlanıyordu.
    if (!f.required) return false;
    const val = values[f.key];
    if (Array.isArray(val)) return val.length === 0;
    return !String(val ?? "").trim();
  }) : []), [schema, values]);

  // Kategori seçiminden form alanlarını otomatik doldur: ağaçta seçilen marka/model/
  // ilan-tipi ilgili alanlara taşınır, başlık önerilir. Böylece bir sonraki adımda
  // form boş gelmez. Marka/model/ilan-tipi kategoriyle güncellenir; başlık yalnızca
  // kullanıcı henüz yazmadıysa doldurulur (elle girdisinin üzerine yazılmaz).
  const pathKey = path.map((p) => p.key).join("/");
  // Taslak geri yüklenirken (setPath) türetme etkisi tetiklenir ve kullanıcının
  // elle düzelttiği marka/model/ilan-tipini EZERDİ. Restore bir kez atlatılır.
  const skipNextDerive = useRef(false);
  useEffect(() => {
    if (!schema) return;
    if (skipNextDerive.current) { skipNextDerive.current = false; return; }
    const seed = deriveFieldsFromPath(path, schema);
    if (!Object.keys(seed).length) return;
    setValues((s) => {
      const next = { ...s };
      for (const [k, v] of Object.entries(seed)) {
        if (k === "title") {
          if (!String(next.title ?? "").trim()) next.title = v;
        } else {
          next[k] = v;
        }
      }
      return next;
    });
    // path/formKey değişince yeniden türet
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formKey, pathKey]);

  // ---- Taslak (yarım kalan ilan) otomatik kaydetme/geri-yükleme ----
  // İlk açılışta cihazdaki taslağı oku; kategori seçilmişse "devam et?" banner'ı göster.
  // KRİTİK YARIŞ (düzeltildi): hesap ASENKRON hidrat olur → mount'ta currentUser.id
  // henüz yoksa DRAFT_KEY "anon" olur, kullanıcının uid'li taslağını KAÇIRIRDI ve deps=[]
  // olduğu için bir daha DENEMEZDİ (dönen kullanıcı taslağını kaybederdi). Artık DRAFT_KEY/
  // isAuthenticated değişince yeniden dener; banner'ı bir-kez göstermek için ref-guard var.
  const draftShownRef = useRef(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      let raw = await AsyncStorage.getItem(DRAFT_KEY);
      // ANON→USER MİGRASYONU: anonimken "Yayınla" deyip kayıt olan kullanıcı /create'e
      // dönünce, kendi anahtarında taslak yoksa anon-pending'i devral (emeği kaybolmasın).
      if (!raw && isAuthenticated) {
        const anon = await AsyncStorage.getItem(ANON_PENDING_KEY);
        // GÜVENLİK: anon-pending yalnız TAZE ise devral (kayıt akışı dakikalar sürer). Paylaşılan
        // cihazda saatler sonra giren BAŞKA kullanıcı, önceki anonun taslağını DEVRALMASIN.
        let fresh = false;
        if (anon) { try { const d = JSON.parse(anon) as DraftShape; fresh = !!d?.savedAt && Date.now() - d.savedAt < 30 * 60 * 1000; } catch { fresh = false; } }
        if (anon && fresh) {
          raw = anon;
          void AsyncStorage.setItem(DRAFT_KEY, anon);
        }
        if (anon) void AsyncStorage.removeItem(ANON_PENDING_KEY); // tek kullanımlık: her hâlükârda temizle
      }
      if (!alive) return;
      setDraftReady(true);
      if (!raw || draftShownRef.current) return; // banner'ı yalnız bir kez göster
      try {
        const d = JSON.parse(raw) as DraftShape;
        if (!d?.savedAt || Date.now() - d.savedAt > DRAFT_TTL_MS) { void AsyncStorage.removeItem(DRAFT_KEY); return; }
        if (Array.isArray(d.path) && (d.path.length || d.images?.length || String(d.values?.title || "").trim())) { draftShownRef.current = true; setPendingDraft(d); }
      } catch { void AsyncStorage.removeItem(DRAFT_KEY); }
    })().catch(() => { if (alive) setDraftReady(true); });
    return () => { alive = false; };
    // DRAFT_KEY (currentUser.id) / isAuthenticated hidrasyonunda yeniden dene.
  }, [DRAFT_KEY, isAuthenticated]);

  // Değişiklikleri cihaza yaz (debounce). Sadece kategori seçilip form başladıysa ve
  // ilk yükleme bittiyse — böylece boş/eski taslağın üzerine hemen yazılmaz.
  // Taslak nesnesini kur (hem debounce kaydı hem anonim-yayın kaydı kullanır — tek kaynak).
  const buildDraft = (): DraftShape => ({
    savedAt: Date.now(), step,
    path: path.map((p) => ({ key: p.key, label: p.label, slug: p.slug, formKey: p.formKey, image: p.image })),
    values, images, loc, visibility, currency, commissionType, commissionValue,
    bonusAmount, bonusQuota, partnershipMode, partnerNote, contactMethod, attributionWindow,
    // Eskiden kaydedilmiyorlardı: kademeli komisyon kurup ya da eksik kategori adı yazıp
    // sayfadan çıkan kullanıcı, taslağı geri yüklediğinde ikisini de sessizce kaybediyordu.
    tiers, customCategory, urgentDays,
    commissionCondition, partnerRegion, maxPartners,
    video: video && /^https?:\/\//i.test(video.url) ? video : null
  });

  useEffect(() => {
    // `published`: yayın sonrası ekranda taslak YENİDEN yazılmasın (eskiden yazılıyordu → /create'e dönünce
    // yayınlanmış ilan "yarım kalan ilan" diye geri geliyordu; videosu da canlı ilanla paylaşılmış olurdu).
    if (!draftReady || pendingDraft || publishing || published || draftClosed.current || (!path.length && !images.length && !video && !String(values.title || "").trim())) return;
    const draft = buildDraft();
    const h = setTimeout(() => { void AsyncStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); }, 700);
    return () => clearTimeout(h);
  }, [DRAFT_KEY, draftReady, pendingDraft, path, values, images, loc, visibility, currency, commissionType, commissionValue, bonusAmount, bonusQuota, partnershipMode, partnerNote, contactMethod, attributionWindow, tiers, customCategory, step, publishing, commissionCondition, partnerRegion, maxPartners, video, published]);

  const clearDraft = () => {
    // Silinen taslağın videosu başka hiçbir yere bağlı değil → depoda yetim kalmasın (formdaki videoysa dokunma).
    // Bir İLANA bağlı videoya ASLA dokunma: taslak yayınlandıktan sonra bellekte kalan kopyası aynı dosyayı gösterebilir.
    const orphan = pendingDraft?.video?.url;
    const inListing = !!orphan && listings.some((l) => l.adAssets?.includes(orphan));
    if (orphan && orphan !== video?.url && !inListing && currentUser?.id) void deleteListingVideo(orphan, currentUser.id);
    setPendingDraft(null);
    void AsyncStorage.removeItem(DRAFT_KEY);
  };

  const restoreDraft = () => {
    const d = pendingDraft;
    if (!d) return;
    const restored = resolveCategoryPath(categoryTree, d.path);
    // Geri-yüklenen değerlerin üzerine türetme yazmasın. Bayrak yalnız türetme etkisi GERÇEKTEN
    // çalışacaksa (tam + farklı yol) kurulur; yoksa takılı kalıp taslaktan SONRA seçilen ilk
    // kategorinin marka/model/ilan-tipi otomatik doldurmasını yutuyordu.
    skipNextDerive.current = isLeafCategoryPath(restored) && restored.map((p) => p.key).join("/") !== pathKey;
    lastLeafFormKey.current = isLeafCategoryPath(restored) ? resolveFormKey(restored) : "";
    setPath(restored);
    setValues(d.values ?? {});
    const draftImages = [...new Set(d.images ?? [])].filter((uri) => typeof uri === "string" && uri && !isListingVideoUrl(uri)).slice(0, MAX_PHOTOS);
    setImages(draftImages);
    // WEB: taslaktaki fotoğraflar blob: URL'dir ve sayfa yenilenince ÖLÜR. Eskiden ölü URL'ler boş
    // karelere dönüşüyor, "Yayınla" ise "Görsel yüklenemedi" ile çöküyordu. Okunamayanları ayıkla + söyle.
    if (Platform.OS === "web" && draftImages.some((uri) => uri.startsWith("blob:"))) {
      void Promise.all(draftImages.map((uri) => (uri.startsWith("blob:") ? fetch(uri).then((r) => r.ok, () => false) : Promise.resolve(true)))).then((alive) => {
        const dead = draftImages.filter((_, i) => !alive[i]);
        if (!dead.length) return;
        setImages((current) => current.filter((uri) => !dead.includes(uri)));
        setPhotoError(translateCopy("Taslaktaki fotoğraflar bu oturumda açılamadı. Lütfen fotoğrafları yeniden ekle; diğer bilgilerin korundu.", language));
      });
    }
    // Taslaktaki video yalnız yüklenmiş URL'dir; depoda hâlâ duruyorsa geri getir.
    const draftVideo = d.video && typeof d.video.url === "string" && /^https?:\/\//i.test(d.video.url) && isListingVideoUrl(d.video.url) ? d.video : null;
    setVideo(draftVideo);
    setVideoStatus("idle");
    // Alanı yeniden kur: içindeki yarım/başarısız yükleme "idle" durumuyla birlikte gerçekten bırakılır
    // (eski alan kapanınca süren yükleme kendi dosyasını siler).
    setVideoFieldKey((current) => current + 1);
    // Depoda duruyor mu? WEB VE NATIVE (eskiden yalnız web'de bakılıyordu → uygulamada silinmiş video
    // "eklendi" görünüp ölü bağlantıyla yayınlanıyordu). Sonuç gelene kadar yayın bekletilir.
    const checkToken = ++videoCheckToken.current;
    setVideoChecking(!!draftVideo);
    if (draftVideo) {
      void listingVideoExists(draftVideo.url).then((exists) => {
        if (videoCheckToken.current !== checkToken) return;
        setVideoChecking(false);
        if (exists !== false) return; // var ya da bilinemedi (çevrimdışı): dokunma
        setVideo((current) => (current?.url === draftVideo.url ? null : current));
        showToast(translateCopy("Taslaktaki video artık bulunamadı; istersen videoyu yeniden ekleyebilirsin.", language));
      });
    }
    setLoc(d.loc ?? {});
    if (d.visibility) setVisibility(d.visibility);
    if (d.currency) setCurrency(d.currency);
    if (d.commissionType) setCommissionType(d.commissionType);
    if (d.commissionValue) setCommissionValue(d.commissionValue);
    setBonusAmount(d.bonusAmount ?? "");
    setBonusQuota(d.bonusQuota ?? "");
    if (d.partnershipMode) setPartnershipMode(d.partnershipMode);
    if (d.attributionWindow) setAttributionWindow(String(d.attributionWindow));
    setPartnerNote(d.partnerNote ?? "");
    if (d.contactMethod) setContactMethod(d.contactMethod);
    if (Array.isArray(d.tiers)) setTiers(d.tiers);
    if (typeof d.customCategory === "string") setCustomCategory(d.customCategory);
    if (typeof d.urgentDays === "number") setUrgentDays(d.urgentDays);
    if (typeof d.commissionCondition === "string") setCommissionCondition(d.commissionCondition);
    if (typeof d.partnerRegion === "string") setPartnerRegion(d.partnerRegion);
    if (typeof d.maxPartners === "string") setMaxPartners(d.maxPartners);
    setStep(typeof d.step === "number" ? d.step : 1);
    setPendingDraft(null);
  };

  // Yükleme sırasında görsel ZATEN otomatik sıkıştırılıyor (lib/live-service compressImageBlob:
  // 1600px + kademeli kalite → 5 MB altına iner, bozmadan). Bu yüzden 5 MB'ta REDDETMEK gereksizdi
  // ve kullanıcı kaçırıyordu ("5 MB sınırını aştı" hatası). Sadece tarayıcıyı kilitleyecek
  // absürt dosyalar için üst sınır bırakıldı; arası otomatik optimize edilir.
  const MAX_BYTES = 32 * 1024 * 1024; // 32 MB (yalnız absürt dosya koruması)

  /** Seçilen görselleri (boyut sınırı + adet sınırı ile) listeye ekler. Galeri ve kamera ortak kullanır. */
  // WEB: SÜRÜKLE-BIRAK + PANODAN YAPIŞTIR. İkisi de yoktu; masaüstünde fotoğraf eklemenin
  // tek yolu dosya seçiciydi. Tek-sayfa düzende foto paneli hep görünür → web'de hep aktif.
  const [dragOver, setDragOver] = useState(false);
  useEffect(() => {
    // Tek sayfa düzen: fotoğraf paneli her zaman görünür → web'de sürükle-bırak/yapıştır hep aktif.
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const takeFiles = (files: FileList | null | undefined) => {
      const all = Array.from(files ?? ([] as unknown as FileList));
      const imgs = all.filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
      // Fotoğraf alanına bırakılan video sessizce yutulmasın: nereye ekleneceğini söyle.
      if (!imgs.length && all.some((f) => f.type.startsWith("video/"))) setPhotoError(translateCopy(LISTING_VIDEO_ENABLED ? "Videoyu fotoğrafların altındaki Video bölümünden ekleyebilirsin." : "Şu an yalnızca fotoğraf eklenebiliyor (JPG, PNG, WebP).", language));
      if (!imgs.length) return;
      addAssets(imgs.map((f) => ({ uri: URL.createObjectURL(f), fileSize: f.size })));
    };
    const onDragOver = (e: DragEvent) => { e.preventDefault(); setDragOver(true); };
    const onDragLeave = () => setDragOver(false);
    const onDrop = (e: DragEvent) => { e.preventDefault(); setDragOver(false); takeFiles(e.dataTransfer?.files); };
    const onPaste = (e: ClipboardEvent) => {
      // Metin yapıştırırken (URL kutusu) araya girme — yalnız görsel varsa devral.
      const files = e.clipboardData?.files;
      if (files && files.length) { e.preventDefault(); takeFiles(files); }
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images.length]);

  function addAssets(assets: Array<{ uri: string; fileSize?: number }>) {
    const tooBig = assets.some((a) => typeof a.fileSize === "number" && a.fileSize > MAX_BYTES);
    setPhotoError(tooBig ? translateCopy("Bazı görseller çok büyük (32 MB üzeri) ve eklenmedi. Diğerleri otomatik optimize edilir.", language) : null);
    const uris = assets
      .filter((a) => !(typeof a.fileSize === "number" && a.fileSize > MAX_BYTES))
      .map((a) => a.uri)
      .filter(Boolean);
    if (!uris.length) return;
    setImages((s) => {
      const next = [...new Set([...s, ...uris])].slice(0, MAX_PHOTOS);
      if (s.length + uris.length > MAX_PHOTOS) setPhotoError(translateCopy(`En fazla ${MAX_PHOTOS} görsel ekleyebilirsin. Fazlası eklenmedi.`, language));
      return next;
    });
  }

  async function pickPhotos(camera: boolean) {
    if (photoPickerLock.current || publishing) return;
    if (images.length >= MAX_PHOTOS) { setPhotoError(translateCopy("En fazla 5 fotoğraf ekleyebilirsin.", language)); return; }
    photoPickerLock.current = true;
    const token = ++photoPickerToken.current;
    setPickingPhotos(true);
    setPhotoError(null);
    // Kilidi yalnız onu ALAN çağrı bırakır (aşağıdaki "bayat kilit" kurtarmasından sonra geç dönen eski çağrı
    // yenisinin kilidini açmasın).
    const release = () => {
      if (photoPickerToken.current !== token) return;
      photoPickerLock.current = false;
      setPickingPhotos(false);
    };
    // WEB: dosya seçici iptal edilince bazı tarayıcılar "cancel" olayı göndermez → seçici sözü hiç çözülmez,
    // kilit sonsuza dek kalır (fotoğraf eklenemez, "İlanı Yayınla" sessizce çalışmazdı). Pencere odağı geri
    // gelince (seçici kapandı) kısa bir pay bırakıp kilidi aç; seçim yapıldıysa sonuç yine eklenir.
    let onFocus: (() => void) | null = null;
    if (Platform.OS === "web" && typeof window !== "undefined") {
      onFocus = () => { setTimeout(release, 1500); };
      window.addEventListener("focus", onFocus, { once: true });
    }
    try {
      const permission = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setPhotoError(translateCopy(camera ? "Kamera izni verilmedi. Ayarlardan izin verip tekrar dene." : "Galeri izni verilmedi. Ayarlardan izin verip tekrar dene.", language));
        return;
      }
      const result = camera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.85 })
        : await ImagePicker.launchImageLibraryAsync({ allowsMultipleSelection: true, mediaTypes: ["images"], quality: 0.85, selectionLimit: MAX_PHOTOS - images.length });
      if (!result.canceled) addAssets(result.assets.filter(asset => asset.type !== "video"));
    } catch {
      setPhotoError(translateCopy("Fotoğraf açılamadı. İzinlerini kontrol edip tekrar dene.", language));
    } finally {
      if (onFocus && typeof window !== "undefined") window.removeEventListener("focus", onFocus);
      release();
    }
  }
  async function pickFromGallery() { await pickPhotos(false); }
  async function captureFromCamera() { await pickPhotos(true); }

  // Yayınla'ya basınca eksik zorunlu alanları GÖSTER (kırmızı etiket) + ilk eksiğe kaydır.
  // Eskiden buton sessizce disabled'dı: kullanıcı uzun formda hangi alanın eksik olduğunu
  // arıyordu. showErrors true olunca DField'lar `invalid` ile kırmızı işaretlenir.
  const [showErrors, setShowErrors] = useState(false);

  /** İlk eksik alana kaydır (web). Native'de alanlar kırmızı işaretlenir. */
  function scrollToFirstMissing() {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const first = missingFields[0];
    if (!first) return;
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-field="${first.key}"]`) as HTMLElement | null;
      el?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    });
  }

  /** Yayın-öncesi zorunlu-alan kapısı (tek-sayfa): eksik ZORUNLU alan varsa kırmızı
   *  işaretle + ilk eksiğe kaydır, aksi halde geç. Konum/foto/komisyon publish()
   *  içinde ayrıca (setError banner ile) doğrulanır — bu yalnız şema alanlarını işaretler. */
  function guardRequiredFields(): boolean {
    if (missingFields.length === 0) return true;
    setShowErrors(true);
    scrollToFirstMissing();
    return false;
  }

  // ── SATIR-İÇİ DOĞRULAMA (komisyon / kademe / bonus / ortak sayısı) ──────────────────
  // Eskiden bu değerler yayın anında SESSİZCE kırpılıyor ya da atılıyordu (ör. bonus tutarı
  // girilip kontenjan boşsa bonus kayboluyor, "12,5" kademe oranı 0 sayılıp siliniyordu).
  const commissionIssue = partnershipMode === "none" ? "" :
    listingCommissionError(commissionType, commissionRaw) ||
    (commissionType === "fixed" && priceNum > 0 && commissionNum > priceNum ? "Sabit komisyon ilan fiyatından yüksek olamaz." : "");
  const maxPartnersIssue = partnershipMode !== "none" && maxPartners.trim() !== "" && (!/^\d+$/.test(maxPartners.trim()) || !Number.isSafeInteger(Number(maxPartners)) || Number(maxPartners) < 1)
    ? "Ortak sayısı en az 1 olan bir tam sayı olmalı." : "";
  const tierIssue = partnershipMode !== "none" && commissionType === "rate" && tiers.some((tr) => {
    if (!tr.rate.trim() && !tr.minSales.trim()) return false;
    const rate = parseListingRate(tr.rate);
    return !(rate > 0 && rate <= 90) || !/^\d+$/.test(tr.minSales.trim());
  }) ? "Kademelerde satış adedini tam sayı, oranı 1–90 arasında gir (ör. 5 satıştan sonra %12,5)." : "";
  const bonusIssue = partnershipMode === "none" || (!bonusAmount.trim() && !bonusQuota.trim()) ? "" :
    !(parseListingMoney(bonusAmount) > 0) ? "Bonus için geçerli bir tutar gir (ör. 500) ya da iki alanı da boş bırak." :
    !/^\d+$/.test(bonusQuota.trim()) || Number(bonusQuota) < 1 ? "Bonus kontenjanını gir: kaç satışa kadar geçerli (en az 1)." : "";

  /** Yayına engel olan HER ŞEY, sayfadaki sırayla. "İlanı Yayınla"ya basınca özet + ilk eksiğe odak. */
  const formIssues: Array<{ key: string; message: string }> = [];
  if (!images.length) formIssues.push({ key: "photos", message: "En az bir fotoğraf ekle." });
  if (!schema) {
    formIssues.push({ key: "category", message: path.length ? "Kategoride bir alt seviye daha seç." : "İlanın için bir kategori seç." });
  } else {
    const titleValue = String(values.title ?? "");
    const titleError = validateListingTitle(titleValue).error;
    if (titleError) formIssues.push({ key: "title", message: titleValue.trim() ? titleError : "İlan başlığını yaz." });
    // Alan adı (şema verisi) aynen kalır; sabit kısım sözlükten çevrilir — Türkçede çıktı birebir aynıdır.
    for (const f of missingFields) if (f.key !== "title") formIssues.push({ key: f.key, message: `${f.label} ${translateCopy("alanını doldur.", language)}` });
    for (const f of schema.fields) {
      if (f.type !== "number") continue;
      const text = typeof values[f.key] === "string" ? String(values[f.key]).trim() : "";
      if (!text) continue;
      if (f.key === priceKey) {
        const parsed = parseListingMoney(text);
        if (!Number.isFinite(parsed)) formIssues.push({ key: f.key, message: LISTING_MONEY_ERROR });
        else if (parsed > LIMITS.price.max) formIssues.push({ key: f.key, message: "Fiyat çok yüksek görünüyor." });
      } else if (!/^[\d.,\s]+$/.test(text)) formIssues.push({ key: f.key, message: `${f.label}: ${translateCopy("yalnızca rakam gir.", language)}` });
    }
    const descriptionText = String(values.description ?? "").trim();
    if (descriptionText && descriptionText.length < LIMITS.description.min) formIssues.push({ key: "description", message: `Açıklama en az ${LIMITS.description.min} karakter olmalı.` });
    const locationIssue = validateListingLocation(loc);
    if (locationIssue) formIssues.push({ key: "location", message: locationIssue });
    if (commissionIssue) formIssues.push({ key: "commission", message: commissionIssue });
    if (tierIssue) formIssues.push({ key: "tiers", message: tierIssue });
    if (bonusIssue) formIssues.push({ key: "bonus", message: bonusIssue });
    if (maxPartnersIssue) formIssues.push({ key: "maxPartners", message: maxPartnersIssue });
  }
  if (videoStatus === "uploading") formIssues.push({ key: "video", message: "Video yükleniyor; yükleme bitince yayınlayabilirsin." });
  if (videoStatus === "error") formIssues.push({ key: "video", message: "Video yüklenemedi: tekrar dene ya da videosuz devam et." });
  if (videoChecking && videoStatus === "idle") formIssues.push({ key: "video", message: "Taslaktaki video kontrol ediliyor; birkaç saniye sonra tekrar dene." });
  const blockingIssues = formIssues.length;
  if (!acceptedLegal) formIssues.push({ key: "legal", message: "Yayınlamak için aracı platform koşullarını onayla." });
  const issueFor = (key: string) => formIssues.find((issue) => issue.key === key)?.message ?? "";

  /** Alanı görünür yap ve odakla (web). Native'de alanlar kırmızı işaretlenir. */
  function focusIssue(key: string) {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-field="${key}"]`) as HTMLElement | null;
      if (!el) return;
      el.scrollIntoView?.({ block: "center", behavior: "smooth" });
      const target = el.querySelector('input:not([type="file"]), textarea, [role="button"], [role="checkbox"], [role="switch"]') as HTMLElement | null;
      try { target?.focus?.({ preventScroll: true }); } catch { /* odak desteklenmiyor */ }
    });
  }

  /** "İlanı Yayınla": eksik varsa hepsini işaretle + özetle + ilk eksiğe git; yoksa yayınla. */
  function attemptPublish() {
    if (publishing || publishOperation.current) return;
    if (formIssues.length) {
      setShowErrors(true);
      if (!acceptedLegal) setShowLegalError(true);
      setError(null);
      focusIssue(formIssues[0].key);
      return;
    }
    void publish();
  }

  async function publish(asDraft = false) {
    if (publishOperation.current) return;
    if (categoryBlocked) { setError(translateCopy("Bu kategoride zaten ilanınız var. Aynı kategoride yeni ilan veremezsiniz; mevcut ilanınızı düzenleyebilirsiniz.", language)); return; }
    // Fotoğraf seçici kilidi yayını SESSİZCE yutmasın. Web'de dosya seçici açıkken sayfaya tıklanamaz; buraya
    // gelindiyse seçici kapanmıştır ve kilit bayattır ("cancel" olayı göndermeyen tarayıcı) → bırak, devam et.
    // Native'de seçim gerçekten sürüyor olabilir → nedenini söyle.
    if (photoPickerLock.current) {
      if (Platform.OS !== "web") { setError(translateCopy("Fotoğraf seçimi sürüyor; seçim bitince tekrar dene.", language)); return; }
      photoPickerToken.current += 1;
      photoPickerLock.current = false;
      setPickingPhotos(false);
    }
    // Video: yükleme sürerken yayınlama; başarısız videoyu SESSİZCE düşürme (kullanıcı karar verir).
    if (videoStatus === "uploading") { setError(translateCopy("Video yükleniyor; yükleme bitince tekrar dene.", language)); focusIssue("video"); return; }
    if (videoStatus === "error") { setError(translateCopy("Video yüklenemedi. Video bölümünden \"Tekrar dene\" ya da \"Videosuz devam et\" seçeneğini kullan.", language)); focusIssue("video"); return; }
    if (videoChecking) { setError(translateCopy("Taslaktaki video kontrol ediliyor; birkaç saniye sonra tekrar dene.", language)); focusIssue("video"); return; }
    if (!schema) {
      // Eskiden sessizce return ediyordu: "Yayınla" tıklanıyor, hiçbir şey olmuyordu.
      setError(translateCopy("Kategori formu yüklenemedi. Kategoriyi tekrar seç.", language));
      return;
    }
    setError(null);
    setNotice(null);

    // Bot tuzağı: gizli alan doluysa sessizce reddet (kullanıcıya başarı gibi göster, kayıt oluşturma).
    if (honeypot.trim()) {
      router.replace("/(tabs)/seller");
      return;
    }

    const title = String(values.title ?? leafLabel);
    const description = String(values.description ?? "").trim();
    const descRequired = schema.fields.some((f) => f.key === "description" && f.required);

    // Fiyat alanı her şemada "price" anahtarıyla gelmez: kimi form gecelik/kişi-başı/
    // başlangıç fiyatı gibi farklı bir anahtar kullanır. Etkin fiyatı şemadan türetiriz;
    // aksi halde günlük kiralık, tur/etkinlik, talep gibi kategoriler hiç yayınlanamıyordu.
    const priceField = schema.fields.find((f) => f.key === priceKey);
    const priceRaw = values[priceKey];
    const priceFilled = priceRaw != null && String(priceRaw).trim().length > 0;
    // Şemada fiyat alanı YOKSA fiyat opsiyoneldir (ör. İş İlanları). Aksi hâlde
    // fiyatsız kategori hiç yayınlanamıyordu (validateListing daima fiyat ister).
    const priceRequired = priceField ? !!priceField.required : false;

    // Merkezi doğrulama (başlık/açıklama/fiyat). Fiyat TR formatıyla ("1.500.000") ayrıştırılır.
    const v = validateListing({ title, description, price: String(priceRaw ?? "") });
    const errs = v.errors.filter((e) => {
      if (e.field === "description" && !descRequired && !description) return false;
      // Fiyat şemada opsiyonel (hayvan/hizmet/ders vb.) ve boşsa: fiyat=0 kabul, hatayı düşür.
      if (e.field === "price" && !priceRequired && !priceFilled) return false;
      return true;
    });
    if (errs.length) {
      setError(translateCopy(errs[0].message, language));
      return;
    }
    // Savunmacı yayın-anı kontrolü: adım-navigasyonu atlansa/draft bozulsa bile
    // eksik foto/konum/komisyonlu ilan yayınlanmasın (canNext'e ek güvenlik).
    if (images.length === 0) { setError(translateCopy("En az bir fotoğraf ekle.", language)); return; }
    const locationError = validateListingLocation(loc);
    if (locationError) { setError(translateCopy(locationError, language)); return; }
    const commissionError = partnershipMode !== "none" ? listingCommissionError(commissionType, commissionRaw, maxPartners) || commissionIssue || tierIssue || bonusIssue : "";
    if (commissionError) { setError(translateCopy(commissionError, language)); return; }

    // ANONİM YAYIN: form GEÇERLİ ama giriş yok → taslağı anon-pending'e kaydet + Kayıt'a
    // yönlendir (dönüşte /create'e döner, taslak migrasyonla korunur). Emeğini harcamış
    // kullanıcıyı EN YÜKSEK motivasyon anında kayda alırız — kayıt duvarını başa değil sona koy.
    publishOperation.current = true;
    setPublishing(true);
    try {
      if (!isAuthenticated) {
        try { await AsyncStorage.setItem(ANON_PENDING_KEY, JSON.stringify(buildDraft())); }
        catch {
          setError(translateCopy("Taslak cihazına kaydedilemedi. Bilgilerin formda duruyor; girişe geçmeden önce tekrar dene.", language));
          return;
        }
        setNotice(translateCopy("İlanını yayınlamak için ücretsiz hesabını oluştur — bilgilerin korunuyor.", language));
        router.push("/auth?redirect=/create&mode=register");
        return;
      }

      // Hız sınırı (spam/bot ilan yağmurunu engeller).
      const rl = await rateLimit("listing_create");
      if (!rl.allowed) {
        setError(translateCopy(rl.reason ?? "Çok sık denediniz, lütfen sonra tekrar deneyin.", language));
        return;
      }

      // Yasaklı/şüpheli içerik taraması (kelime) + hassas kategori kontrolü.
      const kwVerdict = await moderateListingText(title, description);
      if (kwVerdict === "block") {
        setError(MODERATION_MESSAGES.block);
        return;
      }
      const catVerdict = categoryRisk(path.map((p) => p.label).concat(leafLabel));
      let verdict = kwVerdict === "review" || catVerdict === "review" ? "review" : "none";
      let statusOverride: "pending_review" | "draft" | undefined = verdict === "review" ? "pending_review" : undefined;
      // TASLAK: yayınlanmaz/herkese görünmez → moderasyon/inceleme aktive edildiğinde yapılır.
      if (asDraft) { verdict = "none"; statusOverride = "draft"; }

      // "Diğer" seçildiyse → kategori EKSİK demektir: kullanıcının yazdığı kategori adını
      // TAM YOL ile birlikte admin ÖNERİ HAVUZUNA düşür (category_suggestions).
      // Böylece eksik kategoriler görünür olur ve ağaca eklenir.
      if (isDigerPath) {
        const yol = path.map((p) => p.label).join(" › ");
        const istenen = customCategory.trim();
        addCategorySuggestion({
          suggestedPath: istenen ? `${yol} → ${istenen}` : `${yol} → (belirtilmedi: ${title || "Yeni ürün"})`,
          note: istenen
            ? `Kullanıcı "Diğer"i seçip eksik kategoriyi yazdı. İlan: ${title || "-"}`
            : `Kullanıcı "Diğer"i seçti (kategori adı yazmadı). İlan: ${title || "-"} — ${description.slice(0, 60)}`
        });
      }
      void addLocationSuggestion; // konum önerisi 'Mahallemi bulamadım' akışına bağlı (canlıda mahalle listesi gelince)
      const price = v.clean.price;
      const tags = [path[0]?.label, leafLabel, String(values.brand ?? ""), String(values.condition ?? "")].map((t) => String(t).trim()).filter(Boolean).slice(0, 8);
      const detailLines = schema.fields
        .filter((f) => f.key !== "title" && f.key !== "description" && f.key !== "price" && values[f.key] !== undefined && String(values[f.key]).trim() && typeof values[f.key] !== "boolean")
        .map((f) => `${f.label}: ${values[f.key]}${f.suffix ? " " + f.suffix : ""}`);
      const boolLines = schema.fields.filter((f) => f.type === "bool" && values[f.key] === true).map((f) => `${f.label}: Evet`);

      // Yapısal özellikler: form değerlerini (m², oda, imar, tapu…) filtrelenebilir
      // biçimde sakla. title/description/price zaten üst-seviye kolonlarda tutulur.
      const attributes: Record<string, string | number | boolean | string[]> = {};
      for (const f of schema.fields) {
        if (f.key === "title" || f.key === "description" || f.key === "price") continue;
        const raw = values[f.key];
        if (raw === undefined || raw === null || (typeof raw === "string" && !raw.trim())) continue;
        if (Array.isArray(raw)) { if (raw.length) attributes[f.key] = raw; continue; }
        if (typeof raw === "boolean") { if (raw) attributes[f.key] = true; continue; }
        // Sayısal alanlar TR biçimiyle girilir ("150.000"); parseTrPrice binlik
        // ayıracını doğru çözer. Number("150.000") → 150 (km/m² veri bozulması).
        attributes[f.key] = f.type === "number" ? parseTrPrice(String(raw)) : String(raw);
      }
      // Kategori bağlamı da sakla (alt-kategori filtresi, rozetler ve DÜZENLEME
      // ekranının form şemasını çözebilmesi için).
      // TEK kaynak: _root/_leaf/_formKey + benzersiz _path (kökten yaprağa slug'lar). Aynı yaprak
      // etiketi aynı kök + aynı form altında tekrar ettiği için (Satılık, Diğer, model adları)
      // ilk üçü ilanın dalını tek başına belirleyemiyordu → ilan başka dalda görünüyordu.
      Object.assign(attributes, categoryPathAttributes(path));
      // ACİL SATIŞ: seçili gün kadar ileri ISO damgası — kart/detay bunu okuyup "🔥 Acil" gösterir.
      if (urgentDays > 0) attributes._urgentUntil = new Date(Date.now() + urgentDays * 86400000).toISOString();
      // ORTAKLIK (mockup) ek alanları — yalnız ortaklık açıkken yaz (DB migrasyonsuz; attributes zaten public feed'de).
      if (partnershipMode !== "none") {
        if (commissionCondition) attributes._commissionCondition = commissionCondition;
        if (partnerRegion && partnerRegion !== "Tüm Türkiye") attributes._partnerRegion = partnerRegion;
        const mp = Math.floor(Number(maxPartners) || 0);
        if (mp > 0) attributes._maxPartners = mp;
      }

      // Görselleri Supabase storage'a yükle (web'de otomatik ölçekleme+sıkıştırma).
      // Yerel URI'ler public URL'e döner, böylece herkes görebilir.
      const pickedImages = images.slice(0, MAX_PHOTOS);
      const uploadedImages = currentUser?.id
        ? await Promise.all(pickedImages.map((uri) => uploadListingImage(uri, currentUser.id)))
        : pickedImages;
      const cover = uploadedImages[0] || coverImage;

      // Shopify-tarzı otomatik doldurma: açıklama boşsa doldurulur, paylaşım
      // metinleri (Instagram/WhatsApp/TikTok) her ilan için otomatik üretilir,
      // argüman/etiket zayıfsa zenginleştirilir. Uydurma ürün özelliği yok —
      // yalnızca başlık/kategori/fiyat/komisyondan düzenlenebilir taslak.
      const auto = autoFillListing({
        title: v.clean.title || leafLabel,
        category: leafLabel || path[0]?.label || "Genel",
        price,
        commission: commissionNum || 0,
        currency
      });

      // Çok sinyalli risk-puanı (fiyat anomalisi, mükerrer, iletişim spam'i, gerçek
      // dışı komisyon…): YÜKSEK risk otomatik admin incelemesine (pending_review) düşer.
      const riskDraft = {
        id: "draft", ownerId: currentUser?.id ?? "", title: v.clean.title || leafLabel,
        description: description || auto.description, salesPitch: detailLines, price,
        category: leafLabel || path[0]?.label || "Genel", commissionType, commissionValue: commissionNum || 0,
        adAssets: uploadedImages.slice(1), status: "active"
      } as unknown as Listing;
      const risk = computeListingRisk(riskDraft, listings, currentUser);
      if (!asDraft && risk.level === "high" && !statusOverride) { verdict = "review"; statusOverride = "pending_review"; }

      const created = await createListing({
        title: v.clean.title || leafLabel,
        description: description ? v.clean.description : auto.description,
        salesPitch: detailLines.slice(0, 4).length ? detailLines.slice(0, 4) : auto.salesPitch,
        shareTemplates: auto.shareTemplates,
        // SÖZLEŞME: ek fotoğraflar + (varsa) TEK video EN SONDA. Kapak (`image`) her zaman fotoğraftır.
        adAssets: withListingVideo(uploadedImages.slice(1), video?.url),
        tags: tags.length ? tags : auto.tags,
        price,
        currency,
        commissionType,
        // NORMAL İLAN (partnershipMode="none"): komisyon/tier/bonus SIFIRLANIR — aksi halde
        // toggle "15"i sıfırlamadığından kart/panel/önizlemede hayalet "%15 komisyon" görünüyordu.
        commissionValue: partnershipMode === "none" ? 0 : commissionNum || 0,
        commissionTiers: partnershipMode !== "none" && commissionType === "rate"
          ? tiers.map((tr) => ({ minSales: Math.max(0, Math.floor(Number(tr.minSales) || 0)), rate: Math.max(0, Math.min(90, parseListingRate(tr.rate) || 0)) })).filter((tr) => tr.rate > 0).sort((a, b) => a.minSales - b.minSales)
          : undefined,
        bonusAmount: partnershipMode !== "none" && bonusNum > 0 && Number(bonusQuota) > 0 ? bonusNum : undefined,
        bonusQuota: partnershipMode !== "none" && bonusNum > 0 && Number(bonusQuota) > 0 ? Number(bonusQuota) : undefined,
        partnershipMode,
        attributes,
        category: leafLabel || path[0]?.label || "Genel",
        location: formatLocation(loc, visibility) || getProvince(loc.provinceId)?.name || "Türkiye",
        provinceId: loc.provinceId,
        districtId: loc.districtId,
        neighborhoodId: loc.neighborhoodId,
        addressVisibility: visibility,
        locationNote: loc.neighborhood?.trim() || undefined,
        image: cover,
        stockCount: Math.max(1, Math.floor(parseTrPrice(String(values.stock ?? "")) || 1)),
        // Varsayılan 4 idi → 1–3.9 puanlı ortakları engelliyordu (soğuk-başlangıçta
        // ortak arzını kısıyordu). 0 = herkes ortak olabilir; satıcı isterse sonradan yükseltir.
        minPartnerRating: 0,
        commissionDueDays: 3,
        returnWindowDays: 7,
        attributionWindowDays: Number(attributionWindow) || 30,
        partnerRules: [...boolLines, partnerNote.trim()].filter(Boolean).length ? [...boolLines, partnerNote.trim()].filter(Boolean) : ["Komisyon sadece onaylı satış kaydında oluşur."],
        deliveryNote: "Teslimat ve ödeme satıcıyla alıcı arasında netleştirilir; OrtakSat para tutmaz.",
        contactMethod
      }, statusOverride);

      // İlan oluşturuldu → yarım-kalan taslağı sil (tekrar "devam et?" çıkmasın).
      draftClosed.current = true;
      void AsyncStorage.removeItem(DRAFT_KEY).catch(() => { /* Publication already succeeded; local cleanup must not turn it into a failure. */ });
      // Bellekteki "kayıtlı taslak" da kapanır. Eskiden kalıyordu: "Yeni İlan Ver" sonrası "Vazgeç / taslağı sil"
      // az önce yayınlanan ilanın videosunu depodan siliyor, "Taslağa devam et" ise aynı dosyayı ikinci bir
      // ilana bağlıyordu. Ayrı (devam edilmemiş) bir taslağın videosu varsa sahipsiz temizliği toplar.
      setPendingDraft(null);
      // Video artık ilana ait: formdan düş (depodan SİLME).
      setVideo(null);
      setVideoStatus("idle");

      // BAŞARI EKRANI: eskiden kullanıcı doğrudan panele atılıyordu ve elinde HİÇBİR ŞEY
      // kalmıyordu. Paylaşım metinleri yayından ÖNCE gösteriliyordu — yani içlerinde gerçek
      // ilan linki OLAMIYORDU (ilan henüz yoktu). Oysa platformun trafiği tam da satıcının
      // bu linki paylaşmasından geliyor. Artık gerçek link + paylaş + ortak daveti veriyoruz.
      // Meta Pixel: ilan yayınlandı (arz-tarafı dönüşümü). fbq yoksa sessiz no-op.
      metaTrack("SubmitApplication", {
        content_name: title || leafLabel,
        content_category: leafLabel || path[0]?.label || "Genel",
        value: priceNum || 0,
        currency
      });
      // TASLAK: yayın/paylaşım ekranı yerine Satıcı paneline git — taslak orada "Aktifleştir" ile yayınlanır.
      if (asDraft) {
        setPublishing(false);
        router.replace("/(tabs)/seller");
        return;
      }
      setPublished({ listing: created, review: created.status === "pending_review" });
      setPublishing(false);
      return;
    } catch (e) {
      // Eskiden yalnız finally vardı: uploadListingImage/createListing çökerse buton
      // dönmeyi bırakıyor ama HİÇBİR mesaj çıkmıyordu — kullanıcı ilanın neden
      // görünmediğini anlamıyordu (sessiz kayıp).
      console.warn("İlan yayınlanamadı", e);
      setError(
        // Sunucu kuralı reddi (ilan sınırı, aynı ilan tekrar, hız sınırı, yasaklı içerik): nedeni aynen göster.
        // 22023 = alan kuralı (başlıkta telefon, açıklama uzunluğu); fotoğraf hatası (HEIC / fotoğraf değil) da aynen.
        (["P0001", "22023"].includes(String((e as { code?: string })?.code)) || /^Bu (fotoğraf|dosya)/.test(String((e as Error)?.message))) && (e as Error).message
          ? translateCopy((e as Error).message, language)
          : (e as Error)?.message?.includes("Network")
          ? translateCopy("Bağlantı koptu. İlanın taslakta duruyor — internetin gelince tekrar dene.", language)
          : translateCopy("İlan yayınlanamadı. Taslağın korundu, tekrar deneyebilirsin.", language)
      );
    } finally {
      publishOperation.current = false;
      setPublishing(false);
    }
  }

  // ── YAYIN SONRASI ───────────────────────────────────────────────────────────
  function resetForNew() {
    lastLeafFormKey.current = "";
    draftClosed.current = false;
    videoCheckToken.current += 1;
    setPublished(null); setStep(0); setPath([]); setValues({}); setImages([]);
    setVideo(null); setVideoStatus("idle"); setVideoChecking(false); setPhotoError(null); setShowErrors(false);
    setLoc({}); setTiers([]); setCustomCategory(""); setError(null); setNotice(null);
  }

  if (isMobileApp && published) {
    const l = published.listing;
    return <MobileScreen title={published.review ? "İlan incelemeye gönderildi" : "İlanın hazır"}>
      <MobileCard><Text style={{ fontSize: 22, fontWeight: "800", color: colors.primaryDark }}>{displayListingTitle(l.title)}</Text><Text style={{ color: colors.muted, lineHeight: 21 }}>{published.review ? "İlanın kontrol edildikten sonra yayınlanacak. Durumunu İlanlarım bölümünden takip edebilirsin." : "İlanın oluşturuldu. Paylaşabilir ve İlanlarım bölümünden yönetebilirsin."}</Text></MobileCard>
      <MobileButton onPress={() => router.push(`/listing/${l.id}` as never)}>İlanı Gör</MobileButton><View style={{ height: 10 }} /><MobileButton secondary onPress={() => void shareOrCopy({ title: l.title, url: productUrl(l), message: listingShareTemplates(l, productUrl(l)).whatsapp })}>İlanı Paylaş</MobileButton><View style={{ height: 10 }} /><MobileButton secondary onPress={resetForNew}>Yeni İlan Ver</MobileButton>
    </MobileScreen>;
  }
  if (isMobileApp) return <MobileCreateFlow duplicateTitle={duplicateTitle} picking={pickingPhotos} currency={currency} path={path} onPath={changePath} schema={schema} values={values} onValue={setV} images={images} onImages={setImages} video={video} onVideo={setVideo} videoStatus={videoStatus} onVideoStatus={setVideoStatus} videoUserId={currentUser?.id} canUploadVideo={canUploadVideo} videoKeepUrl={pendingDraft?.video?.url} videoFieldKey={videoFieldKey} videoChecking={videoChecking} onGallery={() => void pickFromGallery()} onCamera={() => void captureFromCamera()} loc={loc} onLocation={setLoc} visibility={visibility} onVisibility={setVisibility} commissionType={commissionType} onCommissionType={setCommissionType} commissionValue={commissionValue} onCommission={setCommissionValue} partnershipMode={partnershipMode} onPartnership={setPartnershipMode} maxPartners={maxPartners} onMaxPartners={setMaxPartners} contactMethod={contactMethod} onContact={setContactMethod} acceptedLegal={acceptedLegal} onLegal={setAcceptedLegal} publishing={publishing} error={error || photoError} onPublish={() => { if (guardRequiredFields()) void publish(); }} hasDraft={!!pendingDraft} onRestore={restoreDraft} onClearDraft={clearDraft} onSaveDraft={() => { const draft = buildDraft(); void AsyncStorage.setItem(DRAFT_KEY, JSON.stringify(draft)).then(() => { setPendingDraft(draft); showToast("Taslak cihazına kaydedildi."); }).catch(() => showToast("Taslak kaydedilemedi.")); }} />;

  if (published) {
    const l = published.listing;
    const link = productUrl(l);
    const invite = partnerInviteUrl(l);
    const wa = listingShareTemplates(l, link).whatsapp;
    const partnerable = l.partnershipMode !== "none"; // normal ilanda ortak-odaklı UI gösterme
    const copy = async (text: string) => {
      try { await Clipboard.setStringAsync(text); setShareCopied(true); setTimeout(() => setShareCopied(false), 1800); } catch { /* pano yok */ }
    };
    return (
      <View style={{ gap: 14 }}>
        <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: published.review ? colors.gold : colors.success, borderRadius: 18, borderWidth: 1, gap: 10, padding: 22 }}>
          <Mascot name={published.review ? "thinking" : "success"} size={92} />
          <Text style={{ color: colors.ink, fontSize: 20, fontWeight: "900", textAlign: "center" }}>
            {published.review ? translateCopy("İlanın incelemeye alındı", language) : translateCopy("İlanın yayında! 🎉", language)}
          </Text>
          <Text style={{ color: colors.muted, fontSize: 13.5, fontWeight: "600", lineHeight: 20, maxWidth: 520, textAlign: "center" }}>
            {published.review
              ? translateCopy("Kısa bir kontrolden sonra yayına alınacak. Onaylanınca haber vereceğiz.", language)
              : partnerable
                ? translateCopy("İlanı gören ortaklar senin için satabilir; ürünü kendi yöntemleriyle tanıtır, satışta komisyonu sen belirlersin. Ürünü sen de paylaşabilirsin.", language)
                : translateCopy("İlanın yayında. Alıcılar ürününü görüp seninle iletişime geçebilir; ürünü istediğin yerde paylaşabilirsin.", language)}
          </Text>
        </View>

        {/* NEREDE YAYINLANDI — ilanın düştüğü yerler tek tek ve dokunulabilir: kategori (tam yol), Keşfet, mağaza.
            Eskiden "yayında" deniyor ama nerede göründüğü söylenmiyordu; satıcı ilanını arayıp bulamayınca
            yanlış kategoriye düştüğünü sanıyordu. */}
        <View testID="publish-placement" style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 8, padding: 16 }}>
          <Text style={{ color: colors.ink, fontSize: 15, fontWeight: "900" }}>
            {translateCopy(published.review ? "Onaylanınca nerede yayınlanacak" : "İlanın nerede görünüyor", language)}
          </Text>
          {([
            { icon: "shape-outline", title: path.length ? path.map((n) => n.label).join(" › ") : l.category, note: translateCopy("Kategori sayfası", language), href: path.length ? `/kategori/${path[path.length - 1].slug}` : undefined },
            { icon: "compass-outline", title: translateCopy("Ana sayfa ve Keşfet", language), note: translateCopy("Yeni ilanlar arasında, arama sonuçlarında", language), href: "/explore" },
            { icon: "storefront-outline", title: translateCopy("Mağazan", language), note: translateCopy("En başta; sırayı İlanlarım › Mağaza Sırası ile değiştirebilirsin", language), href: `/store/${l.ownerId}` }
          ] as { icon: "shape-outline" | "compass-outline" | "storefront-outline"; title: string; note: string; href?: string }[]).map((place) => (
            <Pressable key={place.icon} accessibilityRole={place.href && !published.review ? "link" : undefined} disabled={!place.href || published.review} onPress={() => place.href && router.push(place.href as never)}
              style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 10, opacity: pressed ? 0.8 : 1, paddingHorizontal: 12, paddingVertical: 10 })}>
              <MaterialCommunityIcons name={place.icon} size={19} color={colors.primaryDark} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={2} style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{place.title}</Text>
                <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600" }}>{place.note}</Text>
              </View>
              {place.href && !published.review ? <MaterialCommunityIcons name="chevron-right" size={18} color={colors.muted} /> : null}
            </Pressable>
          ))}
        </View>

        {/* GERÇEK İLAN LİNKİ — eskiden yayından sonra kullanıcıya hiçbir link verilmiyordu. */}
        <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 10, padding: 16 }}>
          <Text style={{ color: colors.ink, fontSize: 15, fontWeight: "900" }}>{translateCopy("İlan linkin", language)}</Text>
          <View style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 10, borderWidth: 1, padding: 11 }}>
            <Text selectable numberOfLines={1} style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "700" }}>{link}</Text>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Pressable accessibilityRole="button" testID="publish-share" onPress={() => void shareOrCopy({ title: l.title, message: wa, url: link })}
              style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.primary, borderRadius: 10, flexDirection: "row", gap: 6, opacity: pressed ? 0.85 : 1, paddingHorizontal: 16, paddingVertical: 11 })}>
              <MaterialCommunityIcons name="share-variant" size={16} color="#FFFFFF" />
              <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "900" }}>{translateCopy("Paylaş", language)}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" testID="publish-copy-link" onPress={() => void copy(link)}
              style={({ pressed }) => ({ alignItems: "center", borderColor: colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 6, opacity: pressed ? 0.85 : 1, paddingHorizontal: 16, paddingVertical: 11 })}>
              <MaterialCommunityIcons name="content-copy" size={16} color={colors.muted} />
              <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "800" }}>{translateCopy("Linki kopyala", language)}</Text>
            </Pressable>
            {partnerable && l.partnershipMode === "invite" ? (
            <Pressable accessibilityRole="button" testID="publish-invite" onPress={() => void copy(invite)}
              style={({ pressed }) => ({ alignItems: "center", borderColor: colors.primary, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 6, opacity: pressed ? 0.85 : 1, paddingHorizontal: 16, paddingVertical: 11 })}>
              <MaterialCommunityIcons name="account-plus-outline" size={16} color={colors.primaryDark} />
              <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "800" }}>{translateCopy("Ortak davet linki", language)}</Text>
            </Pressable>
            ) : null}
          </View>
          {shareCopied ? <Text style={{ color: colors.success, fontSize: 12, fontWeight: "800" }}>{translateCopy("Kopyalandı", language)}</Text> : null}
          {partnerable && l.partnershipMode === "invite" ? (
          <Text style={{ color: colors.subtle, fontSize: 11.5, fontWeight: "600", lineHeight: 16 }}>
            {translateCopy("Sadece davetle: bu davet linkiyle gelen kişi ön-onaylı ortağın olur.", language)}
          </Text>
          ) : null}
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Pressable accessibilityRole="button" testID="publish-view" onPress={() => router.push({ pathname: "/listing/[id]", params: { id: l.id } })}
            style={({ pressed }) => ({ alignItems: "center", borderColor: colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 6, opacity: pressed ? 0.85 : 1, paddingHorizontal: 16, paddingVertical: 11 })}>
            <MaterialCommunityIcons name="eye-outline" size={16} color={colors.ink} />
            <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy("İlanı gör", language)}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={resetForNew}
            style={({ pressed }) => ({ alignItems: "center", borderColor: colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 6, opacity: pressed ? 0.85 : 1, paddingHorizontal: 16, paddingVertical: 11 })}>
            <MaterialCommunityIcons name="plus" size={16} color={colors.ink} />
            <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy("Yeni ilan ver", language)}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.replace("/(tabs)/seller")}
            style={({ pressed }) => ({ alignItems: "center", opacity: pressed ? 0.7 : 1, paddingHorizontal: 10, paddingVertical: 11 })}>
            <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "800" }}>{translateCopy("İlanlarıma git", language)}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // Tek sayfa akış: üstteki "Geri" her zaman önceki sayfaya döner (adım navigasyonu yok).
  const goBack = () => {
    if (router.canGoBack()) router.back(); else router.replace("/(tabs)");
  };

  return (
    <View style={{ gap: 18 }}>
      {/* Üstte her zaman görünür geri butonu — önceki sayfaya / önceki adıma. */}
      <Pressable
        onPress={goBack}
        accessibilityRole="button"
        accessibilityLabel={translateCopy("Önceki sayfaya dön", language)}
        style={({ pressed }) => ({ alignItems: "center", alignSelf: "flex-start", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, opacity: pressed ? 0.7 : 1, paddingHorizontal: 14, paddingVertical: 8 })}
      >
        <MaterialCommunityIcons name="arrow-left" size={17} color={colors.primaryDark} />
        <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "800" }}>{translateCopy("Geri", language)}</Text>
      </Pressable>
      <View style={{ gap: 4 }}>
        <Text accessibilityRole="header" {...({ role: "heading", "aria-level": 1 } as Record<string, unknown>)} style={{ color: colors.ink, fontSize: isWideWeb ? 24 : 21, fontWeight: "900" }}>{translateCopy("Yeni ilan oluştur", language)}</Text>
        {isWideWeb ? <Text style={{ color: colors.muted, fontSize: 13.5, fontWeight: "600" }}>{translateCopy("Fotoğraf ekle, detayları gir, yayınla.", language)}</Text> : null}
      </View>

      {/* İLERLEME: kullanıcı önündeki adımları ve neyin eksik kaldığını görür. Durum formIssues'tan
          (yayına engel olan gerçek doğrulama) türetilir; adıma basınca o alana kaydırılır. */}
      {(() => {
        const coreKeys = new Set(["photos", "category", "location", "commission", "tiers", "bonus", "maxPartners", "legal", "video"]);
        const detailIssue = formIssues.find((issue) => !coreKeys.has(issue.key));
        const steps: Array<{ key: string; focus: string; label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; done: boolean }> = [
          { key: "photos", focus: "photos", label: translateCopy("Fotoğraf", language), icon: "image-multiple-outline", done: images.length > 0 },
          { key: "category", focus: "category", label: translateCopy("Kategori", language), icon: "shape-outline", done: !!schema },
          { key: "details", focus: detailIssue?.key ?? "title", label: translateCopy("Bilgiler", language), icon: "text-box-edit-outline", done: !!schema && !detailIssue },
          { key: "location", focus: "location", label: translateCopy("Konum", language), icon: "map-marker-outline", done: !!schema && !issueFor("location") },
          { key: "commission", focus: "commission", label: translateCopy("Komisyon", language), icon: "percent-outline", done: !!schema && !issueFor("commission") && !issueFor("tiers") && !issueFor("bonus") && !issueFor("maxPartners") },
          { key: "legal", focus: "legal", label: translateCopy("Onay", language), icon: "check-decagram-outline", done: acceptedLegal },
        ];
        const doneCount = steps.filter((s) => s.done).length;
        const next = steps.find((s) => !s.done);
        if (isWideWeb) {
          return (
            <View accessibilityLabel={`${translateCopy("İlan adımları", language)}: ${doneCount}/${steps.length}`} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, flexDirection: "row", gap: 6, paddingHorizontal: 12, paddingVertical: 10 }}>
              {steps.map((s, i) => (
                <Fragment key={s.key}>
                  {i > 0 ? <View style={{ backgroundColor: steps[i - 1].done ? colors.primary : colors.line, flex: 1, height: 2, minWidth: 12 }} /> : null}
                  <Pressable accessibilityRole="button" accessibilityLabel={`${s.label}: ${s.done ? translateCopy("tamam", language) : translateCopy("eksik", language)}`} onPress={() => focusIssue(s.focus)} style={{ alignItems: "center", backgroundColor: s.done ? colors.primarySoft : next?.key === s.key ? colors.goldSoft : colors.surfaceAlt, borderColor: s.done ? colors.primary : next?.key === s.key ? colors.gold : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, minHeight: 36, paddingHorizontal: 12 }}>
                    <MaterialCommunityIcons name={s.done ? "check-circle" : s.icon} size={16} color={s.done ? colors.primary : next?.key === s.key ? colors.goldInk : colors.muted} />
                    <Text style={{ color: s.done ? colors.primaryDark : colors.ink, fontSize: 12.5, fontWeight: "800" }}>{s.label}</Text>
                  </Pressable>
                </Fragment>
              ))}
            </View>
          );
        }
        return (
          <Pressable accessibilityRole="button" accessibilityLabel={`${translateCopy("İlan adımları", language)}: ${doneCount}/${steps.length}`} onPress={() => next && focusIssue(next.focus)} style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 14, borderWidth: 1, gap: 8, padding: 12 }}>
            <View style={{ flexDirection: "row", gap: 4 }}>
              {steps.map((s) => <View key={s.key} style={{ backgroundColor: s.done ? colors.primary : next?.key === s.key ? colors.gold : colors.line, borderRadius: 999, flex: 1, height: 5 }} />)}
            </View>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
              <Text style={{ color: colors.ink, flex: 1, fontSize: 12.5, fontWeight: "800", minWidth: 0 }} numberOfLines={1}>
                {next ? `${translateCopy("Sıradaki adım", language)}: ${next.label}` : translateCopy("Her şey hazır — yayınlayabilirsin", language)}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12, fontVariant: ["tabular-nums"], fontWeight: "800" }}>{doneCount}/{steps.length}</Text>
            </View>
          </Pressable>
        );
      })()}

      {/* Yarım kalan taslak — "kaldığın yerden devam et" */}
      {pendingDraft ? (
        <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderColor: colors.primary, borderRadius: 14, borderWidth: 1, flexDirection: "row", flexWrap: "wrap", gap: 12, padding: 14 }}>
          <MaterialCommunityIcons name="content-save-edit-outline" size={20} color={colors.primaryDark} />
          <View style={{ flex: 1, gap: 2, minWidth: 180 }}>
            <Text style={{ color: colors.primaryDark, fontSize: 13.5, fontWeight: "900" }}>{translateCopy("Yarım kalan bir ilanın var", language)}</Text>
            <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "600" }}>{(pendingDraft.path?.map((p) => translateCopy(p.label, language)).join(" › ") || translateCopy("Taslak", language))} · {translateCopy("kaldığın yerden devam edebilirsin", language)}</Text>
          </View>
          <Pressable onPress={restoreDraft} style={{ backgroundColor: colors.primary, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9 }}>
            <Text style={{ color: "#FFFFFF", fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Devam et", language)}</Text>
          </Pressable>
          <Pressable onPress={clearDraft} style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 9 }}>
            <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Yeni başla", language)}</Text>
          </Pressable>
        </View>
      ) : null}

      {/* İki kolon: SOL ürün fotoğrafları, SAĞ ilan detayları (tek sayfa). Mobilde dikey yığılır (önce foto). */}
      <View style={{ alignItems: "flex-start", flexDirection: isWideWeb ? "row" : "column", gap: 18 }}>

        {/* ── SOL KOLON: Ürün Fotoğrafları ── */}
        <View dataSet={{ field: "photos" }} style={{ backgroundColor: colors.surface, borderColor: showErrors && !images.length ? colors.accent : colors.line, borderRadius: 18, borderWidth: 1, flexShrink: 0, gap: 14, padding: isWideWeb ? 18 : 14, width: isWideWeb ? 384 : "100%" }}>
          <View style={{ gap: 3 }}>
            <Text style={{ color: colors.ink, fontSize: isWideWeb ? 17 : 15.5, fontWeight: "900" }}>{translateCopy("Ürün Fotoğrafları", language)} *</Text>
            <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "600", lineHeight: 16 }}>{translateCopy(`En az 1, en fazla ${MAX_PHOTOS} fotoğraf. İlk fotoğraf kapak olur; fotoğraflar otomatik ölçeklenir.`, language)}</Text>
          </View>

          {/* Büyük kapak önizlemesi (kapak = ilk foto). BOŞken KUTUNUN KENDİSİ tıklanabilir →
              doğrudan galeri/cihaz seçici açılır (ayrı butona gitmeye gerek yok). */}
          {images.length ? (
            <View style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.primary, borderRadius: 14, borderWidth: 2, height: isWideWeb ? 200 : 164, overflow: "hidden", width: "100%" }}>
              <SafeRemoteImage uri={images[0]} style={{ height: "100%", width: "100%" }} contentFit="cover" />
              <View style={{ backgroundColor: colors.primary, borderRadius: 6, left: 8, paddingHorizontal: 8, paddingVertical: 3, position: "absolute", top: 8 }}>
                <Text style={{ color: "#FFFFFF", fontSize: 10.5, fontWeight: "900" }}>{translateCopy("Kapak", language)}</Text>
              </View>
            </View>
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Fotoğraf ekle — galeriden / cihazdan seç", language)} onPress={() => void pickFromGallery()} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed || dragOver ? colors.primarySoft : colors.surfaceAlt, borderColor: colors.primary, borderRadius: 14, borderStyle: "dashed", borderWidth: 2, gap: 8, height: isWideWeb ? 220 : 176, justifyContent: "center", padding: 18, width: "100%" })}>
              <View style={{ alignItems: "center", backgroundColor: colors.surface, borderRadius: 999, height: 60, justifyContent: "center", width: 60 }}>
                <MaterialCommunityIcons name={dragOver ? "tray-arrow-down" : "image-plus"} size={30} color={colors.primary} />
              </View>
              <Text style={{ color: colors.primaryDark, fontSize: 15, fontWeight: "900", textAlign: "center" }}>{dragOver ? translateCopy("Bırak, ekleyelim", language) : isWideWeb ? translateCopy("Fotoğraf seç ya da buraya sürükle", language) : translateCopy("Fotoğraf eklemek için dokun", language)}</Text>
              <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "600", textAlign: "center" }}>{isWideWeb ? translateCopy("Ctrl+V ile yapıştırabilirsin · ilk fotoğraf kapak olur", language) : translateCopy("Galerinden seç · ilk eklediğin kapak olur.", language)}</Text>
            </Pressable>
          )}

          {/* Ekle düğmeleri yalnız UYGULAMADA (kamera + galeri). Web'de boş kutu tıklanır/sürüklenir; dolunca
              küçük görsellerin sonundaki "+ Ekle" karesi kullanılır (eskiden aynı iş için 3 ayrı alan vardı). */}
          {Platform.OS !== "web" ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Fotoğraf çek", language)} onPress={() => void captureFromCamera()} style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 11, flexDirection: "row", gap: 7, minHeight: 48, paddingHorizontal: 16 }}>
              <MaterialCommunityIcons name="camera-outline" size={18} color={colors.primaryDark} />
              <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "800" }}>{translateCopy("Fotoğraf çek", language)}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Fotoğraf ekle — galeriden / cihazdan seç", language)} onPress={() => void pickFromGallery()} style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 11, flex: 1, flexDirection: "row", gap: 7, justifyContent: "center", minHeight: 48, minWidth: 150, paddingHorizontal: 16 }}>
              <MaterialCommunityIcons name="image-plus" size={17} color="#FFFFFF" />
              <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "800" }}>{translateCopy("Fotoğraf Ekle", language)}</Text>
            </Pressable>
          </View> : null}

          {/* Sayaç + öneri */}
          <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <View style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 4 }}>
              <Text style={{ color: colors.ink, fontSize: 12, fontVariant: ["tabular-nums"], fontWeight: "900" }}>{images.length}/{MAX_PHOTOS} {translateCopy("fotoğraf eklendi", language)}</Text>
            </View>
            {images.length > 0 && images.length < RECOMMENDED_PHOTOS ? (
              <Text style={{ color: colors.goldInk, flex: 1, fontSize: 11.5, fontWeight: "700", minWidth: 0 }}>· {translateCopy("En az 3 fotoğraflı ilanlar belirgin şekilde daha çok ilgi görüyor.", language)}</Text>
            ) : null}
          </View>

          {/* Küçük görseller (thumbnail) — kapak yap / sil / sırala */}
          {images.length ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              {images.map((img, i) => (
                <View key={img + i} style={{ borderColor: i === 0 ? colors.primary : colors.line, borderRadius: 12, borderWidth: i === 0 ? 2 : 1, height: 92, overflow: "hidden", width: 120 }}>
                  <SafeRemoteImage uri={img} style={{ height: "100%", width: "100%" }} contentFit="cover" />
                  <Pressable accessibilityLabel={translateCopy("Kaldır", language)} onPress={() => setImages((s) => s.filter((_, idx) => idx !== i))} style={{ alignItems: "center", backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 999, height: 28, justifyContent: "center", position: "absolute", right: 5, top: 5, width: 28 }}>
                    <MaterialCommunityIcons name="close" size={14} color="#FFFFFF" />
                  </Pressable>
                  {i === 0 ? (
                    <View style={{ backgroundColor: colors.primary, borderRadius: 6, left: 5, paddingHorizontal: 6, paddingVertical: 2, position: "absolute", top: 5 }}><Text style={{ color: "#FFFFFF", fontSize: 9.5, fontWeight: "900" }}>{translateCopy("Kapak", language)}</Text></View>
                  ) : (
                    <Pressable accessibilityLabel={translateCopy("Kapak yap", language)} onPress={() => setImages((s) => [s[i], ...s.filter((_, idx) => idx !== i)])} style={{ alignItems: "center", backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 6, bottom: 5, flexDirection: "row", gap: 4, left: 5, paddingHorizontal: 6, paddingVertical: 3, position: "absolute" }}>
                      <MaterialCommunityIcons name="star-outline" size={10} color="#FFFFFF" />
                      <Text style={{ color: "#FFFFFF", fontSize: 9.5, fontWeight: "900" }}>{translateCopy("Kapak yap", language)}</Text>
                    </Pressable>
                  )}
                  <View style={{ bottom: 5, flexDirection: "row", gap: 4, position: "absolute", right: 5 }}>
                    {i > 0 ? (
                      <Pressable accessibilityLabel={translateCopy("Sola taşı", language)} onPress={() => setImages((s) => { const n = [...s]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })} style={{ alignItems: "center", backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 999, height: 28, justifyContent: "center", width: 28 }}>
                        <MaterialCommunityIcons name="chevron-left" size={15} color="#FFFFFF" />
                      </Pressable>
                    ) : null}
                    {i < images.length - 1 ? (
                      <Pressable accessibilityLabel={translateCopy("Sağa taşı", language)} onPress={() => setImages((s) => { const n = [...s]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; return n; })} style={{ alignItems: "center", backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 999, height: 28, justifyContent: "center", width: 28 }}>
                        <MaterialCommunityIcons name="chevron-right" size={15} color="#FFFFFF" />
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              ))}
              {images.length < MAX_PHOTOS ? (
                <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Fotoğraf ekle — galeriden / cihazdan seç", language)} onPress={() => void pickFromGallery()} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed || dragOver ? colors.primarySoft : colors.surfaceAlt, borderColor: colors.primary, borderRadius: 12, borderStyle: "dashed", borderWidth: 2, gap: 4, height: 92, justifyContent: "center", width: 120 })}>
                  <MaterialCommunityIcons name="plus" size={22} color={colors.primary} />
                  <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "900" }}>{translateCopy("Ekle", language)}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {photoError || (showErrors && !images.length) ? (
            <View testID="photo-error" accessibilityRole="alert" style={{ alignItems: "flex-start", backgroundColor: colors.accentSoft, borderRadius: 10, flexDirection: "row", gap: 7, padding: 10 }}>
              <MaterialCommunityIcons name="alert-circle-outline" size={16} color={colors.accent} style={{ marginTop: 1 }} />
              <Text style={{ color: colors.accent, flex: 1, fontSize: 12.5, fontWeight: "700", lineHeight: 17, minWidth: 0 }}>{photoError || translateCopy("En az bir fotoğraf ekle.", language)}</Text>
            </View>
          ) : null}

          {/* VİDEO (isteğe bağlı) — ilan başına TEK kısa klip; fotoğraf sayısına dahil değil. */}
          {/* keepUrl: kayıtlı taslağın videosu formdaki "Değiştir/Kaldır" ile depodan SİLİNMEZ (taslak hâlâ ona bağlı). */}
          <ListingVideoField key={videoFieldKey} value={video} onChange={setVideo} userId={currentUser?.id} canUpload={canUploadVideo} disabled={publishing} keepUrl={pendingDraft?.video?.url} onStatus={setVideoStatus} />

        </View>

        {/* ── SAĞ KOLON: İlan Detayları (kategori → form → konum → komisyon) ── */}
        <View style={[{ gap: 16, minWidth: 0 }, isWideWeb ? { flex: 1 } : { width: "100%" }]}>
          {/* Sol "Ürün Fotoğrafları" başlığıyla simetrik sağ kolon başlığı */}
          <Text style={{ color: colors.ink, fontSize: 20, fontWeight: "900" }}>{translateCopy("İlan Detayları", language)}</Text>
        {/* Kart: Ne yapmak istersin + Kategori */}
          <View dataSet={{ field: "category" }} style={{ backgroundColor: colors.surface, borderColor: showErrors && !schema ? colors.accent : colors.line, borderRadius: 18, borderWidth: 1, gap: 14, padding: isWideWeb ? 22 : 14 }}>
            {!path.length ? (
              <View style={{ gap: 9 }}>
                <Text style={{ color: colors.ink, fontSize: isWideWeb ? 17 : 15.5, fontWeight: "900" }}>{translateCopy("Ne yapmak istersin?", language)}</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                  {([
                    { key: "sell", icon: "tag-outline", title: translateCopy("Ürün/hizmet satıyorum", language), sub: translateCopy("Komisyonu belirle, ortaklar satsın", language) },
                    { key: "seek", icon: "magnify-scan", title: translateCopy("Bir şey arıyorum", language), sub: translateCopy("Bulana komisyon ver — talep ilanı", language) }
                  ] as const).map((opt) => {
                    const on = intent === opt.key;
                    return (
                      <Pressable key={opt.key} onPress={() => setIntent(opt.key)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ backgroundColor: on ? colors.primarySoft : colors.surface, borderColor: on ? colors.primary : colors.line, borderRadius: 12, borderWidth: on ? 2 : 1, flexBasis: 240, flexGrow: 1, gap: 3, minWidth: 0, paddingHorizontal: 11, paddingVertical: 9 }}>
                        <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                          <View style={{ alignItems: "center", backgroundColor: on ? colors.primary : colors.surfaceAlt, borderRadius: 8, height: 26, justifyContent: "center", width: 26 }}>
                            <MaterialCommunityIcons name={opt.icon} size={15} color={on ? "#FFFFFF" : colors.primary} />
                          </View>
                          <Text style={{ color: on ? colors.primaryDark : colors.ink, flex: 1, fontSize: 13.5, fontWeight: "900" }}>{opt.title}</Text>
                          {on ? <MaterialCommunityIcons name="check-circle" size={17} color={colors.primary} /> : null}
                        </View>
                        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600", lineHeight: 15 }}>{opt.sub}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
            <CategoryDropdowns
              value={path}
              presetFormKey={intent === "seek" ? "arayan" : undefined}
              onChange={(p) => {
                changePath(p);
                const nextCategory = p[p.length - 1];
                if (nextCategory && !nextCategory.children?.length) setStep(1);
              }}
            />
            {categoryBlocked ? (
              <View accessibilityRole="alert" style={{ alignItems: "flex-start", backgroundColor: colors.primarySoft, borderColor: colors.primary, borderRadius: 12, borderWidth: 1, flexDirection: "row", gap: 10, padding: 12 }}>
                <MaterialCommunityIcons name="alert-circle-outline" size={20} color={colors.primaryDark} />
                <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
                  <Text style={{ color: colors.ink, fontSize: 13.5, fontWeight: "900" }}>{translateCopy("Bu kategoride zaten ilanınız var", language)}</Text>
                  <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "600", lineHeight: 18 }}>{translateCopy("Aynı kategoride yeni ilan veremezsiniz; mevcut ilanınızı düzenleyebilirsiniz. Başka bir kategori seçerek devam edebilirsiniz.", language)}</Text>
                </View>
              </View>
            ) : null}
            {path.length && !categoryComplete ? (
              <Text style={{ color: colors.goldInk, fontSize: 12.5, fontWeight: "700", lineHeight: 18 }}>{translateCopy("İlan detaylarına geçmek için bir alt kategori daha seç.", language)}</Text>
            ) : null}
          </View>

        {/* Kart: İlan detayları (dinamik şema formu) */}
        {schema && !categoryBlocked ? (() => {
          // Sahibinden tarzı gruplama: alanları rolüne göre bölümlere ayır (şema
          // değişmeden). Başlık → Özellikler → Donanım (multiselect) → Fiyat → Açıklama.
          const titleFieldRaw = schema.fields.find((f) => f.key === "title");
          // Başlık boşken kategoriye özel iyi bir örnek göster (Sahibinden gibi).
          const titleField = titleFieldRaw ? { ...titleFieldRaw, placeholder: titlePlaceholderFor(path[0]?.label) } : undefined;
          const priceField = schema.fields.find((f) => f.key === priceKey); // "price" olmayan şemalar da (gecelik/aylık/kişi-başı) fiyat alanını render eder
          const descField = schema.fields.find((f) => f.key === "description");
          // Kimlik (marka/model/durum) + kategorinin ZORUNLU alanları HER ZAMAN görünür.
          // Opsiyonel yapısal alanlar (renk/garanti/takas/kimden/hasar…) ve donanım
          // çoklu-seçimleri (güvenlik/konfor/multimedya) ise "Detaylı Özellikler" AÇILIR
          // bölümünde (varsayılan kapalı) → Sahibinden gibi zengin AMA form sade kalır.
          const IDENTITY_KEYS = new Set(["brand", "model", "condition"]);
          const specFields = schema.fields.filter((f) => (f.required || IDENTITY_KEYS.has(f.key)) && f !== titleFieldRaw && f !== priceField && f !== descField && f.type !== "multiselect");
          const optionalFields = schema.fields.filter((f) => !f.required && !IDENTITY_KEYS.has(f.key) && f !== titleFieldRaw && f !== priceField && f !== descField && f.type !== "multiselect");
          const featureFields = schema.fields.filter((f) => f.type === "multiselect" && f !== titleFieldRaw && f !== priceField && f !== descField);
          const renderField = (f: FieldDef) => {
            // Model alanı: marka seçiliyse markaya bağımlı model listesi.
            if (f.key === "model") {
              const models = modelsForSchema(schema.key, String(values.brand ?? ""));
              if (models.length) {
                const dep: FieldDef = { ...f, type: "select", options: [...models, "Diğer"] };
                return <DField key={f.key} field={dep} value={values[f.key]} onChange={(v) => setV(f.key, v)} invalid={showErrors && !!issueFor(f.key)} errorText={issueFor(f.key)} />;
              }
            }
            return <DField key={f.key} field={f} value={values[f.key]} onChange={(v) => setV(f.key, v)} invalid={showErrors && !!issueFor(f.key)} errorText={issueFor(f.key)} />;
          };
          return (
            <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 18, borderWidth: 1, gap: 16, padding: isWideWeb ? 22 : 14 }}>
              {/* "Diğer" seçildi → kategorimiz eksik. Kullanıcıdan aradığı kategoriyi iste;
                  bu metin admin ÖNERİ HAVUZUNA düşer ve eksik kategoriler tamamlanır. */}
              {isDigerPath ? (
                <View style={{ gap: 6 }}>
                  <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Aradığın kategori", language)}</Text>
                  <TextInput
                    value={customCategory}
                    onChangeText={setCustomCategory}
                    placeholder={translateCopy("ör. Drone Yedek Parçası, Vintage Plak, Solar Panel…", language)}
                    placeholderTextColor={colors.subtle}
                    accessibilityLabel={translateCopy("Aradığın kategori", language)}
                    style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 11, borderWidth: 1, color: colors.ink, fontSize: 14, minHeight: 46, paddingHorizontal: 12 }}
                  />
                </View>
              ) : null}

              {/* Başlık — düz alan, FormSection başlığı yok (DField kendi etiketini gösterir). */}
              {titleField ? (
                <View style={{ gap: 8 }}>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>{renderField(titleField)}</View>
                  {/* MÜKERRER BAŞLIK — risk motoru bunu zaten yakalıyor ve ilanı sessizce
                      incelemeye düşürüyordu; kullanıcı nedenini asla öğrenemiyordu. */}
                  <CategoryNudge path={path} title={String(values.title ?? "")} onPick={changePath} />
                  {duplicateTitle ? (
                    <View style={{ alignItems: "flex-start", backgroundColor: colors.goldSoft, borderColor: colors.gold, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 7, padding: 10 }}>
                      <MaterialCommunityIcons name="alert-outline" size={15} color={colors.goldInk} />
                      <Text style={{ color: colors.goldInk, flex: 1, fontSize: 11.5, fontWeight: "700", lineHeight: 16 }}>
                        {duplicateTitle === "own"
                          ? translateCopy("Bu başlıkla yayında olan bir ilanın zaten var. Aynısını tekrar açmak yerine mevcut ilanı güncellemen daha iyi sonuç verir.", language)
                          : translateCopy("Bu başlık, yayındaki başka bir ilanla birebir aynı. Kopya görünmemesi için başlığı farklılaştır — aksi halde ilanın incelemeye düşebilir.", language)}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Marka / Model / Durum (kategoride varsa) — düz map, alt-gruplama yok. */}
              {specFields.length ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>{specFields.map(renderField)}</View>
              ) : null}

              {/* DETAYLI ÖZELLİKLER (isteğe bağlı) — Sahibinden gibi zengin opsiyonel alanlar
                  (renk/garanti/takas/kimden/hasar…) + donanım çoklu-seçimleri, AÇILIR bölümde;
                  varsayılan kapalı → form sade kalır, isteyen satıcı ilanını zenginleştirir.
                  publish() zaten tüm alanları attributes'a yazar → arama/filtre + alıcı bilgisi. */}
              {optionalFields.length > 0 || featureFields.length > 0 ? (
                <View style={{ borderColor: colors.line, borderRadius: 12, borderWidth: 1, overflow: "hidden" }}>
                  <Pressable onPress={() => setOpenFeatures((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: openFeatures }} style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, flexDirection: "row", gap: 9, paddingHorizontal: 14, paddingVertical: 12 }}>
                    <MaterialCommunityIcons name="tune-variant" size={17} color={colors.primaryDark} />
                    <Text style={{ color: colors.ink, flex: 1, fontSize: 13.5, fontWeight: "900" }}>{translateCopy("Detaylı Özellikler", language)} <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "700" }}>({translateCopy("isteğe bağlı", language)} · {optionalFields.length + featureFields.length})</Text></Text>
                    <MaterialCommunityIcons name={openFeatures ? "chevron-up" : "chevron-down"} size={20} color={colors.muted} />
                  </Pressable>
                  {openFeatures ? (
                    <View style={{ gap: 14, padding: 14 }}>
                      <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "600", lineHeight: 16 }}>{translateCopy("Doldurdukça ilanın daha eksiksiz görünür ve aramada daha kolay bulunur — hepsi isteğe bağlı.", language)}</Text>
                      {/* Şemadaki alt başlıklara göre (Bina & Kat, Elektrikli & Hibrit, Kiralama Şartları…) gruplu —
                          eskiden 30+ alan tek yığındı. Grupsuz alanlar "Diğer Bilgiler" altında, sıra şemadaki gibi. */}
                      {(() => {
                        const groups: Array<{ name: string; fields: FieldDef[] }> = [];
                        for (const f of optionalFields) {
                          const name = f.group ?? "Diğer Bilgiler";
                          const g = groups.find((x) => x.name === name);
                          if (g) g.fields.push(f); else groups.push({ name, fields: [f] });
                        }
                        return groups.map((g) => (
                          <View key={g.name} style={{ gap: 10 }}>
                            {groups.length > 1 ? (
                              <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                                <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "900", letterSpacing: 0.3, textTransform: "uppercase" }}>{translateCopy(g.name, language)}</Text>
                                <View style={{ backgroundColor: colors.line, flex: 1, height: 1 }} />
                              </View>
                            ) : null}
                            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>{g.fields.map(renderField)}</View>
                          </View>
                        ));
                      })()}
                      {featureFields.map(renderField)}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Fiyat + Açıklama YAN YANA (mockup): tek satır; dar ekranda flexWrap alt alta sarar. */}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
              {/* Fiyat — düz alan + piyasa ipucu (küçük yardımcı). Para birimi seçici kaldırıldı (TRY sabit). */}
              {priceField ? (
                <View style={{ flexBasis: 200, flexGrow: 1, flexShrink: 1, gap: 8, minWidth: 0 }}>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>{renderField(priceField)}</View>
                  {/* PİYASA İPUCU — risk motoru medyanı zaten hesaplıyordu ama kullanıcı görmüyordu. */}
                  {priceHint ? (
                    <View style={{ backgroundColor: priceHint.tooLow ? colors.goldSoft : colors.surfaceAlt, borderColor: priceHint.tooLow ? colors.gold : colors.line, borderRadius: 10, borderWidth: 1, gap: 3, padding: 10 }}>
                      <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "800" }}>
                        {translateCopy("Bu kategoride benzer ilanlar", language)}: {moneyIn(priceHint.low, currency)} – {moneyIn(priceHint.high, currency)}
                        <Text style={{ color: colors.subtle, fontWeight: "600" }}>{`  (${priceHint.n} ilan)`}</Text>
                      </Text>
                      {priceHint.tooLow ? (
                        <Text style={{ color: colors.goldInk, fontSize: 11.5, fontWeight: "700", lineHeight: 16 }}>
                          {translateCopy("Fiyatın piyasa medyanının çok altında. Doğruysa sorun yok — ama bu ilanlar dolandırıcılık şüphesiyle incelemeye düşebilir.", language)}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Açıklama — düz alan + tek-dokunuş şablon (küçük yardımcı). */}
              {descField ? (
                <View style={{ flexBasis: 300, flexGrow: 2, flexShrink: 1, gap: 8, minWidth: 0 }}>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>{renderField(descField)}</View>
                  {/* Sahibinden tarzı tek-dokunuş şablon: boş açıklamayı, alıcının en çok
                      sorduğu maddelerle doldurur. Doluysa üzerine yazmamak için sadece
                      açıklama boşken görünür. */}
                  {!String(values.description ?? "").trim() ? (
                    <Pressable
                      accessibilityRole="button"
                      testID="desc-template"
                      onPress={() => setV("description", descTemplateFor(path[0]?.label))}
                      style={({ pressed }) => ({ alignItems: "center", alignSelf: "flex-start", borderColor: colors.primary, borderRadius: 9, borderWidth: 1, flexDirection: "row", gap: 6, opacity: pressed ? 0.85 : 1, paddingHorizontal: 12, paddingVertical: 8 })}
                    >
                      <MaterialCommunityIcons name="playlist-plus" size={15} color={colors.primaryDark} />
                      <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Örnek şablon ekle", language)}</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
              </View>{/* /Fiyat + Açıklama satırı */}
            </View>
          );
        })() : null}

        {/* Kart: Konum */}
        {schema ? (
          <View dataSet={{ field: "location" }} style={{ backgroundColor: colors.surface, borderColor: showErrors && issueFor("location") ? colors.accent : colors.line, borderRadius: 18, borderWidth: 1, gap: 14, padding: isWideWeb ? 22 : 14 }}>
            <Text style={{ color: colors.ink, fontSize: 15.5, fontWeight: "900" }}>{translateCopy("Konum", language)} *</Text>
            <ListingLocationFields value={loc} onChange={setLoc} visibility={visibility} onVisibility={setVisibility} />
            {showErrors && issueFor("location") ? <InlineError text={translateCopy(issueFor("location"), language)} /> : null}
          </View>
        ) : null}

        {/* Kart: Ortaklık (İsteğe Bağlı) — komisyon + koşullar + bölge + maks. ortak (mockup) */}
        {schema ? (
          <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 18, borderWidth: 1, gap: 16, padding: isWideWeb ? 22 : 14 }}>
            {/* Başlık + AÇ/KAPA switch (mockup): ortaklık İSTEĞE BAĞLI. AÇIK=approval, KAPALI=none. */}
            <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
              <Text style={{ color: colors.ink, flex: 1, fontSize: 18, fontWeight: "900", minWidth: 0 }}>{translateCopy(formKey === "arayan" ? "Buluş Komisyonu" : "Ortaklık (İsteğe Bağlı)", language)}</Text>
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: partnershipMode !== "none" }}
                accessibilityLabel={translateCopy("Ortaklığı aç/kapat", language)}
                onPress={() => setPartnershipMode(partnershipMode === "none" ? "approval" : "none")}
                style={{ alignItems: partnershipMode !== "none" ? "flex-end" : "flex-start", backgroundColor: partnershipMode !== "none" ? colors.primary : colors.line, borderRadius: 999, height: 28, justifyContent: "center", paddingHorizontal: 3, width: 52 }}
              >
                <View style={{ backgroundColor: "#FFFFFF", borderRadius: 999, height: 22, width: 22 }} />
              </Pressable>
            </View>

            {/* TALEP (aranıyor) ilanı: komisyon = aradığını BULANA verilecek buluş ödülü. */}
            {formKey === "arayan" ? (
              <View style={{ alignItems: "flex-start", backgroundColor: colors.infoSoft, borderColor: colors.info, borderRadius: 11, borderWidth: 1, flexDirection: "row", gap: 8, padding: 11 }}>
                <MaterialCommunityIcons name="magnify" size={17} color={colors.info} style={{ marginTop: 1 }} />
                <Text style={{ color: colors.muted, flex: 1, fontSize: 12, fontWeight: "600", lineHeight: 17 }}>{translateCopy("Bu bir TALEP (aranıyor) ilanı. Belirlediğin komisyon, aradığın ürünü/satıcıyı BULANA ödenecek buluş ödülüdür — sen (ilan sahibi) ödersin.", language)}</Text>
              </View>
            ) : null}

            {partnershipMode !== "none" ? (<>
            {/* Komisyon Tipi (Sabit Tutar / Yüzde) + Komisyon Tutarı/Oranı — mevcut çipler korundu. */}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              <View style={{ flex: 1, gap: 6, minWidth: 200 }}>
                <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Komisyon Tipi", language)}</Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  {(["rate", "fixed"] as const).map((tp) => {
                    const on = commissionType === tp;
                    // Tip değişince değeri sıfırla: "%15" iken "Sabit"e geçip "15 ₺" gibi
                    // anlamsız bir komisyonun yayınlanmasını önler.
                    return <Pressable key={tp} onPress={() => { if (tp !== commissionType) { setCommissionType(tp); setCommissionValue(tp === "rate" ? "15" : ""); } }} style={{ backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 10, borderWidth: 1, flex: 1, paddingVertical: 11 }}><Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12.5, fontWeight: "800", textAlign: "center" }}>{tp === "rate" ? translateCopy("Yüzde (%)", language) : translateCopy("Sabit (₺)", language)}</Text></Pressable>;
                  })}
                </View>
              </View>
              <View dataSet={{ field: "commission" }} style={{ flex: 1, gap: 6, minWidth: 200 }}>
                <Text style={{ color: commissionIssue && (commissionRaw.trim() || showErrors) ? colors.accent : colors.muted, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Komisyon", language)} {commissionType === "rate" ? translateCopy("oranı (%)", language) : translateCopy("tutarı (₺)", language)} *</Text>
                <TextInput testID="field-commission" accessibilityLabel={translateCopy("Komisyon değeri", language)} value={commissionValue} onChangeText={setCommissionValue} keyboardType={commissionType === "rate" ? "decimal-pad" : "numeric"} placeholder={commissionType === "rate" ? "1–90" : translateCopy("Örn. 1.500", language)} placeholderTextColor={colors.subtle} style={{ backgroundColor: colors.surfaceAlt, borderColor: commissionIssue && (commissionRaw.trim() || showErrors) ? colors.accent : colors.line, borderRadius: 11, borderWidth: 1, color: colors.ink, fontSize: 14, minHeight: 46, paddingHorizontal: 12 }} />
                {/* Yazılan değer geçersizse HEMEN söyle (boşken yalnız yayın denemesinden sonra). */}
                {commissionIssue && (commissionRaw.trim() || showErrors)
                  ? <InlineError testID="commission-error" text={translateCopy(commissionIssue, language)} />
                  : perSaleCommission > 0 && priceNum > 0 ? <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "600", lineHeight: 17 }}>{translateCopy("Ortağın satış başına kazancı", language)}: {moneyIn(perSaleCommission, currency)}</Text> : null}
              </View>
            </View>

            {/* KOMİSYON ÖNERİSİ — kategoriye göre rekabetçi aralık (fiyat ipucuyla simetrik).
                Satıcı "ne kadar komisyon vereyim?" sorusuna takılmasın: aralığı gösterir +
                tek dokunuşla ortalamayı uygular. Cazip komisyon = daha çok ortak = daha çok satış.
                Yüzde → doğrudan aralık; Sabit → fiyatın yüzdesinden ₺ aralığı türetilir (fiyat girildiyse). */}
            {(() => {
              const isRate = commissionType === "rate";
              const lowAmt = Math.round((priceNum * suggestedRange[0]) / 100);
              const highAmt = Math.round((priceNum * suggestedRange[1]) / 100);
              const mid = isRate ? Math.round((suggestedRange[0] + suggestedRange[1]) / 2) : Math.round((lowAmt + highAmt) / 2);
              if (!isRate && priceNum <= 0) return null; // sabit + fiyat yoksa öneri türetilemez
              const belowMin = commissionNum > 0 && commissionNum < (isRate ? suggestedRange[0] : lowAmt);
              const rangeText = isRate ? `%${suggestedRange[0]}–%${suggestedRange[1]}` : `${moneyIn(lowAmt, currency)}–${moneyIn(highAmt, currency)}`;
              const applyText = isRate ? `%${mid}` : moneyIn(mid, currency);
              return (
                <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Önerilen komisyonu uygula", language)} onPress={() => setCommissionValue(String(mid))} style={({ pressed }) => ({ alignItems: "center", alignSelf: "flex-start", backgroundColor: belowMin ? colors.goldSoft : colors.surfaceAlt, borderColor: belowMin ? colors.gold : colors.line, borderRadius: 9, borderWidth: 1, flexDirection: "row", flexWrap: "wrap", gap: 6, opacity: pressed ? 0.85 : 1, paddingHorizontal: 11, paddingVertical: 7 })}>
                  <MaterialCommunityIcons name="lightbulb-on-outline" size={14} color={belowMin ? colors.goldInk : colors.primaryDark} />
                  <Text style={{ color: belowMin ? colors.goldInk : colors.muted, fontSize: 11.5, fontWeight: "700" }}>{translateCopy("Bu kategoride önerilen", language)}: {rangeText}</Text>
                  <Text style={{ color: colors.primaryDark, fontSize: 11.5, fontWeight: "900" }}>· {language === "en" ? `${translateCopy("uygula", language)} ${applyText}` : `${applyText} ${translateCopy("uygula", language)}`}</Text>
                </Pressable>
              );
            })()}

            {/* Kademeli komisyon (yalnız %): ortağın kümülatif satışı arttıkça oran yükselir.
                Edit'te vardı, CREATE'te YOKTU → satıcı önce yayınlayıp sonra düzenlemek zorundaydı (bulgu #4). */}
            {commissionType === "rate" ? (
              <View dataSet={{ field: "tiers" }} style={{ backgroundColor: colors.surfaceAlt, borderColor: tierIssue ? colors.accent : colors.line, borderRadius: 12, borderWidth: 1, gap: 8, padding: 12 }}>
                <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Kademeli komisyon (opsiyonel)", language)}</Text>
                <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600", lineHeight: 16 }}>{translateCopy("Ortağın bu ilandaki kümülatif satışı arttıkça oran yükselsin. Boş bırakırsan tek oran geçerli.", language)}</Text>
                {tiers.map((tr, i) => (
                  <View key={i} style={{ alignItems: "flex-end", flexDirection: "row", gap: 8 }}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "800" }}>{translateCopy("Satıştan sonra", language)}</Text>
                      <TextInput accessibilityLabel={translateCopy("Satıştan sonra", language)} value={tr.minSales} onChangeText={(v) => setTiers((s) => s.map((x, j) => (j === i ? { ...x, minSales: v } : x)))} keyboardType="numeric" style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1, color: colors.ink, fontSize: 13.5, minHeight: 42, paddingHorizontal: 10 }} />
                    </View>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "800" }}>{translateCopy("Oran (%)", language)}</Text>
                      <TextInput accessibilityLabel={translateCopy("Oran (%)", language)} value={tr.rate} onChangeText={(v) => setTiers((s) => s.map((x, j) => (j === i ? { ...x, rate: v } : x)))} keyboardType="numeric" style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1, color: colors.ink, fontSize: 13.5, minHeight: 42, paddingHorizontal: 10 }} />
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Kademeyi kaldır", language)} onPress={() => setTiers((s) => s.filter((_, j) => j !== i))} hitSlop={8} style={{ paddingBottom: 10 }}><MaterialCommunityIcons name="close-circle" size={22} color={colors.muted} /></Pressable>
                  </View>
                ))}
                {tierIssue ? <InlineError text={translateCopy(tierIssue, language)} /> : null}
                {tiers.length < 4 ? (
                  <Pressable accessibilityRole="button" onPress={() => setTiers((s) => [...s, { minSales: "", rate: "" }])} style={{ alignItems: "center", borderColor: colors.primary, borderRadius: 10, borderStyle: "dashed", borderWidth: 1, flexDirection: "row", gap: 6, justifyContent: "center", paddingVertical: 9 }}>
                    <MaterialCommunityIcons name="plus" size={15} color={colors.primaryDark} />
                    <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Kademe ekle", language)}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {/* Başlangıç bonusu + kontenjan — ilk N satışta ortağa komisyona EK sabit ödül.
                Edit'te vardı, CREATE'te YOKTU (bulgu #4). */}
            <View dataSet={{ field: "bonus" }} style={{ gap: 6 }}>
              <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Başlangıç bonusu (opsiyonel)", language)}</Text>
              <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600", lineHeight: 16 }}>{translateCopy("İlk satışları getiren ortağa komisyona EK sabit ödül (₺). Kontenjan: kaç satışa kadar geçerli.", language)}</Text>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <TextInput accessibilityLabel={translateCopy("Başlangıç bonusu (₺)", language)} value={bonusAmount} onChangeText={setBonusAmount} keyboardType="numeric" placeholder={translateCopy("Bonus (₺)", language)} placeholderTextColor={colors.subtle} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 11, borderWidth: 1, color: colors.ink, fontSize: 14, minHeight: 46, paddingHorizontal: 12 }} />
                </View>
                <View style={{ flex: 1 }}>
                  <TextInput accessibilityLabel={translateCopy("Bonus kontenjanı", language)} value={bonusQuota} onChangeText={setBonusQuota} keyboardType="numeric" placeholder={translateCopy("Kontenjan", language)} placeholderTextColor={colors.subtle} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 11, borderWidth: 1, color: colors.ink, fontSize: 14, minHeight: 46, paddingHorizontal: 12 }} />
                </View>
              </View>
              {bonusIssue ? <InlineError text={translateCopy(bonusIssue, language)} /> : null}
            </View>

            {/* Komisyon Koşulları (YENİ dropdown) — attributes._commissionCondition */}
            <View style={{ gap: 6 }}>
              <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Komisyon Koşulları", language)}</Text>
              <DSelect label="" value={commissionCondition} options={COMMISSION_CONDITIONS} onChange={setCommissionCondition} placeholder={translateCopy("Komisyon koşulu seç", language)} />
            </View>

            {/* Bölge Sınırlaması (YENİ dropdown) — attributes._partnerRegion ("Tüm Türkiye" ise yazılmaz) */}
            <View style={{ gap: 6 }}>
              <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Bölge Sınırlaması", language)}</Text>
              <DSelect label="" value={partnerRegion} options={PARTNER_REGIONS} onChange={setPartnerRegion} placeholder={translateCopy("İl seç", language)} />
            </View>

            {/* Maksimum Ortak Sayısı (YENİ) — Sınırsız / Belirle; Belirle secilince sayı inputu. attributes._maxPartners */}
            <View dataSet={{ field: "maxPartners" }} style={{ gap: 6 }}>
              <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Maksimum Ortak Sayısı", language)}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {([["unlimited", "Sınırsız"], ["limited", "Belirle"]] as const).map(([k, lbl]) => {
                  const on = k === "unlimited" ? maxPartners.trim() === "" : maxPartners.trim() !== "";
                  return <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setMaxPartners(k === "unlimited" ? "" : (maxPartners.trim() === "" ? "5" : maxPartners))} style={{ backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 8 }}><Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12.5, fontWeight: "800" }}>{translateCopy(lbl, language)}</Text></Pressable>;
                })}
              </View>
              {maxPartners.trim() !== "" ? (
                <TextInput accessibilityLabel={translateCopy("Maksimum ortak sayısı", language)} value={maxPartners} onChangeText={setMaxPartners} keyboardType="numeric" placeholder={translateCopy("Örn. 5", language)} placeholderTextColor={colors.subtle} style={{ backgroundColor: colors.surfaceAlt, borderColor: maxPartnersIssue ? colors.accent : colors.line, borderRadius: 11, borderWidth: 1, color: colors.ink, fontSize: 14, minHeight: 46, paddingHorizontal: 12 }} />
              ) : null}
              {maxPartnersIssue ? <InlineError text={translateCopy(maxPartnersIssue, language)} /> : null}
            </View>

            {/* OrtakSat para tutmaz — komisyon satıcı ile ortak arasında doğrudan ödenir. */}
            <View style={{ alignItems: "flex-start", backgroundColor: colors.infoSoft, borderRadius: 10, flexDirection: "row", gap: 8, padding: 11 }}>
              <MaterialCommunityIcons name="information-outline" size={16} color={colors.info} style={{ marginTop: 1 }} />
              <Text style={{ color: colors.muted, flex: 1, fontSize: 11.5, fontWeight: "600", lineHeight: 16 }}>{translateCopy("OrtakSat para tutmaz; komisyon, satış sonrası satıcı ile ortak arasında doğrudan ödenir. Uygulama yalnızca kaydı tutar.", language)}</Text>
            </View>
            </>) : (
              <View style={{ alignItems: "flex-start", backgroundColor: colors.infoSoft, borderRadius: 11, flexDirection: "row", gap: 9, padding: 12 }}>
                <MaterialCommunityIcons name="tag-outline" size={17} color={colors.info} style={{ marginTop: 1 }} />
                <Text style={{ color: colors.muted, flex: 1, fontSize: 12.5, fontWeight: "600", lineHeight: 17 }}>{translateCopy("Normal ilan: ürünün doğrudan alıcılara açık. Ortak satış ve komisyon yoktur; alıcılar seninle iletişime geçip satın alır. İstediğin zaman ilanı düzenleyip ortak satışa açabilirsin.", language)}</Text>
              </View>
            )}
          </View>
        ) : null}

        {/* Kategoriye özel yasal uyarı (emlak / vasıta yetki koşulu, iş ilanı kuralları) — İlan Kuralları md. 13–15. */}
        {categoryNotice ? (
          <View testID="category-legal-notice" style={{ alignItems: "flex-start", backgroundColor: colors.warningSoft, borderRadius: 12, flexDirection: "row", gap: 9, padding: 13 }}>
            <MaterialCommunityIcons name="scale-balance" size={18} color={colors.warning} />
            <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
              <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy(categoryNotice.title, language)}</Text>
              <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "500", lineHeight: 18 }}>{translateCopy(categoryNotice.body, language)}</Text>
            </View>
          </View>
        ) : null}

        {/* Yasal uyarı — KOMPAKT onay kutucuğu (eski büyük kutu mobilde ekranı kaplıyordu).
            İşaretleyip yayınlayınca aracı-platform şartları kabul edilmiş olur; "Tüm maddeleri gör" ile açılır. */}
        <View dataSet={{ field: "legal" }}>
          <LegalDisclaimerAccept value={acceptedLegal} onChange={(v) => { setAcceptedLegal(v); if (v) setShowLegalError(false); }} error={showLegalError} />
        </View>

        {/* Honeypot (botlar için gizli tuzak; ekranda görünmez, gerçek kullanıcı dokunmaz) */}
        <TextInput
          value={honeypot}
          onChangeText={setHoneypot}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          autoCorrect={false}
          autoCapitalize="none"
          style={{ height: 0, opacity: 0, position: "absolute", width: 0 }}
          placeholder={translateCopy("Bu alanı boş bırakın", language)}
        />

        {/* Anlık moderasyon uyarısı (kategori/kelime riski) */}
        {liveModeration ? (
          <View style={{ alignItems: "center", backgroundColor: liveModeration.level === "block" ? colors.accentSoft : colors.warningSoft, borderRadius: 12, flexDirection: "row", gap: 9, padding: 13 }}>
            <MaterialCommunityIcons name={liveModeration.level === "block" ? "cancel" : "shield-alert-outline"} size={18} color={liveModeration.level === "block" ? colors.accent : colors.warning} />
            <Text style={{ color: liveModeration.level === "block" ? colors.accent : colors.warning, flex: 1, fontSize: 12.5, fontWeight: "700" }}>{liveModeration.msg}</Text>
          </View>
        ) : null}

        {/* Hata / bilgi banner'ı */}
        {error ? (
          <View style={{ alignItems: "center", backgroundColor: colors.accentSoft, borderRadius: 12, flexDirection: "row", gap: 9, padding: 13 }}>
            <MaterialCommunityIcons name="alert-circle-outline" size={18} color={colors.accent} />
            <Text style={{ color: colors.accent, flex: 1, fontSize: 13, fontWeight: "700" }}>{error}</Text>
          </View>
        ) : null}
        {notice ? (
          <View style={{ alignItems: "center", backgroundColor: colors.warningSoft, borderRadius: 12, flexDirection: "row", gap: 9, padding: 13 }}>
            <MaterialCommunityIcons name="clock-check-outline" size={18} color={colors.warning} />
            <Text style={{ color: colors.warning, flex: 1, fontSize: 13, fontWeight: "700" }}>{notice}</Text>
          </View>
        ) : null}

        {/* EKSİK ÖZETİ — yalnız "İlanı Yayınla"ya basıldıktan SONRA görünür (eskiden kullanıcı tek harf
            yazmadan kırmızı "Eksik zorunlu alan: …" satırı çıkıyordu). Her satır ilgili alana götürür. */}
        {showErrors && formIssues.length ? (
          <View testID="publish-issues" accessibilityRole="alert" style={{ backgroundColor: colors.accentSoft, borderColor: colors.accent, borderRadius: 12, borderWidth: 1, gap: 4, padding: 13 }}>
            <Text style={{ color: colors.accent, fontSize: 13, fontWeight: "900" }}>{translateCopy("Yayınlamadan önce tamamla", language)} ({formIssues.length})</Text>
            {formIssues.map((issue, i) => (
              <Pressable key={`${issue.key}-${i}`} accessibilityRole="button" onPress={() => focusIssue(issue.key)} style={({ pressed }) => ({ alignItems: "flex-start", flexDirection: "row", gap: 7, minHeight: 32, opacity: pressed ? 0.7 : 1, paddingVertical: 5 })}>
                <MaterialCommunityIcons name="chevron-right" size={16} color={colors.accent} style={{ marginTop: 1 }} />
                <Text style={{ color: colors.accent, flex: 1, fontSize: 12.5, fontWeight: "700", lineHeight: 18, minWidth: 0, textDecorationLine: "underline" }}>{translateCopy(issue.message, language)}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* İLAN GÜCÜ — yayın öncesi kalite özeti (tek-sayfa akışta footer'ın hemen üstünde).
            Dağınık sinyalleri (foto/açıklama/fiyat/komisyon) tek eyleme-dönük karta toplar →
            satıcı zayıf noktayı yayından ÖNCE görür, güçlü ilan yayınlar. Mevcut state'i okur. */}
        {schema && (images.length > 0 || String(values.title ?? "").trim().length > 0) ? (() => {
          const descStr = String(values.description ?? "").trim();
          const titleStr = String(values.title ?? leafLabel).trim();
          const checks: Array<{ ok: boolean; good: string; tip: string }> = [
            { ok: titleStr.length >= 20, good: "Açıklayıcı başlık", tip: "Başlığa marka/model/öne çıkan özellik ekle — aramada daha görünür olur" },
            { ok: images.length >= RECOMMENDED_PHOTOS, good: `${images.length} ${translateCopy("fotoğraf — güçlü görsel", language)}`, tip: `${RECOMMENDED_PHOTOS}+ fotoğraflı ilanlar belirgin şekilde daha çok ilgi görüyor` },
            { ok: descStr.length >= 40, good: "Açıklama dolu", tip: descStr ? "Açıklamayı biraz uzat — alıcı sorularını azaltır, daha hızlı satar" : "Açıklama ekle — ilanların daha hızlı satar" }
          ];
          if (priceHint) checks.push({ ok: !priceHint.tooLow, good: "Fiyat piyasayla uyumlu", tip: `${translateCopy("Fiyatın piyasa medyanının", language)} (${moneyIn(priceHint.median, currency)}) ${translateCopy("çok altında — doğru mu?", language)}` });
          if (partnershipMode !== "none" && commissionType === "rate" && commissionNum > 0) checks.push({ ok: commissionNum >= suggestedRange[0], good: "Cazip komisyon", tip: `${translateCopy("Komisyon önerilen", language)} %${suggestedRange[0]}–%${suggestedRange[1]} ${translateCopy("aralığının altında — ortaklar daha az ilgilenebilir", language)}` });
          const strong = checks.filter((c) => c.ok).length;
          const ratio = strong / checks.length;
          const lvl = ratio >= 1 ? { lbl: "Güçlü", col: colors.success, soft: colors.successSoft } : ratio >= 0.5 ? { lbl: "İyi", col: colors.primaryDark, soft: colors.primarySoft } : { lbl: "İyileştirilebilir", col: colors.goldInk, soft: colors.goldSoft };
          return (
            <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 14, borderWidth: 1, gap: 10, padding: 14 }}>
              <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                <MaterialCommunityIcons name="gauge" size={16} color={lvl.col} />
                <Text style={{ color: colors.ink, flex: 1, fontSize: 13.5, fontWeight: "900" }}>{translateCopy("İlan gücü", language)}</Text>
                <View style={{ backgroundColor: lvl.soft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
                  <Text style={{ color: lvl.col, fontSize: 11.5, fontWeight: "900" }}>{translateCopy(lvl.lbl, language)}</Text>
                </View>
              </View>
              <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: 999, height: 6, overflow: "hidden" }}>
                <View style={{ backgroundColor: lvl.col, borderRadius: 999, height: "100%", width: `${Math.round(ratio * 100)}%` }} />
              </View>
              <View style={{ gap: 7 }}>
                {checks.map((c, i) => (
                  <View key={i} style={{ alignItems: "flex-start", flexDirection: "row", gap: 7 }}>
                    <MaterialCommunityIcons name={c.ok ? "check-circle" : "lightbulb-on-outline"} size={15} color={c.ok ? colors.success : colors.goldInk} style={{ marginTop: 1 }} />
                    <Text style={{ color: c.ok ? colors.muted : colors.ink, flex: 1, fontSize: 12, fontWeight: c.ok ? "600" : "700", lineHeight: 16 }}>{translateCopy(c.ok ? c.good : c.tip, language)}</Text>
                  </View>
                ))}
              </View>
            </View>
          );
        })() : null}

        {/* Footer — her zaman görünür: Taslak Olarak Kaydet (sol) + İlanı Yayınla (sağ) */}
        <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 12, justifyContent: "space-between" }}>
          <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Taslak Olarak Kaydet", language)} accessibilityState={{ disabled: publishing || videoStatus === "uploading", busy: publishing }} disabled={publishing || videoStatus === "uploading"} onPress={() => void publish(true)} style={({ pressed }) => ({ alignItems: "center", borderColor: colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 7, opacity: pressed ? 0.85 : 1, paddingHorizontal: 18, paddingVertical: 12 })}>
            <MaterialCommunityIcons name="content-save-outline" size={16} color={colors.muted} />
            <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "800" }}>{translateCopy("Taslak Olarak Kaydet", language)}</Text>
          </Pressable>
          {/* TIKLANABİLİR (disabled değil): eksik alan varsa sessizce kilitlenmek yerine
              basınca kırmızı işaretle + ilk eksiğe kaydır (guardRequiredFields). Yalnız
              yayın sürerken / moderasyon "block" iken gerçekten kilitli. */}
          <Pressable accessibilityRole="button" accessibilityLabel={translateCopy(publishing ? "Yayınlanıyor…" : "İlanı Yayınla", language)} accessibilityState={{ disabled: publishing || liveModeration?.level === "block", busy: publishing }} disabled={publishing || liveModeration?.level === "block"} testID="publish-submit" onPress={attemptPublish} style={{ alignItems: "center", backgroundColor: blockingIssues || liveModeration?.level === "block" ? colors.subtle : colors.primary, opacity: publishing ? 0.7 : 1, borderRadius: 10, flexDirection: "row", gap: 7, paddingHorizontal: 24, paddingVertical: 12 }}>
            <MaterialCommunityIcons name="check-decagram" size={17} color="#FFFFFF" /><Text style={{ color: "#FFFFFF", fontSize: 13.5, fontWeight: "900" }}>{publishing ? translateCopy("Yayınlanıyor…", language) : videoStatus === "uploading" ? translateCopy("Video yükleniyor…", language) : translateCopy("İlanı Yayınla", language)}</Text>
          </Pressable>
        </View>

        </View>{/* /SAĞ KOLON */}
      </View>{/* /iki kolon */}
    </View>
  );
}

// Sahibinden tarzı bölüm başlığı — ilan formunu mantıklı gruplara ayırır
// (25+ alanı düz bir yığın yerine: Başlık · Özellikler · Donanım · Fiyat · Açıklama).
function FormSection({ title, hint, icon, children }: { title: string; hint?: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; children: ReactNode }) {
  const { language } = useLanguage();
  return (
    <View style={{ gap: 12 }}>
      <View style={{ borderBottomColor: colors.line, borderBottomWidth: 1, gap: 3, paddingBottom: 9 }}>
        <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
          <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 8, height: 28, justifyContent: "center", width: 28 }}>
            <MaterialCommunityIcons name={icon} size={16} color={colors.primaryDark} />
          </View>
          <Text style={{ color: colors.ink, fontSize: 15.5, fontWeight: "900" }}>{translateCopy(title, language)}</Text>
        </View>
        {hint ? <Text style={{ color: colors.subtle, fontSize: 11.5, fontWeight: "600", marginLeft: 36 }}>{translateCopy(hint, language)}</Text> : null}
      </View>
      {children}
    </View>
  );
}

/** Alan altı kısa hata satırı. */
function InlineError({ text, testID }: { text: string; testID?: string }) {
  return <Text testID={testID} accessibilityRole="alert" style={{ color: colors.accent, fontSize: 12, fontWeight: "700", lineHeight: 17 }}>{text}</Text>;
}

function DField({ field, value, onChange, invalid, errorText }: { field: FieldDef; value: string | boolean | string[] | undefined; onChange: (v: string | boolean | string[]) => void; invalid?: boolean; errorText?: string }) {
  const { language } = useLanguage();
  // Hata, kullanıcı alanı TERK EDİNCE (blur) ya da yayın denemesinden sonra (invalid) gösterilir —
  // yazarken ("1.5" → "1.500") araya kırmızı uyarı girmez.
  const [touched, setTouched] = useState(false);
  const shownError = errorText && (invalid || touched) ? errorText : "";
  const wide = field.type === "textarea" || field.type === "multiselect";
  // Başlık/açıklama için karakter standardı (Sahibinden benzeri) + canlı sayaç.
  const charLimit = field.key === "title" ? LIMITS.title : field.key === "description" ? LIMITS.description : null;
  const charLen = charLimit ? String(value ?? "").length : 0;
  const selected = Array.isArray(value) ? value : [];
  if (field.key === "title") return <View style={{ flexBasis: 230, flexGrow: 1, minWidth: 0 }}><ListingTitleInput value={String(value ?? "")} onChange={onChange} invalid={invalid} placeholder={field.placeholder} /></View>;
  return (
    // data-field: "İlanı Yayınla"ya basınca ilk EKSİK alana kaydırmak için hedef (web).
    <View dataSet={{ field: field.key }} style={{ flexBasis: wide ? "100%" : 230, flexGrow: 1, gap: 6, minWidth: 0 }}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
        <Text style={{ color: invalid || shownError ? colors.accent : colors.muted, flex: 1, fontSize: 12.5, fontWeight: "800" }}>{field.label}{field.required ? " *" : ""}{field.suffix ? ` (${field.suffix})` : ""}{field.type === "multiselect" && selected.length ? ` · ${selected.length} ${translateCopy("seçili", language)}` : ""}</Text>
        {charLimit ? <Text style={{ color: charLen > charLimit.max || (charLen > 0 && charLen < charLimit.min) ? colors.accent : colors.subtle, fontSize: 11, fontWeight: "700" }}>{charLen}/{charLimit.max}</Text> : null}
      </View>
      {field.type === "multiselect" ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {(field.options ?? []).map((opt) => {
            const on = selected.includes(opt);
            return (
              <Pressable key={opt} onPress={() => onChange(on ? selected.filter((x) => x !== opt) : [...selected, opt])} style={{ alignItems: "center", backgroundColor: on ? colors.primarySoft : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, minHeight: 44, paddingHorizontal: 13, paddingVertical: 8 }}>
                {on ? <MaterialCommunityIcons name="check" size={13} color={colors.primaryDark} /> : null}
                <Text style={{ color: on ? colors.primaryDark : colors.ink, flexShrink: 1, fontSize: 12.5, fontWeight: on ? "800" : "600" }}>{opt}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : field.type === "bool" ? (
        <Pressable accessibilityRole="switch" accessibilityState={{ checked: value === true }} onPress={() => onChange(!(value === true))} style={{ alignItems: "center", flexDirection: "row", gap: 10, minHeight: 44 }}>
          <View style={{ alignItems: value === true ? "flex-end" : "flex-start", backgroundColor: value === true ? colors.primary : colors.line, borderRadius: 999, height: 30, justifyContent: "center", paddingHorizontal: 3, width: 54 }}><View style={{ backgroundColor: "#FFFFFF", borderRadius: 999, height: 24, width: 24 }} /></View>
          <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "700" }}>{value === true ? translateCopy("Evet", language) : translateCopy("Hayır", language)}</Text>
        </Pressable>
      ) : field.type === "select" ? (
        // Kısa-opsiyonlu select (Durum, çekiş, kabin… ≤4) → ÇİP (mockup'taki gibi: İkinci El / Yenilenmiş).
        // Uzun listeler (marka/model/yıl…) dropdown kalır.
        (field.options ?? []).length > 0 && (field.options ?? []).length <= 4 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
            {(field.options ?? []).map((opt) => {
              const on = String(value ?? "") === opt;
              return (
                <Pressable key={opt} onPress={() => onChange(opt)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ alignItems: "center", backgroundColor: on ? colors.primarySoft : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: on ? 2 : 1, flexDirection: "row", gap: 5, minHeight: 44, paddingHorizontal: 14, paddingVertical: 8 }}>
                  {on ? <MaterialCommunityIcons name="check" size={13} color={colors.primaryDark} /> : null}
                  <Text style={{ color: on ? colors.primaryDark : colors.ink, flexShrink: 1, fontSize: 12.5, fontWeight: on ? "800" : "600" }}>{opt}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <DSelect label="" value={String(value ?? "")} options={field.options ?? []} onChange={onChange} placeholder={translateCopy("Seçin", language)} />
        )
      ) : (
        <TextInput
          testID={`field-${field.key}`}
          accessibilityLabel={field.label}
          value={String(value ?? "")}
          onChangeText={onChange}
          onBlur={() => setTouched(true)}
          keyboardType={field.type === "number" ? "numeric" : "default"}
          multiline={wide}
          maxLength={charLimit ? charLimit.max : undefined}
          placeholder={field.key === "title" ? (field.placeholder || `En az ${LIMITS.title.min} karakter — kısa ve net başlık`) : field.placeholder}
          placeholderTextColor={colors.subtle}
          style={{ backgroundColor: colors.surfaceAlt, borderColor: invalid || shownError ? colors.accent : colors.line, borderRadius: 11, borderWidth: 1, color: colors.ink, fontSize: 14, minHeight: wide ? 84 : 46, paddingHorizontal: 12, paddingVertical: wide ? 10 : 8, textAlignVertical: wide ? "top" : "center" }}
        />
      )}
      {shownError ? <InlineError testID={`error-${field.key}`} text={translateCopy(shownError, language)} /> : null}
    </View>
  );
}

/** Kademeli kategori açılır menüleri (mockup): her seviye bir dropdown — Kategori ▾ / Alt ▾ / Alt ▾…
 *  Yaprağa (çocuğu olmayan düğüm) inince durur. Eski sürükle-sütun seçicinin yerine geldi. */
function CategoryDropdowns({ value, onChange, presetFormKey }: { value: CategoryNode[]; onChange: (path: CategoryNode[]) => void; presetFormKey?: string }) {
  const { language } = useLanguage();
  const isWideWeb = useIsWideWeb();
  const { categoryTree } = useStore();
  useEffect(() => {
    if (presetFormKey && value.length === 0) {
      const root = categoryTree.find((n) => n.formKey === presetFormKey);
      if (root) onChange([root]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetFormKey]);
  const levels: Array<{ options: CategoryNode[]; selected?: CategoryNode }> = [];
  let opts = categoryTree;
  for (let i = 0; i < 8; i++) {
    const sel = value[i];
    levels.push({ options: opts, selected: sel });
    if (!sel || !sel.children || sel.children.length === 0) break;
    opts = sel.children;
  }
  const pick = (idx: number, label: string) => {
    const node = levels[idx].options.find((o) => o.label === label);
    const next = value.slice(0, idx);
    if (node) next.push(node);
    onChange(next);
  };
  // AĞAÇ GENELİ ARAMA: 6800+ yaprak yalnız seviye seviye açılır menüyle bulunabiliyordu (arama
  // sadece açık listenin İÇİNDEydi). Sonuç tam yolu tek dokunuşla seçer; dal ise o seviyeye
  // kadar doldurur, kullanıcı kalan alt kategoriyi aşağıdan seçer.
  const [query, setQuery] = useState("");
  const results = useMemo(() => searchCategoryTree(categoryTree, query, 10), [categoryTree, query]);
  const complete = isLeafCategoryPath(value);
  return (
    <View style={{ gap: 10 }}>
      <View style={{ gap: 6 }}>
        {/* ODAK HALKASI: alanın KENDİSİ yuvarlak kutudur (ikon/temizle üstüne bindirilir). Eskiden kenarlık
            dış sarmalayıcıdaydı, içteki çıplak input odaklanınca yuvarlak kutunun İÇİNDE köşeli ikinci bir
            çerçeve çiziliyordu (mobil-web'de "yanlış kutu"). Artık halka kutunun köşelerini izler. */}
        <View style={{ justifyContent: "center" }}>
          <TextInput
            testID="listing-category-search"
            accessibilityLabel={translateCopy("Kategori ara", language)}
            value={query}
            onChangeText={setQuery}
            placeholder={translateCopy(isWideWeb ? "Kategori ara: iPhone, koltuk, araba, arsa…" : "Kategori ara: iPhone, araba…", language)}
            placeholderTextColor={colors.subtle}
            autoCorrect={false}
            style={{ backgroundColor: colors.surfaceAlt, borderColor: query ? colors.primary : colors.line, borderRadius: 11, borderWidth: 1, color: colors.ink, fontSize: 16, minHeight: 48, minWidth: 0, paddingLeft: 40, paddingRight: query ? 44 : 12, paddingVertical: 8 }}
          />
          <View style={{ left: 12, pointerEvents: "none", position: "absolute" }}><MaterialCommunityIcons name="magnify" size={19} color={colors.subtle} /></View>
          {query ? <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Aramayı temizle", language)} onPress={() => setQuery("")} hitSlop={10} style={{ alignItems: "center", height: 44, justifyContent: "center", position: "absolute", right: 2, width: 40 }}><MaterialCommunityIcons name="close-circle" size={18} color={colors.muted} /></Pressable> : null}
        </View>
        {query.trim().length >= 2 ? (
          <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 11, borderWidth: 1, overflow: "hidden" }}>
            {results.length === 0 ? (
              <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600", padding: 13 }}>{translateCopy("Bu aramada kategori bulunamadı. Aşağıdan seviye seviye seçebilirsin.", language)}</Text>
            ) : results.map((p, i) => {
              const last = p[p.length - 1];
              return (
                <Pressable key={p.map((n) => n.key).join("/")} accessibilityRole="button" onPress={() => { onChange(p); setQuery(""); }} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.surfaceAlt : "transparent", borderTopColor: colors.line, borderTopWidth: i === 0 ? 0 : 1, flexDirection: "row", gap: 8, minHeight: 48, paddingHorizontal: 13, paddingVertical: 9 })}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: colors.ink, fontSize: 13.5, fontWeight: "800" }}>{translateCopy(last.label, language)}</Text>
                    {p.length > 1 ? <Text style={{ color: colors.subtle, fontSize: 11.5, fontWeight: "600", lineHeight: 16 }}>{p.slice(0, -1).map((n) => translateCopy(n.label, language)).join(" › ")}</Text> : null}
                  </View>
                  {last.children && last.children.length ? <MaterialCommunityIcons name="chevron-right" size={18} color={colors.subtle} /> : null}
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>
      {/* SEÇİLEN TAM YOL: kırıntıya dokun → o seviyeye dön (altındaki seçimler kalkar). */}
      {value.length ? (
        <View testID="listing-category-path" style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
          {value.map((n, i) => (
            <View key={n.key} style={{ alignItems: "center", flexDirection: "row", gap: 4, maxWidth: "100%" }}>
              {i > 0 ? <Text style={{ color: colors.subtle, fontSize: 12.5 }}>›</Text> : null}
              <Pressable accessibilityRole="button" disabled={i === value.length - 1} onPress={() => onChange(value.slice(0, i + 1))} hitSlop={6} style={{ flexShrink: 1 }}>
                <Text style={{ color: i === value.length - 1 ? colors.primaryDark : colors.primary, fontSize: 12.5, fontWeight: i === value.length - 1 ? "900" : "700" }}>{translateCopy(n.label, language)}</Text>
              </Pressable>
            </View>
          ))}
          {complete ? <MaterialCommunityIcons name="check-circle" size={15} color={colors.primary} /> : null}
          <Pressable accessibilityRole="button" onPress={() => onChange(value.slice(0, -1))} hitSlop={6} style={{ marginLeft: 6, minHeight: 28, justifyContent: "center" }}>
            <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "800", textDecorationLine: "underline" }}>{translateCopy("Bir seviye geri", language)}</Text>
          </Pressable>
        </View>
      ) : null}
      {/* HIZLI SEÇİM: hiçbir şey seçilmemişken ana kategoriler simgeli kutular (tek dokunuş). Açılır liste
          ve arama aşağıda/yukarıda aynen durur; kutu yalnız ilk seviyeyi doldurur. */}
      {value.length === 0 && !query.trim() ? (
        <View testID="listing-category-tiles" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {categoryTree.map((node) => (
            <Pressable key={node.key} accessibilityRole="button" accessibilityLabel={translateCopy(node.label, language)} onPress={() => onChange([node])} style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 12, borderWidth: 1, flexBasis: isWideWeb ? 150 : 140, flexDirection: "row", flexGrow: 1, gap: 9, minHeight: 52, minWidth: 0, paddingHorizontal: 11, paddingVertical: 8 }}>
              <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 9, height: 32, justifyContent: "center", width: 32 }}>
                <MaterialCommunityIcons name={getCategoryIcon(node.label)} size={18} color={colors.primaryDark} />
              </View>
              <Text numberOfLines={2} style={{ color: colors.ink, flex: 1, fontSize: 12.5, fontWeight: "800", lineHeight: 16, minWidth: 0 }}>{translateCopy(node.label, language)}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    <View testID="listing-category-levels" style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
      {levels.map((lvl, i) => (
        <View key={i} style={{ flexBasis: 190, flexGrow: 1, minWidth: 0, zIndex: 40 - i }}>
          <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800", marginBottom: 6 }}>{i === 0 ? translateCopy("Kategori", language) : translateCopy("Alt kategori", language)}{i === 0 ? " *" : ""}</Text>
          <DSelect label="" value={lvl.selected?.label ?? ""} options={lvl.options.map((o) => o.label)} onChange={(v) => pick(i, v)} placeholder={translateCopy(i === 0 ? "Kategori seç" : "Alt kategori seç", language)} />
        </View>
      ))}
    </View>
    </View>
  );
}

function DSelect({ label, value, options, onChange, placeholder }: { label: string; value: string; options: string[]; onChange: (v: string) => void; placeholder?: string }) {
  const { language } = useLanguage();
  const isWideWeb = useIsWideWeb();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // ÇAPALI AÇILIR LİSTE: liste artık AKIŞTA değil. Eskiden inline açılıyor, altındaki
  // her şeyi AŞAĞI İTİYORDU; kutu ekranın altındaysa liste görünür alanın dışında
  // kalıyordu (çözüm "sayfayı listeye kaydır"dı — istenmeyen davranış). Artık ticari
  // sitelerdeki gibi tetikleyicinin ÜSTÜNDE katman olarak açılır; yer yoksa yukarı açar.
  const { ref: anchorRef, rect: anchorRect, measure } = useAnchor(open);
  const searchable = options.length >= 12;
  const shown = searchable && query.trim()
    ? options.filter((o) => o.toLocaleLowerCase("tr-TR").includes(query.toLocaleLowerCase("tr-TR").trim()))
    : options;
  return (
    <View style={{ gap: label ? 6 : 0 }}>
      {label ? <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{label}</Text> : null}
      <View ref={anchorRef} collapsable={false} onLayout={measure}>
        <Pressable onPress={() => { if (open) { setOpen(false); return; } measure(); setQuery(""); setOpen(true); }} style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: open ? colors.primary : colors.line, borderRadius: 11, borderWidth: 1, flexDirection: "row", gap: 8, minHeight: 46, paddingHorizontal: 12 }}>
          <Text style={{ color: value ? colors.ink : colors.subtle, flex: 1, fontSize: 13.5, fontWeight: value ? "700" : "500" }}>{value || placeholder || translateCopy("Seçin", language)}</Text>
          <MaterialCommunityIcons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
        </Pressable>
      </View>
      {/* DAR EKRAN (native + telefon TARAYICISI): alttan açılan seçim sayfası. Eskiden koşul
          `Platform.OS !== "web"` idi → mobil-web'de marka/yakıt/durum select'leri küçük çapalı
          popover + autoFocus arama açıyordu; klavye açılınca viewport değişip liste sıçruyordu
          (form içi "klavye açılınca kayma" şikayeti). Artık il/ilçe seçici gibi alttan sayfa. */}
      {Platform.OS !== "web" || !isWideWeb ? (
        <OptionSheet
          visible={open}
          title={label || placeholder || translateCopy("Seçin", language)}
          options={options}
          value={value}
          onSelect={onChange}
          onClose={() => setOpen(false)}
        />
      ) : (
        <AnchoredDropdown visible={open} anchor={anchorRect} onClose={() => setOpen(false)} maxHeight={300} minWidth={200}>
          {searchable ? (
            <View style={{ alignItems: "center", borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: "row", gap: 8, paddingHorizontal: 12 }}>
              <MaterialCommunityIcons name="magnify" size={17} color={colors.muted} />
              <TextInput value={query} onChangeText={setQuery} autoFocus placeholder={translateCopy("Ara…", language)} placeholderTextColor={colors.subtle} style={{ color: colors.ink, flex: 1, fontSize: 13.5, minHeight: 40, paddingVertical: 8 }} />
            </View>
          ) : null}
          <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {shown.length === 0 ? (
              <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600", padding: 14 }}>{translateCopy("Sonuç yok.", language)}</Text>
            ) : null}
            {shown.map((o) => (
              <Pressable key={o} onPress={() => { onChange(o); setOpen(false); }} style={({ pressed }) => ({ backgroundColor: pressed || o === value ? colors.surfaceAlt : "transparent", borderBottomColor: colors.line, borderBottomWidth: 1, paddingHorizontal: 12, paddingVertical: 11 })}>
                <Text style={{ color: o === value ? colors.primaryDark : colors.ink, fontSize: 13, fontWeight: o === value ? "800" : "600" }}>{o}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </AnchoredDropdown>
      )}
    </View>
  );
}

function PreviewRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ alignItems: "center", borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: "row", gap: 10, paddingVertical: 8 }}>
      <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "700", width: 140 }}>{label}</Text>
      <Text style={{ color: colors.ink, flex: 1, fontSize: 12.5, fontWeight: "800" }}>{value}</Text>
    </View>
  );
}
