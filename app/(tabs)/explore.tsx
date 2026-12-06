import { LISTING_GRID_PHOTO_RATIO, LISTING_GRID_BODY_HEIGHT, cardPriceFontSize, marketplaceCardGrid } from "@/lib/card-layout";
import { listingInCategoryNode, listingRootNode } from "@/lib/category-match";
import { ListingCommission } from "@/components/listing-commission";
import { CompactFilterPanel, CompactFilterSection, FilterGroup, FilterOptionGrid, FilterSegments, FilterToggleRow } from "@/components/compact-filter-panel";
import { filterRangeError, serializePriceRange } from "@/lib/filter-numbers";
import { listingNumberInput } from "@/lib/listing-numbers";
import { sameSearchFilters } from "@/lib/search-filter-equality";
import { HorizontalScroll } from "@/components/horizontal-scroll";
import { CompactFooter } from "@/components/compact-footer";
import { RetryNotice } from "@/components/retry-notice";
import { displayListingTitle } from "@/lib/listing-title";
import { isMobileApp } from "@/lib/mobile-app";
import { MobileCatalogue } from "@/components/mobile/catalogue";
import { MobileDiscovery } from "@/components/mobile/discovery";
import { ExploreMosaic } from "@/components/explore-mosaic";
import { MaterialCommunityIcons } from "@/components/icons";
import { Link, useLocalSearchParams, useRouter } from "expo-router";
import Head from "@/components/head";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal, NativeScrollEvent, NativeSyntheticEvent, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View, useWindowDimensions, type ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BrandFilter } from "@/components/brand-filter";
import { colors } from "@/components/colors";
import { ListingCard } from "@/components/listing-card";
import { PressLink } from "@/components/ui";
import { MarketplaceRetry } from "@/components/marketplace-retry";
import { SafeRemoteImage } from "@/components/safe-remote-image";
import { categoryChipLabel, listingCategories } from "@/lib/categories";
import { useCompare } from "@/lib/compare";
import { getFormSchema, matchCategoryByName, resolveFormKey, topCategories, type CategoryNode, type FieldDef } from "@/lib/category-tree";
import { NUM_RANGE_FILTERS } from "@/lib/filter-fields";
import { AnchoredDropdown, useAnchor } from "@/components/anchored-dropdown";
import { SkeletonGrid } from "@/components/skeleton";
import { commissionAmount, commissionRatePct, groupThousands, money, moneyCompact, moneyIn } from "@/lib/format";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useIsWideWeb } from "@/lib/layout";
import { searchKey } from "@/lib/locale";
import { scoreListing } from "@/lib/search";
import { useSavedSearches, type SavedFilters, type SavedSearch } from "@/lib/saved-searches";
import { LocationSelector, type LocationValue } from "@/components/location-selector";
import { districtsOfProvince, getDistrict, getProvince, locKey, matchesLocationFilter, provinces } from "@/lib/locations";
import { fetchListingsByCategory, searchListings } from "@/lib/supabase-data";
import { displayText } from "@/lib/text";
import type { Listing, User } from "@/lib/types";
import { useStore } from "@/lib/use-store";
import { CATALOGUE_TOTAL_CAP, catalogueCountLabel, catalogueRanges, useCatalogueFill, useServerCatalogue, type WebCatalogueSort } from "@/lib/web-catalogue";

type FeedFilter = "all" | "open" | "hot" | "new" | "commission";
type SortMode = "recommended" | "priceAsc" | "priceDesc" | "commission" | "commissionRate" | "rating" | "new" | "mostViewed";

// Kategori-filtre sayısal aralık alanları (m²/km/yıl) — paylaşılan tek kaynak.
const EXPLORE_NUM_FILTERS = NUM_RANGE_FILTERS;
function collectDescendantLabels(node: CategoryNode): string[] {
  const out: string[] = [node.label];
  for (const c of node.children ?? []) out.push(...collectDescendantLabels(c));
  return out;
}
// Kategori-özel facet/sayısal filtreleri URL param'ından güvenle çöz (derin-link/kayıt).
function parseAttrParam(raw: string): Record<string, string[]> {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw) as unknown;
    if (!o || typeof o !== "object") return {};
    const out: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) if (Array.isArray(v) && v.length) out[k] = v.map(String);
    return out;
  } catch { return {}; }
}
function parseNumParam(raw: string): Record<string, { min: string; max: string }> {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw) as unknown;
    if (!o || typeof o !== "object") return {};
    const out: Record<string, { min: string; max: string }> = {};
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      if (v && typeof v === "object") {
        const min = String((v as { min?: unknown }).min ?? "");
        const max = String((v as { max?: unknown }).max ?? "");
        if (min || max) out[k] = { min, max };
      }
    }
    return out;
  } catch { return {}; }
}
const SORT_LABELS: Record<SortMode, string> = {
  recommended: "Önerilen",
  priceAsc: "Fiyat ↑",
  priceDesc: "Fiyat ↓",
  commission: "Kazanç",
  commissionRate: "Komisyon %",
  rating: "Puan",
  new: "En yeni",
  mostViewed: "En çok görüntülenen"
};
const SORT_ORDER: SortMode[] = ["recommended", "commission", "commissionRate", "new", "mostViewed", "priceAsc", "priceDesc", "rating"];
const INITIAL_EXPLORE_ITEMS = 20;
const EXPLORE_PAGE_SIZE = 16;

type ExploreMedia = {
  id: string;
  index: number;
  poster: string;
  type: "image" | "video";
  uri: string;
  listing: Listing;
  mediaCount?: number; // ilana ait toplam görsel/video (rozet: "1/5")
};

export default function ExploreScreen() {
  return isMobileApp ? <MobileExplore /> : <ExploreScreenLegacy />;
}
function MobileExplore() {
  const params = useLocalSearchParams<{q?:string;filters?:string;view?:string;province?:string}>();
  // `key` YOK: liste her ölçüt değişiminde (router.setParams → saved/q) yeniden mount oluyor, kaydırma
  // sıfırlanıyor ve `filters=1` rotada kaldığı için filtre paneli her seferinde yeniden açılıyordu.
  // MobileCatalogue q / saved / filters parametrelerini kendi effect'leriyle izler.
  return params.q || params.filters === "1" || params.view === "list" || params.province ? <MobileCatalogue tabbed /> : <MobileDiscovery />;
}

function ExploreScreenLegacy() {
  const { language, t } = useLanguage();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const params = useLocalSearchParams<{ q?: string; province?: string; district?: string; price?: string; comm?: string; rate?: string; rating?: string; featured?: string; stock?: string; verified?: string; open?: string; sort?: string; cat?: string; city?: string; tab?: string; attr?: string; num?: string }>();
  // Param değeri string | string[] gelebilir; tek değere indir.
  const sp = (v?: string | string[]) => (Array.isArray(v) ? v[0] ?? "" : v ?? "");
  const { findUser, listings, isFavorite, toggleFavorite, loadMoreMarketplace, marketplaceHasMore, marketplaceInitialLoading, marketplaceLoadingMore, marketplaceLoadFailed, retryMarketplace, isAuthenticated } = useStore();
  const { ids: compareIds, toggle: toggleCompare } = useCompare();
  const { items: savedSearches, add: addSaved, remove: removeSaved } = useSavedSearches();
  // Kaydedince ne olacağını söyle: girişliyse sunucu kayıtlı aramaya uyan YENİ ilanda bildirim yollar.
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const saveNoteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [seed, setSeed] = useState(1);
  // Filtre başlangıç durumu URL param'ından okunur → derin-linklenebilir/paylaşılabilir
  // filtreli sayfa (SEO). Değişince aşağıdaki senkron effect'i URL'e geri yazar.
  const [filter, setFilter] = useState<FeedFilter>(() => (["all", "commission", "open", "hot", "new"].includes(sp(params.tab)) ? (sp(params.tab) as FeedFilter) : "all"));
  const provinceId = useMemo(() => provinces.find((p) => p.slug === params.province)?.id, [params.province]);
  const districtId = useMemo(() => districtsOfProvince(provinceId).find((d) => d.slug === params.district)?.id, [provinceId, params.district]);
  const [city, setCity] = useState(() => sp(params.city)); // mobile-only exact city filter
  const [minCommission, setMinCommission] = useState(() => Number(sp(params.comm)) || 0);
  const [priceRange, setPriceRange] = useState(() => sp(params.price));
  const [stockFilter, setStockFilter] = useState(() => (sp(params.stock) === "in" || sp(params.stock) === "low" ? sp(params.stock) : ""));
  // Kategori-özel filtre: üst kategori seç → şemasından facet (Yakıt/Isıtma…) +
  // sayısal aralık (m²/km/yıl) filtreleri gelir. /kategori/[slug] ile aynı motor.
  // Çok seviyeli kategori yolu (Emlak > Konut > Satılık > Daire …), node key dizisi.
  const [catPath, setCatPath] = useState<string[]>(() => (sp(params.cat) ? sp(params.cat).split(">").filter(Boolean) : []));
  const [attrFilters, setAttrFilters] = useState<Record<string, string[]>>(() => parseAttrParam(sp(params.attr)));
  const [numRange, setNumRange] = useState<Record<string, { min: string; max: string }>>(() => parseNumParam(sp(params.num)));
  const [statusOpen, setStatusOpen] = useState(() => sp(params.open) === "1");
  const [showMobileFilters, setShowMobileFilters] = useState(false); // mobilde filtre panelini aç/kapat
  const [showSortSheet, setShowSortSheet] = useState(false); // mobilde sıralama seçim alt-sayfası
  // Mobilde "Kategoriye göre filtrele" varsayılan KAPALI: ~18 kategori çipi ilanları
  // ekranın çok altına itiyordu. Kategori seçiliyken açık kalır (drill filtreleri görünsün).
  const [catFilterOpen, setCatFilterOpen] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>(() => (["priceAsc", "priceDesc", "commission", "commissionRate", "rating", "new", "mostViewed"].includes(sp(params.sort)) ? (sp(params.sort) as SortMode) : "recommended"));
  const [onlyVerified, setOnlyVerified] = useState(() => sp(params.verified) === "1");
  // Ana sayfa filtre paritesi: komisyon ORANI (%), satıcı puanı, öne çıkanlar.
  const [minRate, setMinRate] = useState(() => Number(sp(params.rate)) || 0);
  const [minRating, setMinRating] = useState(() => Number(sp(params.rating)) || 0);
  const [onlyFeatured, setOnlyFeatured] = useState(() => sp(params.featured) === "1");
  // Kategori-özel filtreler çok kalabalık olabiliyor (Emlak: 7 sayısal + 10+ facet)
  // → dar yan panelde sonsuz uzuyordu. Varsayılan KATLI; "tümünü göster" ile açılır.
  const [catFiltersExpanded, setCatFiltersExpanded] = useState(false);
  const [productVisible, setProductVisible] = useState(20);
  const [visibleCount, setVisibleCount] = useState(INITIAL_EXPLORE_ITEMS);
  // Sunucu-tarafli arama: q girilince tum katalogda arar (yuklu 90 ile sinirli
  // degil). Bos q -> null (mevcut istemci davranisi).
  const [serverResults, setServerResults] = useState<Listing[] | null>(null);
  const [serverOwners, setServerOwners] = useState<Record<string, User>>({});
  const [serverOffset, setServerOffset] = useState(0);
  const [serverHasMore, setServerHasMore] = useState(false);
  const [serverLoading, setServerLoading] = useState(false);
  const [serverFailure, setServerFailure] = useState<"initial" | "more" | null>(null);
  const [searchRetry, setSearchRetry] = useState(0);
  const searchRevision = useRef(0), searchPageLock = useRef(false);

  // ÖLÇEK (append-only): metin araması YOKKEN kategori filtresi bellek penceresini (MP_MAX=600)
  // süzüyordu → 1000+ ilanda kategori-filtre sonucu eksik/boş görünebilir. Aktif kategori +
  // marketplaceHasMore + metin-yok iken o kategorinin ilanlarını sunucudan çekip EKLE (dedupe).
  // Küçük katalogda (hepsi yüklü) tetiklenmez; text-search yolu ayrı (serverResults) — karışmaz.
  const [serverCat, setServerCat] = useState<{ listings: Listing[]; users: User[] }>({ listings: [], users: [] });
  const SERVER_PAGE = 40;
  const queryText = sp(params.q).replace(/\s+/g, " ").trim().slice(0, 120);

  // Seçili kategori düğümü + şeması + filtre alanları (facet/sayısal) + eşleşme etiketleri.
  // catPath'i düğüm zincirine çöz (üstten aşağı). Etkin düğüm = en derin seçili.
  const pathNodes = useMemo(() => {
    const out: CategoryNode[] = [];
    let level = topCategories();
    for (const key of catPath) {
      const found = level.find((n) => n.key === key);
      if (!found) break;
      out.push(found);
      level = found.children ?? [];
    }
    return out;
  }, [catPath]);
  const catNode = pathNodes[pathNodes.length - 1];
  // Mevcut seviyede inilebilecek alt düğümler (drill seçenekleri).
  const drillOptions = catNode?.children ?? [];
  const catSchema = useMemo(() => (catNode ? getFormSchema(resolveFormKey([catNode])) : undefined), [catNode]);
  const catFacets = useMemo<FieldDef[]>(() => (catSchema ? catSchema.fields.filter((f) => {
    const n = f.options?.length ?? 0;
    if (f.key === "seller") return false;
    if (f.key === "brand" && f.type === "select" && n > 16) return false; // marka ayrı aranabilir filtreye
    // Büyük listeler (İç Özellikler 46, CAR_COLORS…) artık düşmüyor: 12+ seçenekli facet
    // aranabilir/kaydırılabilir kutuda render edilir. Üst sınır 80.
    if (f.type === "select") return n >= 2 && n <= 80;
    if (f.type === "multiselect") return n >= 2 && n <= 80;
    return false;
  }) : []), [catSchema]);
  // Aranabilir bağımsız marka filtresi: seçenek sayısı facet sınırını (16) aşan
  // marka alanları (CAR_BRANDS ~74, PHONE_BRANDS 22…) chip-facet olarak sığmaz.
  const catBrandField = useMemo<FieldDef | undefined>(() => (catSchema ? catSchema.fields.find((f) => f.key === "brand" && f.type === "select" && (f.options?.length ?? 0) > 16) : undefined), [catSchema]);
  const catNums = useMemo(() => {
    if (!catSchema) return [] as Array<{ key: string; label: string; suffix?: string }>;
    const keys = new Set(catSchema.fields.map((f) => f.key));
    const seen = new Set<string>();
    return EXPLORE_NUM_FILTERS.filter((f) => keys.has(f.key) && !seen.has(f.label) && (seen.add(f.label), true));
  }, [catSchema]);

  // ÖLÇEK (sunucu kataloğu): kategori / herhangi bir filtre / varsayılan-dışı sıralama / arama
  // etkinken sonuçlar ve GERÇEK toplam SUNUCUDAN (mobile_catalogue_page) gelir; "daha fazla"
  // sonraki sunucu sayfasını ister. Hiçbiri etkin değilken eski store akışı sürer. Sunucunun
  // tüm ölçütleri karşılar; yerleşmiş sunucu sayfasında yerel süzme/sıralama yapılmaz.
  // Supabase yoksa / RPC hata verirse srv.fallback → aşağıdaki yerel süzme aynen çalışır.
  const srvPriceParts = priceRange ? priceRange.split("-") : [];
  const srvRanges = catalogueRanges(catNums, numRange);
  const srvTabSort: WebCatalogueSort = filter === "commission" ? "commission" : filter === "hot" ? "popular" : filter === "new" ? "newest" : "recommended";
  const srvSort: WebCatalogueSort = sortMode === "recommended" ? srvTabSort : sortMode === "new" ? "newest" : sortMode === "mostViewed" ? "popular" : sortMode;
  const srvQuery = queryText.length >= 2 ? queryText : "";
  const criteriaActive = Boolean(srvQuery) || Boolean(catNode) || provinceId != null || Boolean(city) || Boolean(priceRange) || minCommission > 0 || minRate > 0 || minRating > 0
    || onlyFeatured || statusOpen || Boolean(stockFilter) || onlyVerified || filter !== "all" || sortMode !== "recommended" || Object.keys(attrFilters).length > 0 || Object.keys(srvRanges).length > 0;
  const srv = useServerCatalogue({
    enabled: criteriaActive,
    criteria: {
      trail: pathNodes, query: srvQuery, priceMin: Number(srvPriceParts[0]) || null, priceMax: srvPriceParts[1] ? Number(srvPriceParts[1]) : null,
      provinceId, districtId, attrs: attrFilters, ranges: srvRanges, instant: statusOpen || filter === "open", onlyFeatured, sort: srvSort,
      minCommission, minRate, minRating, verified: onlyVerified, stock: stockFilter === "in" || stockFilter === "low" ? stockFilter : null, newerThanDays: filter === "new" ? 7 : undefined,
      city, trend: filter === "hot"
    },
    pageSize: SERVER_PAGE
  });
  // Sunucu araması kelime-bazlı + yazım hatası toleranslıdır; eski search_listings + yerel bulanık
  // arama yolu yalnız geri-dönüşte (RPC hatası / Supabase yok) çalışır.
  const useSrv = criteriaActive && srv.ready;
  // Sunucu sonucu geçerli ölçütlere aitse eşlenen süzmeler yerelde TEKRAR uygulanmaz; bayat
  // sonuçta (yeni ölçüt yüklenirken) hepsi yerelde uygulanır → anında geri bildirim.
  const srvFiltered = useSrv && srv.settled;
  const srvFallback = srv.fallback;
  const srvListings = srv.listings;
  const srvOwners = srv.owners;
  const srvBusy = criteriaActive && !srvFallback && (srv.loading || srv.loadingMore);
  const legacySearch = !criteriaActive || srvFallback;
  const ownerOf = useCallback((id: string) => srvOwners[id] ?? findUser(id), [srvOwners, findUser]);

  useEffect(() => {
    let alive = true;
    const revision = ++searchRevision.current;
    searchPageLock.current = false;
    setServerFailure(null);
    setServerResults(null);
    setServerOwners({});
    setServerOffset(0);
    setServerHasMore(false);
    if (queryText.length < 2 || !legacySearch) { setServerLoading(false); return; }
    setServerLoading(true);
    const priceParts = priceRange ? priceRange.split("-") : [];
    const minPrice = priceParts[0] ? Number(priceParts[0]) : undefined;
    const maxPrice = priceParts[1] ? Number(priceParts[1]) : undefined;
    const sort = sortMode === "priceAsc" || sortMode === "priceDesc" || sortMode === "commission" || sortMode === "new" ? sortMode : "new";
    const handle = setTimeout(() => {
      void (async () => {
        try {
          const res = await searchListings({ q: queryText, minPrice, maxPrice, openOnly: statusOpen, sort, offset: 0, limit: SERVER_PAGE });
          if (!alive || revision !== searchRevision.current) return;
          if (!res) throw new Error("Search unavailable");
          // An empty successful response can still use local Turkish/fuzzy matches.
          if (!res.listings.length) return;
          setServerResults(res.listings);
          setServerOwners(Object.fromEntries(res.users.map(u => [u.id, u])));
          setServerOffset(res.listings.length);
          setServerHasMore(res.listings.length >= SERVER_PAGE);
        } catch {
          if (alive && revision === searchRevision.current) setServerFailure("initial");
        } finally {
          if (alive && revision === searchRevision.current) setServerLoading(false);
        }
      })();
    }, 280);
    return () => { alive = false; clearTimeout(handle); if (searchRevision.current === revision) searchRevision.current++; };
  }, [queryText, priceRange, statusOpen, sortMode, searchRetry, legacySearch]);

  const loadMoreServer = (retry = false) => {
    if (!queryText || serverLoading || searchPageLock.current || !serverHasMore || serverFailure === "more" && !retry) return;
    const revision = searchRevision.current;
    searchPageLock.current = true;
    setServerLoading(true);
    setServerFailure(null);
    const priceParts = priceRange ? priceRange.split("-") : [];
    const minPrice = priceParts[0] ? Number(priceParts[0]) : undefined;
    const maxPrice = priceParts[1] ? Number(priceParts[1]) : undefined;
    const sort = sortMode === "priceAsc" || sortMode === "priceDesc" || sortMode === "commission" || sortMode === "new" ? sortMode : "new";
    void (async () => {
      try {
        const res = await searchListings({ q: queryText, minPrice, maxPrice, openOnly: statusOpen, sort, offset: serverOffset, limit: SERVER_PAGE });
        if (revision !== searchRevision.current) return;
        if (!res) throw new Error("Search unavailable");
        setServerOffset(o => o + res.listings.length);
        setServerHasMore(res.listings.length >= SERVER_PAGE);
        setServerOwners(prev => ({ ...prev, ...Object.fromEntries(res.users.map(u => [u.id, u])) }));
        setServerResults(prev => {
          const seen = new Set((prev ?? []).map(l => l.id));
          return [...(prev ?? []), ...res.listings.filter(l => !seen.has(l.id))];
        });
      } catch {
        if (revision === searchRevision.current) setServerFailure("more");
      } finally {
        if (revision === searchRevision.current) { searchPageLock.current = false; setServerLoading(false); }
      }
    })();
  };
  const searchNotice = serverFailure ? <RetryNotice message={serverFailure === "more" ? "Diğer arama sonuçları yüklenemedi. Mevcut sonuçlar korunuyor." : "Arama tamamlanamadı. Yüklü ilanlardaki eşleşmeleri görebilirsin; tüm sonuçlar için tekrar dene."} onRetry={() => serverFailure === "more" ? loadMoreServer(true) : setSearchRetry(v => v + 1)} busy={serverLoading}/> : serverLoading ? <Text accessibilityRole="progressbar" style={{ color: colors.muted, padding: 12 }}>{translateCopy("Arama sonuçları yükleniyor…", language)}</Text> : null;
  const serverCatUserById = useMemo(() => { const m = new Map<string, User>(); for (const u of serverCat.users) m.set(u.id, u); return m; }, [serverCat.users]);
  const resolveOwner = (id: string) => serverOwners[id] ?? srvOwners[id] ?? findUser(id) ?? serverCatUserById.get(id);
  const feedFilters: Array<{ key: FeedFilter; label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }> = [
    { key: "all", label: t("all"), icon: "grid" },
    { key: "commission", label: translateCopy("Yüksek komisyon", language), icon: "cash-plus" },
    { key: "open", label: t("instantPartner"), icon: "flash" },
    { key: "hot", label: t("trend"), icon: "fire" },
    { key: "new", label: t("newest"), icon: "clock-outline" }
  ];
  // Aktif filtre çipi ekran dışındaysa (Trend/Yeni yatay-kaydırmada sağda kalır — özellikle
  // ?tab=hot derin-linkinde) ona kaydır → hangi filtrenin aktif olduğu tek bakışta görünür.
  const feedScrollRef = useRef<ScrollViewInstance>(null);
  const chipX = useRef<Record<string, number>>({});
  useEffect(() => {
    const x = chipX.current[filter];
    if (x != null) feedScrollRef.current?.scrollTo({ x: Math.max(0, x - 12), animated: true });
  }, [filter]);
  // Aynı desen mobil kategori şeridi için: derin-link (?cat=vasita) veya kayıtlı-arama geri
  // yüklenince seçili kök kategori şeridin sağında/ekran-dışında kalabiliyordu → ona kaydır.
  const catScrollRef = useRef<ScrollViewInstance>(null);
  const catChipX = useRef<Record<string, number>>({});
  useEffect(() => {
    const key = catPath[0];
    const x = key ? catChipX.current[key] : undefined;
    if (x != null) catScrollRef.current?.scrollTo({ x: Math.max(0, x - 12), animated: true });
  }, [catPath]);
  const isWideWeb = useIsWideWeb();
  const insets = useSafeAreaInsets();
  // Hidrasyon güvenliği: SSG'de genişlik bilinmez → isWideWeb dalı sunucu/istemci
  // arasında uyuşmayıp React #418 üretiyordu. Mount'a kadar deterministik kabuk
  // göster (home ile aynı desen), sonra gerçek düzene geç.
  const [mountedGate, setMountedGate] = useState(false);
  useEffect(() => { setMountedGate(true); }, []);
  // tokens memoize edilir: activeListings useMemo bağımlılığı; her render'da yeni dizi
  // kimliği memo'yu geçersizleştirip ağır scoreListing'i tekrar koşturuyordu.
  const tokens = useMemo(() => searchKey(queryText).split(" ").filter(Boolean), [queryText]);
  // Mobilde temiz 2-sütun ürün-kartı grid'i (görsel üstte + okunur beyaz metin altta);
  // masaüstü zaten ListingCard kullanır. Sıkışık overlay-reel yerine premium kart.
  const gap = isWideWeb ? 12 : 10;
  const padding = isWideWeb ? 20 : 12;
  // İçerik standart 1280 genişlikte ortalanır; grid hesabı da bu genişliğe göre.
  const contentW = Math.min(width, 1280);

  const marketplaceListings = useMemo(() => {
    const visible = listings.filter((listing) => listing.status !== "draft" && listing.status !== "rejected" && listing.status !== "sold");
    return visible.length ? visible : listings;
  }, [listings]);

  const cities = useMemo(() => Array.from(new Set(marketplaceListings.map((l) => l.location))).sort((a, b) => a.localeCompare(b, "tr")), [marketplaceListings]);
  const provinceName = useMemo(() => (provinceId != null ? getProvince(provinceId)?.name : undefined), [provinceId]);
  const districtName = useMemo(() => (districtId != null ? getDistrict(districtId)?.name : undefined), [districtId]);
  // ÖLÇEK server-fetch (append-only): aktif kategori + daha çok ilan var + metin-arama YOK iken
  // o kategorinin ilanlarını sunucudan çek. mountedGate (post-mount → #418 güvenli); catNode?.slug
  // deps (stabil → sonsuz-fetch yok). Text-search yolu (queryText>=2) serverResults'ı kullanır, ayrı.
  useEffect(() => {
    let alive = true;
    setServerCat({ listings: [], users: [] });
    if (!mountedGate || !catNode || !marketplaceHasMore || queryText.length >= 2 || !srvFallback) return;
    void fetchListingsByCategory(collectDescendantLabels(catNode)).then((r) => {
      if (alive && r) setServerCat(r);
    });
    return () => { alive = false; };
  }, [mountedGate, catNode?.slug, marketplaceHasMore, queryText, srvFallback]);
  const catLabelSet = useMemo(() => (catNode ? new Set(collectDescendantLabels(catNode).map((s) => s.toLocaleLowerCase("tr-TR").trim()).filter((s) => s.length > 2)) : null), [catNode]);
  // Üst kategori: seç/kaldır (tekrar basınca temizle). Alt seviyeye in / breadcrumb'a dön.
  const selectTop = (key: string) => { setCatPath((cur) => (cur.length === 1 && cur[0] === key ? [] : [key])); setAttrFilters({}); setNumRange({}); };
  const drillTo = (key: string) => { setCatPath((cur) => [...cur, key]); setAttrFilters({}); setNumRange({}); };
  const crumbTo = (i: number) => { setCatPath((cur) => cur.slice(0, i + 1)); setAttrFilters({}); setNumRange({}); };
  const toggleAttr = (key: string, val: string) => setAttrFilters((s) => { const cur = s[key] ?? []; const next = cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val]; const copy = { ...s }; if (next.length) copy[key] = next; else delete copy[key]; return copy; });
  const setNum = (key: string, side: "min" | "max", v: string) => setNumRange((s) => ({ ...s, [key]: { min: s[key]?.min ?? "", max: s[key]?.max ?? "", [side]: v } }));
  const clearCatFilter = () => { setCatPath([]); setAttrFilters({}); setNumRange({}); };
  const clearAllFilters = () => { setPriceRange(""); setMinCommission(0); setMinRate(0); setMinRating(0); setOnlyFeatured(false); router.setParams({ province: undefined, district: undefined }); setStockFilter(""); setStatusOpen(false); setOnlyVerified(false); setFilter("all"); setCity(""); setSortMode("recommended"); clearCatFilter(); };

  // Kayıtlı arama: o anki filtre kümesini yakala + tıklanınca geri yükle.
  const currentFilters = (): SavedFilters => {
    const f: SavedFilters = {};
    if (provinceId != null) f.province = getProvince(provinceId)?.slug;
    if (districtId != null) f.district = getDistrict(districtId)?.slug;
    if (minRate > 0) f.rate = minRate;
    if (minRating > 0) f.rating = minRating;
    if (onlyVerified) f.verified = true;
    if (onlyFeatured) f.featured = true;
    if (filter !== "all") f.tab = filter;
    if (priceRange) f.price = priceRange;
    if (minCommission) f.comm = minCommission;
    if (catPath.length) f.cat = catPath.join(">");
    if (city) f.city = city;
    if (statusOpen) f.open = true;
    if (stockFilter) f.stock = stockFilter;
    if (sortMode && sortMode !== "recommended") f.sort = sortMode;
    if (Object.keys(attrFilters).length) f.attr = attrFilters;
    if (Object.keys(numRange).length) f.num = numRange;
    return f;
  };
  const hasSaveableFilter = Object.keys(currentFilters()).length > 0;
  // Sunucuya GÖNDERİLMEYEN (yalnızca istemcide uygulanan) filtreler. Bunlar aktifken
  // sunucu-sayfalama güvenilmez (getirilen sayfa tümden elenebilir) → "daha fazla yükle"
  // ölü görünür. Bu durumda sunucu-sayfalama butonu gizlenip ipucu gösterilir.
  const clientOnlyActive = minCommission > 0 || catPath.length > 0 || Boolean(stockFilter) || onlyVerified || Object.keys(attrFilters).length > 0 || Object.keys(numRange).length > 0;
  const isCurrentSaved = savedSearches.some((s) => (s.q ?? "").toLocaleLowerCase("tr-TR") === queryText.toLocaleLowerCase("tr-TR") && sameSearchFilters(s.f, currentFilters()));
  const applySaved = (s: SavedSearch) => {
    const f = s.f ?? {};
    setPriceRange(typeof f.price === "string" ? f.price : "");
    setMinCommission(typeof f.comm === "number" && Number.isFinite(f.comm) && f.comm > 0 ? f.comm : 0);
    setMinRate(typeof f.rate === "number" && Number.isFinite(f.rate) && f.rate > 0 ? f.rate : 0);
    setMinRating(typeof f.rating === "number" && Number.isFinite(f.rating) && f.rating > 0 && f.rating <= 5 ? f.rating : 0);
    setOnlyVerified(f.verified === true);
    setOnlyFeatured(f.featured === true);
    setFilter(["all", "commission", "open", "hot", "new"].includes(f.tab || "") ? f.tab as FeedFilter : "all");
    setCatPath(typeof f.cat === "string" ? f.cat.split(">").filter(Boolean) : []);
    setCity(typeof f.city === "string" ? f.city : "");
    setStatusOpen(f.open === true);
    setStockFilter(f.stock === "in" || f.stock === "low" ? f.stock : "");
    setSortMode(["priceAsc", "priceDesc", "commission", "commissionRate", "rating", "new", "mostViewed"].includes(f.sort || "") ? (f.sort as SortMode) : "recommended");
    setAttrFilters(f.attr && typeof f.attr === "object" ? f.attr : {});
    setNumRange(f.num && typeof f.num === "object" ? f.num : {});
    const province = provinces.find(p => p.slug === f.province);
    const district = districtsOfProvince(province?.id).find(d => d.slug === f.district);
    router.setParams({ q: s.q || undefined, province: province?.slug, district: district?.slug });
  };

  const hasPanelFilter = provinceId != null || Boolean(city) || minCommission > 0 || minRate > 0 || minRating > 0 || onlyFeatured || statusOpen || Boolean(priceRange) || Boolean(stockFilter) || onlyVerified || catPath.length > 0;
  // Aktif filtre SAYISI (rozet) — ana sayfa paritesi.
  const activeFilterCount = [provinceId != null, Boolean(city), minCommission > 0, minRate > 0, minRating > 0, onlyFeatured, statusOpen, Boolean(priceRange), Boolean(stockFilter), onlyVerified, catPath.length > 0].filter(Boolean).length
    + Object.keys(attrFilters).length + Object.keys(numRange).length;

  // Aktif filtre çipleri: seçili her filtre için tek-tek kaldırılabilir rozet (× ile).
  // Kullanıcı hangi filtrelerin açık olduğunu görür ve tek tıkla kaldırır.
  const activeChips: Array<{ key: string; label: string; onRemove: () => void }> = [];
  if (provinceId != null) activeChips.push({ key: "prov", label: getProvince(provinceId)?.name ?? "İl", onRemove: () => router.setParams({ province: undefined, district: undefined }) });
  if (districtId != null) activeChips.push({ key: "dist", label: getDistrict(districtId)?.name ?? "İlçe", onRemove: () => router.setParams({ district: undefined }) });
  if (city) activeChips.push({ key: "city", label: city, onRemove: () => setCity("") });
  if (priceRange) activeChips.push({ key: "price", label: formatPriceLabel(priceRange) ?? "Fiyat", onRemove: () => setPriceRange("") });
  if (minCommission > 0) activeChips.push({ key: "comm", label: `Ortak kazancı ${moneyIn(minCommission, "TRY")}+`, onRemove: () => setMinCommission(0) });
  if (minRate > 0) activeChips.push({ key: "rate", label: `Komisyon %${minRate}+`, onRemove: () => setMinRate(0) });
  if (minRating > 0) activeChips.push({ key: "rating", label: `Satıcı ★ ${minRating}+`, onRemove: () => setMinRating(0) });
  if (onlyFeatured) activeChips.push({ key: "feat", label: "Öne çıkan", onRemove: () => setOnlyFeatured(false) });
  if (stockFilter) activeChips.push({ key: "stock", label: stockFilter === "in" ? "Stokta var" : "Az stok", onRemove: () => setStockFilter("") });
  if (onlyVerified) activeChips.push({ key: "ver", label: "Onaylı satıcı", onRemove: () => setOnlyVerified(false) });
  if (statusOpen) activeChips.push({ key: "open", label: "Ortaklığa açık", onRemove: () => setStatusOpen(false) });
  if (catPath.length) activeChips.push({ key: "cat", label: catNode?.label ?? catPath[catPath.length - 1], onRemove: clearCatFilter });
  if (sortMode !== "recommended") activeChips.push({ key: "sort", label: `Sırala: ${SORT_LABELS[sortMode]}`, onRemove: () => setSortMode("recommended") });
  // Kategori-özel facet (Yakıt=Dizel…) + sayısal aralık (Km 0–100000) seçimleri de
  // kaldırılabilir çip olarak görünsün (eskiden yalnız panelde vardı, geri alması zordu).
  for (const [key, vals] of Object.entries(attrFilters)) {
    for (const v of vals) activeChips.push({ key: `attr-${key}-${v}`, label: v, onRemove: () => toggleAttr(key, v) });
  }
  for (const [key, r] of Object.entries(numRange)) {
    if (r?.min?.trim() || r?.max?.trim()) {
      const nf = EXPLORE_NUM_FILTERS.find((f) => f.key === key);
      activeChips.push({ key: `num-${key}`, label: `${translateCopy(nf?.label ?? key, language)}: ${r.min || "0"}–${r.max || "∞"}`, onRemove: () => setNumRange((s) => { const c = { ...s }; delete c[key]; return c; }) });
    }
  }

  function saveCurrentSearch() {
    addSaved(queryText, currentFilters());
    setSaveNote(isAuthenticated
      ? translateCopy("Kaydedildi. Bu aramaya uyan yeni ilan gelince bildirim göndereceğiz.", language)
      : translateCopy("Bu cihazda kaydedildi. Yeni ilan bildirimi için giriş yap.", language));
    if (saveNoteTimer.current) clearTimeout(saveNoteTimer.current);
    saveNoteTimer.current = setTimeout(() => setSaveNote(null), 7000);
  }
  // Masaüstü çubuğu: sıralama kendi menüsünde durduğu için çiplerde tekrar edilmez.
  const filterChips = activeChips.filter((c) => c.key !== "sort");

  // q girildiyse temel set sunucu sonuclari (tum katalog); degilse yuklu katalog.
  // serverResults (metin arama) varsa onu kullan; yoksa bellek + kategori-server ilanları (dedupe).
  const baseListings = useMemo(() => {
    if (useSrv) return srvListings;
    if (serverResults) return serverResults;
    if (serverCat.listings.length === 0) return marketplaceListings;
    const seen = new Set(marketplaceListings.map((l) => l.id));
    return [...marketplaceListings, ...serverCat.listings.filter((l) => !seen.has(l.id))];
  }, [useSrv, srvListings, serverResults, marketplaceListings, serverCat.listings]);

  const activeListings = useMemo(() => {
    const provKey = provinceName ? locKey(provinceName) : "";
    const distKey = districtName ? locKey(districtName) : "";
    // "Trend" GÖRELİ eşik: havuzun EN aktifine göre üst yarıyı gösterir → hiçbir zaman BOŞ
    // kalmaz. TUZAK (düzeltildi): eski `Math.max(6, maxHot*0.5)` SABİT 6 TABANI, düşük-aktiviteli
    // katalogda (her ilan <6 etkileşim) HİÇBİRİNİ geçirmiyordu → Trend çipi 0 sonuç veriyordu.
    // Sabit taban kaldırıldı; ayrıca görüntülenme (viewCount) de trend sinyaline katıldı —
    // lead/favori 0 olsa bile en çok bakılanlar trend sayılır. maxHot=0 → eşik 0 → hepsi geçer.
    const hotScore = (l: typeof baseListings[number]) => l.viewCount + l.leadCount + l.favoriteCount;
    const maxHot = filter === "hot" ? baseListings.reduce((mx, l) => Math.max(mx, hotScore(l)), 0) : 0;
    const hotThreshold = maxHot * 0.5;
    const nonText = baseListings.filter((listing) => {
      if (!srvFiltered && city && listing.location !== city) return false;
      // Yapısal id varsa kesin eşleşme; yoksa (eski ilan) serbest metne düş.
      // Alt-metin eşleştirmesi tek başına yanıltıcıydı (ör. "Van" ⊂ başka metinler).
      // Ortak yardımcı (lib/locations) — kategori ve ana sayfa da aynısını kullanır.
      if (!srvFiltered && !matchesLocationFilter(listing, provinceId, districtId)) return false;
      if (!srvFiltered && minCommission > 0 && commissionAmount(listing) < minCommission) return false;
      if (priceRange && !srvFiltered) {
        const [mn, mx] = priceRange.split("-");
        let min = Number(mn) || 0;
        let max = mx ? Number(mx) : Infinity;
        // URL/derin-link ile ters aralık (min>max) gelebilir → sonuç boş kalmasın, takas et.
        if (Number.isFinite(max) && min > max) { const t = min; min = max; max = t; }
        if (listing.price < min || listing.price > max) return false;
      }
      // Stok / anında-ortak / yeni: sunucu yolunda sunucuda (stock, instant, createdAfter).
      if (!srvFiltered && stockFilter === "in" && listing.stockCount <= 0) return false;
      if (!srvFiltered && stockFilter === "low" && (listing.stockCount > 5 || listing.stockCount <= 0)) return false;
      if (!srvFiltered && statusOpen && listing.partnershipMode !== "open") return false;
      if (!srvFiltered && filter === "open" && listing.partnershipMode !== "open") return false;
      // Trend: sunucu yolunda filters.trend (etkileşim > 0) + sort=popular; göreli eşik yalnız yerel yolda.
      if (!srvFiltered && filter === "hot" && hotScore(listing) < hotThreshold) return false;
      if (!srvFiltered && filter === "new" && !isNewListing(listing.createdAt)) return false;
      // Kategori-özel filtre: seçili kategori + facet (attribute) + sayısal aralık.
      if (catLabelSet && !srvFiltered) {
        // Kesin (tam) eşleşme: alt-metin eşleşmesi kategoriler arası sızıntı yapıyordu
        // (ör. Vasıta alt "Yat" ⊂ "Yatak" → mobilya, araç filtresine düşüyordu).
        const catMatch = catNode ? listingInCategoryNode(listing, catNode) : true;
        if (!catMatch) return false;
      }
      for (const key of Object.keys(attrFilters)) {
        const want = attrFilters[key];
        // Sunucu yolunda facet'ler sunucuda (attrs / attrsAny).
        if (srvFiltered) continue;
        const have = listing.attributes?.[key];
        const ok = Array.isArray(have) ? have.some((v) => want.includes(String(v))) : want.includes(String(have ?? ""));
        if (!ok) return false;
      }
      for (const nf of srvFiltered ? [] : catNums) {
        const r = numRange[nf.key];
        const mn = r?.min?.trim() ? Number(r.min) : null;
        const mx = r?.max?.trim() ? Number(r.max) : null;
        if (mn === null && mx === null) continue;
        // Özellik değeri yoksa aralık filtresi bu ilanı eler; ama değer=0 (ör. km=0
        // sıfır araç, yeni m²) geçerlidir — "yok" ile "0"ı karıştırma.
        const raw = listing.attributes?.[nf.key] ?? (nf.key === "grossM2" ? listing.attributes?.m2 : undefined);
        if (raw === undefined || raw === null || raw === "") return false;
        const val = Number(raw);
        if (!Number.isFinite(val)) return false;
        if (mn !== null && val < mn) return false;
        if (mx !== null && val > mx) return false;
      }
      // Yalnızca onaylı satıcı: activeListings'e taşındı ki mobil feed de (media tiles)
      // bu filtreyi uygulasın (önceden yalnız masaüstü productListings'te vardı).
      if (onlyVerified && !srvFiltered) {
        const owner = ownerOf(listing.ownerId);
        if (!(owner?.verifiedPhone || owner?.verifiedIdentity)) return false;
      }
      // Ana sayfa paritesi: komisyon ORANI, satıcı puanı, öne çıkanlar.
      if (!srvFiltered && minRate > 0 && commissionRatePct(listing) < minRate) return false;
      if (!srvFiltered && minRating > 0 && (ownerOf(listing.ownerId)?.rating ?? 0) < minRating) return false;
      if (!srvFiltered && onlyFeatured && !listing.featured) return false;
      return true;
    });

    // Sunucu yolu: metin eşleşmesi ve sıra sunucudan gelir (sayfalar eklenirken sıra korunur).
    if (useSrv) return nonText;

    // Metin sorgusu varsa: fuzzy (yazım-hata toleranslı) skorla, ALAKA sırasına diz.
    const filtered =
      tokens.length > 0
        ? nonText
            .map((l) => ({ l, s: scoreListing(l, ownerOf(l.ownerId)?.name, tokens) }))
            .filter((x) => x.s > 0)
            .sort((a, b) => b.s - a.s || Number(Boolean(b.l.featured)) - Number(Boolean(a.l.featured)))
            .map((x) => x.l)
        : nonText.sort((a, b) => (Number(Boolean(b.featured)) - Number(Boolean(a.featured))) || (filter === "commission" ? commissionAmount(b) - commissionAmount(a) : exploreScore(b, seed) - exploreScore(a, seed)));

    if (filtered.length || tokens.length > 0 || filter !== "all" || hasPanelFilter) return filtered;
    return baseListings.slice().sort((a, b) => exploreScore(b, seed) - exploreScore(a, seed));
  }, [useSrv, srvFiltered, baseListings, city, districtName, filter, ownerOf, hasPanelFilter, minCommission, minRate, minRating, onlyFeatured, onlyVerified, priceRange, provinceName, seed, statusOpen, stockFilter, tokens, catLabelSet, attrFilters, catNums, numRange]);

  const productListings = useMemo(() => {
    // onlyVerified artık activeListings'te uygulanıyor (mobil feed de kapsasın diye);
    // burada tekrar süzmeye gerek yok — yalnızca sıralama.
    // Sunucu yolunda sıra sunucudan gelir (tüm sıralamalar destekli) → yerelde yeniden sıralama yok.
    if (useSrv) return activeListings;
    const sorted = activeListings.slice();
    if (sortMode === "priceAsc") sorted.sort((a, b) => a.price - b.price);
    else if (sortMode === "priceDesc") sorted.sort((a, b) => b.price - a.price);
    else if (sortMode === "commission") sorted.sort((a, b) => commissionAmount(b) - commissionAmount(a));
    else if (sortMode === "commissionRate") sorted.sort((a, b) => commissionRatePct(b) - commissionRatePct(a));
    else if (sortMode === "rating") sorted.sort((a, b) => (ownerOf(b.ownerId)?.rating ?? 0) - (ownerOf(a.ownerId)?.rating ?? 0));
    else if (sortMode === "new") sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    else if (sortMode === "mostViewed") sorted.sort((a, b) => b.viewCount - a.viewCount);
    return sorted;
  }, [activeListings, sortMode, ownerOf, useSrv]);
  // "Yeni eklenen" = en yeni ilanlar (gerçek). Önceden en-az-stoklu 3 ilan sahte
  // "fırsat/geri sayım/son X stok" aciliyetiyle sunuluyordu — kaldırıldı.
  const topCommissionListings = useMemo(() => activeListings.slice().sort((a, b) => commissionAmount(b) - commissionAmount(a)).slice(0, 3), [activeListings]);
  // HATA DÜZELTMESİ: grid, maxWidth:1280 ortalı konteynerin İÇİNDE. Eskiden ham pencere
  // genişliği (width) kullanılıyordu → 1280'den geniş ekranlarda alan FAZLA hesaplanıp
  // kartlar şişiyor, satıra 2-3 kart sığıyor ve sağda düzensiz boşluk kalıyordu.
  // Artık contentW (=min(width,1280)) üzerinden → gerçek alan, doğru sütun sayısı.
  const sidebarWidth = 260;
  const productArea = contentW - padding * 2 - sidebarWidth - 24;
  // minCardWidth mobil ızgarayla (148) hizalandı: eskiden 175'ti ve 260px panelle birlikte
  // TABLET (834px) alanına yalnız 2 sütun sığıyordu — oysa dar telefonda (640px) 3 sütun
  // vardı (geniş ekran daha AZ sütun = tutarsız). 150 ile sütunlar pürüzsüz artar:
  // 834→3, 1024→4, 1280→5 (mobil 640→3 ile sürekli). Instagram-vari tutarlı akış.
  const productGrid = marketplaceCardGrid({ available: productArea, gap: 16, minCardWidth: 160, maxCardWidth: 210, minColumns: 2, maxColumns: 7 });

  // Mobil medya-feed'i de sıralamaya (sortMode) uysun: kaynağı önce sırala, sonra
  // media öğelerine aç. "recommended" → activeListings'in mevcut (alaka/öne çıkan) düzeni.
  const mediaSourceListings = useMemo(() => {
    if (useSrv) return activeListings;
    const arr = activeListings.slice();
    if (sortMode === "priceAsc") arr.sort((a, b) => a.price - b.price);
    else if (sortMode === "priceDesc") arr.sort((a, b) => b.price - a.price);
    else if (sortMode === "commission") arr.sort((a, b) => commissionAmount(b) - commissionAmount(a));
    else if (sortMode === "commissionRate") arr.sort((a, b) => commissionRatePct(b) - commissionRatePct(a));
    else if (sortMode === "rating") arr.sort((a, b) => (ownerOf(b.ownerId)?.rating ?? 0) - (ownerOf(a.ownerId)?.rating ?? 0));
    else if (sortMode === "new") arr.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    else if (sortMode === "mostViewed") arr.sort((a, b) => b.viewCount - a.viewCount);
    return arr;
  }, [activeListings, sortMode, ownerOf, useSrv]);

  // İLAN BAŞINA TEK KART. Eskiden her ilan HER GÖRSELİ için ayrı karta açılıyordu
  // (flatMap) → 5 fotoğraflı ürün gridde 5 kez tekrar ediyor, "{n} içerik" sayacı da
  // ilan sayısıyla uyuşmuyordu. Artık tek kart; ekstra görsel sayısı rozetle belirtilir
  // ve karta dokununca feed'de tüm medyada gezilebilir.
  const mediaItems = useMemo(() => {
    return mediaSourceListings.map((listing) => {
      const media = [listing.image, ...(listing.adAssets ?? [])]
        .map((item) => item?.trim())
        .filter((item): item is string => Boolean(item));
      const uniqueMedia = Array.from(new Set(media));
      const uri = uniqueMedia[0] ?? listing.image;
      return {
        id: `${listing.id}-media-0`,
        index: 0,
        poster: listing.image,
        type: (isVideoUri(uri) ? "video" : "image") as ExploreMedia["type"],
        uri,
        listing,
        mediaCount: uniqueMedia.length
      };
    });
  }, [mediaSourceListings]);

  const visibleMediaItems = mediaItems.slice(0, visibleCount);
  const mosaicListings = useMemo(() => visibleMediaItems.map((item) => item.listing), [visibleMediaItems]);
  const openListing = useCallback((l: Listing) => router.push({ pathname: "/listing/[id]", params: { id: l.id } }), [router]);
  const openCount = activeListings.filter((listing) => listing.partnershipMode === "open").length;
  // Ortalama komisyon oranı (%) — ortağın "bu kategoride kazanç var mı" sinyali.
  const avgRate = useMemo(() => {
    // 90 üstü oran geçersiz giriştir (sunucu artık reddediyor; eski birkaç kayıt ortalamayı %50+'ya çekiyordu).
    const rates = activeListings.map(commissionRatePct).filter((r) => r > 0 && r <= 90);
    return rates.length ? Math.round(rates.reduce((s, r) => s + r, 0) / rates.length) : 0;
  }, [activeListings]);
  // Sunucu toplamı gerçek toplamdır; yalnız sunucu üst sınırı aşılınca "100.000+" gösterilir.
  const srvExact = srv.total <= CATALOGUE_TOTAL_CAP;
  const countLabel = useSrv ? catalogueCountLabel(srv, srvExact, activeListings.length) : String(activeListings.length);
  const srvMoreBusy = useSrv && srv.loadingMore && productVisible >= activeListings.length;
  const srvNotice = useSrv && srv.failed ? <RetryNotice message="Diğer ilanlar yüklenemedi. Mevcut sonuçlar korunuyor." onRetry={srv.retry} busy={srv.loadingMore} /> : null;
  // Görünür adet (masaüstü "daha fazla göster" / mobil sonsuz kaydırma) yüklü ilanı aşınca ya da
  // yerel ek süzme sayfayı seyreltince sonraki sunucu sayfası çekilir.
  useCatalogueFill(srv, activeListings.length, isWideWeb ? productVisible : visibleCount);

  useEffect(() => {
    setVisibleCount(INITIAL_EXPLORE_ITEMS);
    setProductVisible(20);
    // Kategori-özel filtreler (catPath/attrFilters/numRange) de sayacı sıfırlamalı;
    // yoksa daraltılan sonuç kümesinde eski "daha fazla göster" sayacı takılı kalıyordu.
  }, [filter, queryText, city, minCommission, minRate, minRating, onlyFeatured, statusOpen, sortMode, onlyVerified, priceRange, stockFilter, catPath, attrFilters, numRange, provinceId, districtId]);

  function refresh() {
    setRefreshing(true);
    setSeed((value) => value + 1);
    setVisibleCount(INITIAL_EXPLORE_ITEMS);
    setTimeout(() => setRefreshing(false), 420);
  }

  // Filtre durumunu URL'e yaz → paylaşılabilir/derin-linklenebilir filtreli sayfa (SEO).
  // setParams mevcut param'larla birleşir (q/province/district korunur); undefined =
  // param'ı kaldır. Bağımlılık yalnızca filtre state'i → setParams'ın yol açtığı
  // yeniden-render effect'i TEKRAR tetiklemez (döngü olmaz; başlangıç state param'dan gelir).
  // İlk çizimde ATLANIR: başlangıç state'i zaten adresten okunuyor; açılışta setParams gezinme hazır
  // olmadan çağrılıp "navigation object hasn't been initialized" hatası veriyordu.
  const urlSyncReady = useRef(false);
  useEffect(() => {
    if (!urlSyncReady.current) { urlSyncReady.current = true; return; }
    router.setParams({
      price: priceRange || undefined,
      comm: minCommission > 0 ? String(minCommission) : undefined,
      rate: minRate > 0 ? String(minRate) : undefined,
      rating: minRating > 0 ? String(minRating) : undefined,
      featured: onlyFeatured ? "1" : undefined,
      stock: stockFilter || undefined,
      verified: onlyVerified ? "1" : undefined,
      open: statusOpen ? "1" : undefined,
      sort: sortMode !== "recommended" ? sortMode : undefined,
      cat: catPath.length ? catPath.join(">") : undefined,
      city: city || undefined,
      tab: filter !== "all" ? filter : undefined,
      // Kategori-özel filtreler de URL'e → "Otomobil, Dizel, 2018+" paylaşılabilir/derin-linklenebilir.
      attr: Object.keys(attrFilters).length ? JSON.stringify(attrFilters) : undefined,
      num: Object.keys(numRange).length ? JSON.stringify(numRange) : undefined
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceRange, minCommission, minRate, minRating, onlyFeatured, stockFilter, onlyVerified, statusOpen, sortMode, catPath, city, filter, attrFilters, numRange]);

  // KENAR-tetiklemeli: her scroll karesinde değil, dibe her yaklaşımda bir kez.
  const exploreLoadArmed = useRef(true);
  function loadMoreIfNeeded(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const distanceToBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height);
    if (distanceToBottom > 820) exploreLoadArmed.current = true;
    if (distanceToBottom < 520 && exploreLoadArmed.current) {
      exploreLoadArmed.current = false;
      setVisibleCount((current) => {
        // Sunucu yolu: üst sınır yüklü adet DEĞİL; istenen adet artar, useCatalogueFill sonraki
        // sunucu sayfasını çeker ve gelen ilanlar hemen görünür.
        if (useSrv) return srv.hasMore ? current + EXPLORE_PAGE_SIZE : Math.min(mediaItems.length, current + EXPLORE_PAGE_SIZE);
        const next = Math.min(mediaItems.length, current + EXPLORE_PAGE_SIZE);
        // Yüklü medya bitmeye yakınsa sonraki sayfayı çek (arama -> sunucu araması,
        // aksi halde katalog sayfasi).
        if (next >= mediaItems.length) {
          if (queryText && serverHasMore) loadMoreServer();
          else if (!queryText && marketplaceHasMore) loadMoreMarketplace();
        }
        return next;
      });
    }
  }

  // Kategoriye göre dinamik filtre — hem masaüstü (ürün-kartı) hem mobil (medya-feed)
  // düzeninde HER ZAMAN görünür. Üst kategori seç → şemasından sayısal aralık
  // (m²/km/yıl) + facet (Yakıt/Vites/Isıtma…) filtreleri gelir.
  const renderCatFilter = () => {
    // Mobilde: kategori seçili değilken varsayılan KAPALI (başlığa dokun → aç).
    // Masaüstünde ve kategori seçiliyken HER ZAMAN açık.
    // Mobilde HER ZAMAN katlanabilir ve varsayılan kapalı: kategori seçiliyken (ör. panelden "Ara" ile gelince)
    // alt kategori + m²/salon/… alanları ekranı kaplayıp ilanları görünmez yapıyordu. Kapalıyken seçili yol tek
    // satır görünür (bağlam kaybolmaz), ilanlar hemen altta.
    const collapsible = !isWideWeb;
    const bodyOpen = !collapsible || catFilterOpen;
    return (
    <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 14, borderWidth: 1, gap: bodyOpen ? 10 : 0, marginBottom: 12, marginHorizontal: isWideWeb ? 0 : padding, padding: 14 }}>
      <Pressable
        disabled={!collapsible}
        onPress={() => collapsible && setCatFilterOpen((v) => !v)}
        style={{ alignItems: "center", flexDirection: "row", gap: 8 }}
      >
        <MaterialCommunityIcons name="tune-variant" size={16} color={colors.primaryDark} />
        <Text style={{ color: colors.ink, flex: 1, fontSize: 14, fontWeight: "900" }}>{translateCopy("Kategoriye göre filtrele", language)}</Text>
        {catPath.length > 0 ? <Pressable onPress={clearCatFilter} hitSlop={8}><Text style={{ color: colors.primary, fontSize: 12, fontWeight: "900" }}>{translateCopy("Temizle", language)}</Text></Pressable> : null}
        {collapsible ? <MaterialCommunityIcons name={catFilterOpen ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} /> : null}
      </Pressable>
      {!bodyOpen && pathNodes.length ? (
        <Pressable accessibilityRole="button" onPress={() => setCatFilterOpen(true)} style={{ marginTop: 6 }}>
          <Text numberOfLines={1} style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{pathNodes.map((n) => translateCopy(n.label, language)).join(" › ")}</Text>
          <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600", marginTop: 2 }}>{translateCopy("Alt kategori ve detaylı filtreler için dokun", language)}</Text>
        </Pressable>
      ) : null}
      {!bodyOpen ? null : (<>

      {/* Breadcrumb: Tümü > Emlak > Konut > … (tıklayınca o seviyeye dön) */}
      {pathNodes.length > 0 ? (
        <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
          <Pressable onPress={clearCatFilter} hitSlop={6}><Text style={{ color: colors.muted, fontSize: 12, fontWeight: "800" }}>{translateCopy("Tümü", language)}</Text></Pressable>
          {pathNodes.map((n, i) => (
            <View key={n.key} style={{ alignItems: "center", flexDirection: "row", gap: 4 }}>
              <MaterialCommunityIcons name="chevron-right" size={14} color={colors.subtle} />
              <Pressable onPress={() => crumbTo(i)} hitSlop={6}><Text style={{ color: i === pathNodes.length - 1 ? colors.primaryDark : colors.muted, fontSize: 12, fontWeight: i === pathNodes.length - 1 ? "900" : "800" }}>{translateCopy(n.label, language)}</Text></Pressable>
            </View>
          ))}
        </View>
      ) : null}
      {/* Seçilebilir seviye. TAŞMA DÜZELTMESİ: eskiden YATAY KAYDIRMAydı → dar yan
          panelde çipler kutunun kenarından kırpılıyor, yarısı görünmüyordu. Artık
          SARMALANIYOR (flexWrap) — hiçbir çip kesilmez. */}
      {(catPath.length === 0 || drillOptions.length > 0) ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {(catPath.length === 0 ? topCategories() : drillOptions).map((n) => {
            const on = catPath.length === 0 && catNode?.key === n.key;
            const drilled = catPath.length > 0;
            return (
              <Pressable key={n.key} onPress={() => (drilled ? drillTo(n.key) : selectTop(n.key))} style={{ alignItems: "center", backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 4, maxWidth: "100%", paddingHorizontal: 11, paddingVertical: 6 }}>
                <Text numberOfLines={1} style={{ color: on ? "#FFFFFF" : colors.ink, flexShrink: 1, fontSize: 12, fontWeight: "800" }}>{translateCopy(n.label, language)}</Text>
                {(n.children?.length ?? 0) > 0 ? <MaterialCommunityIcons name="chevron-right" size={13} color={on ? "#FFFFFF" : colors.subtle} /> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {catPath.length > 0 ? (() => {
        // KATLAMA: Emlak gibi kategorilerde 7 sayısal + 10+ facet var → dar yan panelde
        // panel sonsuz uzuyordu (kilometrelerce kaydırma). Varsayılan olarak yalnız ilk
        // birkaç filtre gösterilir; gerisi "tümünü göster" ile açılır.
        // Alanlar TAM GENİŞLİK (flexBasis:"100%") → 260px panelde taşma/kırpılma olmaz.
        // (Ebeveyn row-wrap olduğu için flexBasis:"100%" GENİŞLİKtir, yükseklik değil.)
        const COLLAPSED = 3;
        type Item = { key: string; node: React.ReactNode };
        const items: Item[] = [];
        if (catBrandField) {
          items.push({ key: "brand", node: (
            <BrandFilter label={catBrandField.label} options={catBrandField.options ?? []} selected={attrFilters.brand ?? []} onToggle={(b) => toggleAttr("brand", b)} language={language} />
          ) });
        }
        for (const nf of catNums) {
          items.push({ key: `n-${nf.key}`, node: (
            <View style={{ flexBasis: "100%", gap: 4, minWidth: 0 }}>
              <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "800" }}>{translateCopy(nf.label, language)}{nf.suffix ? ` (${nf.suffix})` : ""}</Text>
              <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
                <TextInput accessibilityLabel={`${translateCopy(nf.label, language)} ${translateCopy("en az", language)}`} value={numRange[nf.key]?.min ?? ""} onChangeText={(v) => setNum(nf.key, "min", v)} keyboardType="numeric" placeholder={translateCopy("En az", language)} placeholderTextColor={colors.subtle} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 9, borderWidth: 1, color: colors.ink, flexBasis: 0, flexGrow: 1, fontSize: 13, minWidth: 0, minHeight: 38, paddingHorizontal: 9 }} />
                <Text style={{ color: colors.muted }}>—</Text>
                <TextInput accessibilityLabel={`${translateCopy(nf.label, language)} ${translateCopy("en çok", language)}`} value={numRange[nf.key]?.max ?? ""} onChangeText={(v) => setNum(nf.key, "max", v)} keyboardType="numeric" placeholder={translateCopy("En çok", language)} placeholderTextColor={colors.subtle} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 9, borderWidth: 1, color: colors.ink, flexBasis: 0, flexGrow: 1, fontSize: 13, minWidth: 0, minHeight: 38, paddingHorizontal: 9 }} />
              </View>
            </View>
          ) });
        }
        for (const f of catFacets) {
          const opts = f.options ?? [];
          const selected = attrFilters[f.key] ?? [];
          if (opts.length > 12) {
            items.push({ key: `f-${f.key}`, node: <BrandFilter label={f.label} options={opts} selected={selected} onToggle={(v) => toggleAttr(f.key, v)} language={language} /> });
            continue;
          }
          items.push({ key: `f-${f.key}`, node: (
            <View style={{ flexBasis: "100%", gap: 4, minWidth: 0 }}>
              <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "800" }}>{translateCopy(f.label, language)}{selected.length ? ` · ${selected.length}` : ""}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
                {opts.map((opt) => {
                  const on = selected.includes(opt);
                  return (
                    <Pressable key={opt} onPress={() => toggleAttr(f.key, opt)} style={{ backgroundColor: on ? colors.primarySoft : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, maxWidth: "100%", paddingHorizontal: 9, paddingVertical: 4 }}>
                      <Text numberOfLines={1} style={{ color: on ? colors.primaryDark : colors.ink, fontSize: 11, fontWeight: "800" }}>{translateCopy(opt, language)}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) });
        }
        // Seçili filtreleri KATLAMA — kullanıcı uyguladığını hep görsün.
        const activeKeys = new Set<string>([
          ...Object.keys(attrFilters).map((k) => (k === "brand" ? "brand" : `f-${k}`)),
          ...Object.keys(numRange).map((k) => `n-${k}`)
        ]);
        const visible = catFiltersExpanded ? items : items.filter((it, i) => i < COLLAPSED || activeKeys.has(it.key));
        const hiddenCount = items.length - visible.length;
        return (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            {visible.map((it) => <View key={it.key} style={{ flexBasis: "100%", minWidth: 0 }}>{it.node}</View>)}
            {hiddenCount > 0 || catFiltersExpanded ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setCatFiltersExpanded((v) => !v)}
                style={({ pressed }) => ({ alignItems: "center", alignSelf: "flex-start", flexDirection: "row", gap: 4, opacity: pressed ? 0.7 : 1, paddingVertical: 4 })}
              >
                <MaterialCommunityIcons name={catFiltersExpanded ? "chevron-up" : "chevron-down"} size={15} color={colors.primaryDark} />
                <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "900" }}>
                  {catFiltersExpanded ? translateCopy("Daha az filtre", language) : `${hiddenCount} ${translateCopy("filtre daha", language)}`}
                </Text>
              </Pressable>
            ) : null}
          </View>
        );
      })() : null}
      </>)}
    </View>
    );
  };

  // SSG + ilk istemci render'ı: genişlikten BAĞIMSIZ deterministik kabuk (temiz
  // hidrasyon). Mount sonrası (mountedGate) gerçek düzen render edilir.
  if (Platform.OS === "web" && !mountedGate) {
    return (
      // Kabuk gerçek düzeni yansıtsın (hero artık İNCE şerit; kart ölçüsü ~178×250) —
      // aksi halde mount anında görsel "sıçrama" olur. Genişlikten BAĞIMSIZ sabitler
      // (deterministik → temiz hidrasyon, #418).
      <ScrollView contentContainerStyle={{ flexGrow: 1, backgroundColor: colors.background, gap: 14, padding: 16 }} style={{ backgroundColor: colors.background }}>
        <View style={{ backgroundColor: colors.primarySoft, borderRadius: 14, height: 66 }} />
        <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 14, borderWidth: 1, height: 46 }} />
        <View style={{ flexDirection: "row", gap: 24 }}>
          <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
            {Array.from({ length: 10 }).map((_, i) => (
              <View key={i} style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 14, borderWidth: 1, height: 250, width: 178 }} />
            ))}
          </View>
          <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, height: 520, width: 260 }} />
        </View>
      </ScrollView>
    );
  }

  if (isWideWeb) {
    const pills: Array<{ key: FeedFilter | "near"; label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }> = [
      { key: "all", label: translateCopy("Tümü", language), icon: "grid" },
      { key: "hot", label: translateCopy("Trend", language), icon: "fire" },
      { key: "new", label: translateCopy("Yeni", language), icon: "clock-outline" },
      { key: "commission", label: translateCopy("En Yüksek Komisyon", language), icon: "cash-plus" },
      { key: "open", label: translateCopy("Anında ortak", language), icon: "flash" }
    ];
    const trust = [
      { icon: "shield-check" as const, label: translateCopy("Komisyon şartı kayıt altında", language) },
      { icon: "swap-horizontal" as const, label: translateCopy("Şeffaf & güvenilir süreç", language) },
      { icon: "message-text-outline" as const, label: translateCopy("Satıcıyla güvenli iletişim", language) },
      { icon: "account-check" as const, label: translateCopy("Doğrulanmış satıcılar", language) }
    ];
    const visibleProducts = productListings.slice(0, productVisible);

    const seoParts = [params.q, provinceName, districtName].filter(Boolean);
    const seoTitle = seoParts.length ? `${seoParts.join(" ")} ilanları — OrtakSat` : "İlanları Keşfet — OrtakSat";
    const seoDesc = seoParts.length
      ? `${seoParts.join(" ")} için ortak satış ilanları. Ürününü paylaş, satış yapabilecek ortaklarla eşleş.`
      : "Ortak satış ilanlarını keşfet. Ürününü paylaş, komisyonu birlikte belirle.";

    return (
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ backgroundColor: colors.background, paddingBottom: 60 }}
        style={{ backgroundColor: colors.background }}
      >
        <Head>
          <title>{seoTitle}</title>
          <meta name="description" content={seoDesc} />
        </Head>
        <View style={{ alignSelf: "center", gap: 16, maxWidth: 1280, paddingHorizontal: padding, paddingTop: 16, width: "100%" }}>
        {/* İnce başlık şeridi — eskiden ~200px'lik dev banner (dekoratif 120px daire dahil)
            ilk kartı ekranın çok altına itiyordu. Artık tek satır: başlık + güven rozetleri. */}
        <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 14, flexDirection: "row", flexWrap: "wrap", gap: 16, paddingHorizontal: 18, paddingVertical: 12 }}>
          <View style={{ flex: 1, gap: 2, minWidth: 260 }}>
            <Text accessibilityRole="header" {...({ role: "heading", "aria-level": 1 } as Record<string, unknown>)} style={{ color: colors.ink, fontSize: 19, fontWeight: "900" }}>{translateCopy("Komisyonlu ilanları keşfet, ortak ol, kazan", language)}</Text>
            <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600" }}>{translateCopy("Kategorilere göz at, filtreleyin ve komisyonlu ilanlarla kolayca ortak olun.", language)}</Text>
          </View>
          <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
            {trust.map((item) => (
              <View key={item.label} style={{ alignItems: "center", flexDirection: "row", gap: 5 }}>
                <MaterialCommunityIcons name={item.icon} size={15} color={colors.primary} />
                <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "700" }}>{item.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Filter pills + category buttons */}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {pills.map((pill) => {
            const active = pill.key !== "near" && filter === pill.key;
            return (
              <Pressable
                key={pill.key}
                onPress={() => pill.key !== "near" && setFilter(pill.key)}
                style={{ alignItems: "center", backgroundColor: active ? colors.primary : colors.surface, borderColor: active ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, paddingHorizontal: 14, paddingVertical: 9 }}
              >
                <MaterialCommunityIcons name={pill.icon} size={15} color={active ? "#FFFFFF" : colors.primary} />
                <Text style={{ color: active ? "#FFFFFF" : colors.ink, fontSize: 13, fontWeight: "800" }}>{pill.label}</Text>
              </Pressable>
            );
          })}
          {listingCategories.slice(0, 6).map((category) => {
            // Hızlı kategori kısayolu: ağaçta gerçek düğüme çöz → gerçek kategori filtresi
            // (eskiden yalnız metin araması yapıyordu, chevron yanıltıcıydı).
            const match = matchCategoryByName(category.label);
            const on = match ? catPath[catPath.length - 1] === match.node.key : false;
            return (
              <Pressable
                key={category.key}
                onPress={() => { if (match) setCatPath(match.path.map((p) => p.key)); else router.setParams({ q: category.label }); }}
                style={{ alignItems: "center", backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 4, paddingHorizontal: 14, paddingVertical: 9 }}
              >
                <MaterialCommunityIcons name="tag-outline" size={14} color={on ? "#FFFFFF" : colors.primary} />
                <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 13, fontWeight: "700" }}>{translateCopy(category.shortLabel, language)}</Text>
              </Pressable>
            );
          })}
        </View>

        {/* Konum filtresi artık SOL FİLTRE PANELİNDE (eskiden burada tek başına bir kart
            olarak duruyor, sağında ~740px boş alan bırakıyordu). */}

        {/* Toolbar: SOLDA seçili filtreler (tek tek kaldırılır), SAĞDA "Sırala" açılır menüsü.
            Eskiden 9 sıralama hapı yan yana diziliyordu (kalabalık); seçim artık tek menüde. */}
        <View testID="explore-toolbar" style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 14, borderWidth: 1, flexDirection: "row", gap: 10, minHeight: 58, paddingHorizontal: 12, paddingVertical: 9, position: "relative", zIndex: 50 }}>
          <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 10, height: 34, justifyContent: "center", width: 34 }}>
            <MaterialCommunityIcons name="tune-variant" size={17} color={colors.primaryDark} />
          </View>
          <View style={{ alignItems: "center", flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 6, minWidth: 0 }}>
            {filterChips.length === 0 ? (
              <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "700" }}>{translateCopy("Filtre seçilmedi — sağdaki panelden daraltabilirsin.", language)}</Text>
            ) : (
              <>
                {filterChips.map((c) => (
                  <Pressable key={c.key} testID={`active-chip-${c.key}`} onPress={c.onRemove} accessibilityRole="button" accessibilityLabel={`${translateCopy(c.label, language)} — ${translateCopy("kaldır", language)}`} style={({ hovered, pressed }: any) => ({ alignItems: "center", backgroundColor: hovered || pressed ? colors.primarySoft : colors.surface, borderColor: colors.primary, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, paddingLeft: 11, paddingRight: 7, paddingVertical: 5 })}>
                    <Text numberOfLines={1} style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800", maxWidth: 200 }}>{translateCopy(c.label, language)}</Text>
                    <MaterialCommunityIcons name="close" size={14} color={colors.primaryDark} />
                  </Pressable>
                ))}
                <Pressable testID="clear-all-filters" onPress={clearAllFilters} accessibilityRole="button" hitSlop={6} style={{ paddingHorizontal: 6, paddingVertical: 5 }}>
                  <Text style={{ color: colors.accent, fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Tümünü temizle", language)}</Text>
                </Pressable>
              </>
            )}
          </View>
          <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
            <MaterialCommunityIcons name="sort" size={16} color={colors.muted} />
            <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Sırala", language)}</Text>
            <FilterDropdown label="Önerilen" value={sortMode} options={SORT_ORDER.map((k) => ({ label: SORT_LABELS[k], value: k }))} onSelect={(v) => setSortMode(v as SortMode)} />
          </View>
        </View>

        {/* Main + sidebar */}
        <View style={{ flexDirection: "row", gap: 24, alignItems: "flex-start", position: "relative", zIndex: 1 }}>
          <View style={{ flex: 1, gap: 14, minWidth: 0 }}>
            {/* renderCatFilter() SOL PANELE taşındı — burada gridi aşağı itiyordu. */}
            <View style={{ alignItems: "flex-end", flexDirection: "row", gap: 10, justifyContent: "space-between" }}>
              <View style={{ gap: 2, minWidth: 0 }}>
                {/* Arama yapıldığında başlık sorguyu yansıtır (eskiden hep "Öne çıkan ilanlar"
                    yazıyordu → aramanın bağlamı kaybolıyordu). */}
                <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 22, fontWeight: "900" }}>{queryText ? (language === "en" ? `Results for “${queryText}”` : `“${queryText}” için sonuçlar`) : translateCopy("Öne çıkan ilanlar", language)}</Text>
                <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600" }}>{queryText ? (language === "en" ? "Commissioned listings matching your search" : "Aramanla eşleşen komisyonlu ilanlar") : translateCopy("Sizin için seçilmiş en iyi ortaklık fırsatları", language)}</Text>
              </View>
              <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
                <PressLink href="/harita" accessibilityRole="link" accessibilityLabel={translateCopy("İlan haritası", language)} style={{ alignItems: "center", borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 11, paddingVertical: 6 }}>
                  <MaterialCommunityIcons name="map-marker-radius-outline" size={15} color={colors.primaryDark} />
                  <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Haritada gör", language)}</Text>
                </PressLink>
                <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "800" }}>{countLabel} {translateCopy("ilan bulundu", language)}</Text>
              </View>
            </View>

            {saveNote ? <Text testID="save-search-note" accessibilityRole="alert" style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "700" }}>{saveNote}</Text> : null}
            {/* Kayıtlı aramalar + arama kaydet */}
            {(queryText || hasSaveableFilter || savedSearches.length > 0) ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {(queryText || hasSaveableFilter) && !isCurrentSaved ? (
                  <Pressable onPress={saveCurrentSearch} style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderColor: colors.primary, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, paddingHorizontal: 13, paddingVertical: 8 }}>
                    <MaterialCommunityIcons name="bell-plus-outline" size={15} color={colors.primaryDark} />
                    <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "900" }}>{queryText ? `“${queryText}” ${translateCopy("aramasını kaydet", language)}` : translateCopy("Bu filtreyi kaydet", language)}</Text>
                  </Pressable>
                ) : null}
                {savedSearches.map((s) => {
                  const tokens = searchKey(s.q).split(" ").filter(Boolean);
                  const newCount = tokens.length > 0 ? listings.filter((l) => l.status === "active" && Date.parse(l.createdAt ?? "") > s.ts && tokens.every((tk) => searchKey(`${displayListingTitle(l.title)} ${l.category} ${l.location}`).includes(tk))).length : 0;
                  const hasF = s.f && Object.keys(s.f).length > 0;
                  const label = s.q || translateCopy("Filtreli arama", language);
                  return (
                    <View key={s.id} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, paddingLeft: 12, paddingRight: 6, paddingVertical: 5 }}>
                      <MaterialCommunityIcons name={hasF ? "filter-check-outline" : "bookmark-outline"} size={14} color={colors.muted} />
                      <Pressable accessibilityRole="button" accessibilityLabel={`${translateCopy("Kayıtlı aramayı aç", language)}: ${label}`} onPress={() => applySaved(s)}><Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "800" }}>{label}</Text></Pressable>
                      {newCount > 0 ? <View style={{ backgroundColor: colors.accent, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 }}><Text style={{ color: "#FFFFFF", fontSize: 10, fontWeight: "900" }}>{newCount} {translateCopy("yeni", language)}</Text></View> : null}
                      <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Kayıtlı aramayı sil", language)} onPress={() => removeSaved(s.id)} hitSlop={6} style={{ alignItems: "center", height: 22, justifyContent: "center", width: 22 }}>
                        <MaterialCommunityIcons name="close" size={14} color={colors.subtle} />
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {searchNotice}
            {visibleProducts.length === 0 && serverFailure ? null : visibleProducts.length === 0 && !useSrv && marketplaceLoadFailed && listings.length === 0 ? (
              // Katalog hiç yüklenemedi (ağ/sunucu) → "sonuç yok" yerine yeniden-dene.
              <MarketplaceRetry onRetry={retryMarketplace} />
            ) : visibleProducts.length === 0 && (serverLoading || srvBusy || (marketplaceInitialLoading && listings.length === 0)) ? (
              // GERÇEK YÜKLEME İSKELETİ. Eskiden arama yapılırken hiçbir yükleme
              // göstergesi yoktu (bayat sonuçlar duruyordu) ve hidrasyon iskeleti
              // sabit 200×230 kutulardı — gerçek kart boyutuyla uyuşmuyordu.
              <SkeletonGrid count={productGrid.columns * 2} cardWidth={productGrid.cardWidth} gap={16} />
            ) : visibleProducts.length === 0 ? (
              <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 10, padding: 40 }}>
                <MaterialCommunityIcons name="magnify-close" size={32} color={colors.primary} />
                <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900" }}>{t("noResults")}</Text>
                {/* AKILLI BOŞ DURUM: filtre varsa asıl çözüm "ilan ver" değil, filtreyi
                    gevşetmek. Kaç filtrenin daralttığını söyle ve tek tıkla temizlet. */}
                {activeFilterCount > 0 || queryText ? (
                  <>
                    <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600", maxWidth: 420, textAlign: "center" }}>
                      {activeFilterCount > 0
                        ? `${activeFilterCount} ${translateCopy("filtre sonuçları daraltıyor. Filtreleri temizleyerek tüm ilanları görebilirsin.", language)}`
                        : translateCopy("Aramanla eşleşen ilan yok. Farklı bir kelime deneyebilirsin.", language)}
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 4 }}>
                      {activeFilterCount > 0 ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => { setPriceRange(""); setMinCommission(0); setMinRate(0); setMinRating(0); setOnlyFeatured(false); router.setParams({ province: undefined, district: undefined }); setStockFilter(""); setStatusOpen(false); setOnlyVerified(false); setCity(""); clearCatFilter(); }}
                          style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.primary, borderRadius: 10, flexDirection: "row", gap: 7, opacity: pressed ? 0.85 : 1, paddingHorizontal: 18, paddingVertical: 11 })}
                        >
                          <MaterialCommunityIcons name="filter-remove-outline" size={16} color="#FFFFFF" />
                          <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "900" }}>{translateCopy("Filtreleri temizle", language)}</Text>
                        </Pressable>
                      ) : null}
                      {queryText ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => router.setParams({ q: undefined })}
                          style={({ pressed }) => ({ alignItems: "center", borderColor: colors.line, borderRadius: 10, borderWidth: 1, opacity: pressed ? 0.85 : 1, paddingHorizontal: 16, paddingVertical: 11 })}
                        >
                          <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy("Aramayı temizle", language)}</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </>
                ) : (
                  <>
                    <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600", textAlign: "center" }}>{t("retrySearchFilter")}</Text>
                    <PressLink href="/create" accessibilityRole="button" accessibilityLabel={translateCopy("İlan ver", language)} style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 10, flexDirection: "row", gap: 7, marginTop: 4, paddingHorizontal: 18, paddingVertical: 11 }}>
                        <MaterialCommunityIcons name="store-plus-outline" size={16} color="#FFFFFF" />
                        <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "900" }}>{translateCopy("İlan ver", language)}</Text>
                    </PressLink>
                  </>
                )}
              </View>
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
                {visibleProducts.map((listing, index) => (
                  <ListingCard key={listing.id} listing={listing} owner={resolveOwner(listing.ownerId)} width={productGrid.cardWidth} eager={index < 4} />
                ))}
              </View>
            )}

            {srvNotice}
            {useSrv ? (
              visibleProducts.length < productListings.length || srv.hasMore ? (
                <Pressable onPress={() => setProductVisible((c) => c + 20)} disabled={srvMoreBusy} style={{ alignItems: "center", alignSelf: "center", backgroundColor: colors.surface, borderColor: colors.primary, borderRadius: 12, borderWidth: 1.5, opacity: srvMoreBusy ? 0.6 : 1, paddingHorizontal: 28, paddingVertical: 12 }}>
                  <Text style={{ color: colors.primaryDark, fontSize: 14, fontWeight: "900" }}>{srvMoreBusy ? translateCopy("Yükleniyor…", language) : translateCopy("Daha fazla göster", language)}</Text>
                </Pressable>
              ) : null
            ) : visibleProducts.length < productListings.length ? (
              <Pressable onPress={() => { setProductVisible((c) => c + 20); if (productVisible + 20 >= productListings.length) { if (queryText && serverHasMore) loadMoreServer(); else if (!queryText && marketplaceHasMore) loadMoreMarketplace(); } }} style={{ alignItems: "center", alignSelf: "center", backgroundColor: colors.surface, borderColor: colors.primary, borderRadius: 12, borderWidth: 1.5, paddingHorizontal: 28, paddingVertical: 12 }}>
                <Text style={{ color: colors.primaryDark, fontSize: 14, fontWeight: "900" }}>{translateCopy("Daha fazla göster", language)}</Text>
              </Pressable>
            ) : (queryText && clientOnlyActive && serverHasMore) ? (
              <Text style={{ color: colors.subtle, fontSize: 12.5, fontWeight: "700", textAlign: "center" }}>{translateCopy("Bu filtreler sonuçları daraltıyor. Daha fazlası için filtreleri gevşet.", language)}</Text>
            ) : (queryText ? serverHasMore : marketplaceHasMore) ? (
              <Pressable onPress={() => (queryText ? loadMoreServer() : loadMoreMarketplace())} disabled={queryText ? serverLoading : marketplaceLoadingMore} style={{ alignItems: "center", alignSelf: "center", backgroundColor: colors.surface, borderColor: colors.primary, borderRadius: 12, borderWidth: 1.5, opacity: (queryText ? serverLoading : marketplaceLoadingMore) ? 0.6 : 1, paddingHorizontal: 28, paddingVertical: 12 }}>
                <Text style={{ color: colors.primaryDark, fontSize: 14, fontWeight: "900" }}>{(queryText ? serverLoading : marketplaceLoadingMore) ? translateCopy("Yükleniyor…", language) : translateCopy("Daha fazla ilan yükle", language)}</Text>
              </Pressable>
            ) : null}
          </View>

          {/* SOL FİLTRE PANELİ — eskiden burada 3 REKLAM/PROMO kartı vardı ve bir sütun
              genişliğini yiyordu; gerçek filtreler ise sayfanın tepesine dağılmıştı.
              Artık ana sayfayla aynı mantık: filtreler burada, grid nefes alıyor. */}
          <View style={{ gap: 14, width: sidebarWidth }}>
            <View testID="explore-filter-panel" style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, overflow: "visible", position: "relative", zIndex: 60 }}>
              <View style={{ alignItems: "center", borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingVertical: 13 }}>
                <MaterialCommunityIcons name="tune-variant" size={17} color={colors.primaryDark} />
                <Text style={{ color: colors.ink, fontSize: 15, fontWeight: "900" }}>{translateCopy("Filtrele", language)}</Text>
                {activeFilterCount > 0 ? (
                  <View style={{ backgroundColor: colors.primary, borderRadius: 999, minWidth: 19, paddingHorizontal: 6, paddingVertical: 1 }}>
                    <Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "900", textAlign: "center" }}>{activeFilterCount}</Text>
                  </View>
                ) : null}
                <View style={{ flex: 1 }} />
                {hasPanelFilter ? (
                  <Pressable accessibilityRole="button" onPress={() => { setPriceRange(""); setMinCommission(0); setMinRate(0); setMinRating(0); setOnlyFeatured(false); router.setParams({ province: undefined, district: undefined }); setStockFilter(""); setStatusOpen(false); setOnlyVerified(false); setCity(""); clearCatFilter(); }} hitSlop={6}>
                    <Text style={{ color: colors.accent, fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Temizle", language)}</Text>
                  </Pressable>
                ) : null}
              </View>

              <SideSection icon="map-marker-outline" title="Konum" active={provinceId != null} onClear={() => router.setParams({ province: undefined, district: undefined })} zIndex={50}>
                <LocationSelector
                  mode="filter"
                  showNeighborhood={false}
                  value={{ provinceId, districtId }}
                  onChange={(v) => router.setParams({ province: v.provinceId != null ? getProvince(v.provinceId)?.slug : undefined, district: v.districtId != null ? getDistrict(v.districtId)?.slug : undefined })}
                />
              </SideSection>

              <SideSection icon="cash" title="Fiyat" active={Boolean(priceRange)} onClear={() => setPriceRange("")} zIndex={40}>
                <InlinePriceRange value={priceRange} onChange={setPriceRange} />
              </SideSection>

              {/* Komisyon ORANI (%) — ortakların en çok baktığı. */}
              <SideSection icon="percent-outline" title="En az komisyon oranı" active={minRate > 0} onClear={() => setMinRate(0)}>
                <OptionGrid options={[10, 15, 20, 25].map((r) => ({ value: r, label: `%${r}+` }))} value={minRate} onSelect={(v) => setMinRate(minRate === v ? 0 : Number(v))} />
              </SideSection>

              <SideSection icon="handshake-outline" title="En az ortak kazancı" active={minCommission > 0} onClear={() => setMinCommission(0)}>
                <OptionGrid options={[250, 500, 1000, 2500].map((v) => ({ value: v, label: `${moneyIn(v, "TRY")}+` }))} value={minCommission} onSelect={(v) => setMinCommission(minCommission === v ? 0 : Number(v))} />
              </SideSection>

              <SideSection icon="star-outline" title="Satıcı puanı" active={minRating > 0} onClear={() => setMinRating(0)}>
                <OptionGrid options={[{ value: 0, label: "Tümü" }, { value: 4, label: "★ 4+" }, { value: 4.5, label: "★ 4,5+" }]} value={minRating} onSelect={(v) => setMinRating(Number(v))} />
              </SideSection>

              <SideSection icon="package-variant-closed" title="Stok" active={Boolean(stockFilter)} onClear={() => setStockFilter("")}>
                <OptionGrid options={[{ value: "", label: "Tümü" }, { value: "in", label: "Stokta" }, { value: "low", label: "Az stok" }]} value={stockFilter} onSelect={(v) => setStockFilter(String(v) as typeof stockFilter)} />
              </SideSection>

              {/* Anahtarlar */}
              <View style={{ gap: 12, paddingHorizontal: 16, paddingVertical: 14 }}>
                {([
                  ["Sadece ortak satışa açık", "flash-outline", statusOpen, () => setStatusOpen((v) => !v)],
                  ["Onaylı satıcı", "check-decagram-outline", onlyVerified, () => setOnlyVerified((v) => !v)],
                  ["Öne çıkan ilanlar", "star-four-points-outline", onlyFeatured, () => setOnlyFeatured((v) => !v)]
                ] as Array<[string, string, boolean, () => void]>).map(([lbl, icon, on, toggle]) => (
                  <Pressable key={lbl} accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={translateCopy(lbl, language)} onPress={toggle} style={{ alignItems: "center", flexDirection: "row", gap: 9 }}>
                    <MaterialCommunityIcons name={icon as any} size={16} color={on ? colors.primaryDark : colors.muted} />
                    <Text style={{ color: colors.ink, flex: 1, fontSize: 13, fontWeight: on ? "800" : "600" }}>{translateCopy(lbl, language)}</Text>
                    <View style={{ alignItems: on ? "flex-end" : "flex-start", backgroundColor: on ? colors.primary : colors.line, borderRadius: 999, height: 22, justifyContent: "center", paddingHorizontal: 2, width: 38 }}>
                      <View style={{ backgroundColor: "#FFFFFF", borderRadius: 999, height: 18, shadowColor: "#0A1119", shadowOpacity: 0.18, shadowRadius: 2, width: 18 }} />
                    </View>
                  </Pressable>
                ))}
              </View>
            </View>

            {/* Kategori-özel filtreler (kategori seçilince şemadan gelir) — eskiden
                İÇERİK sütunundaydı ve gridi aşağı itiyordu; artık panelde. */}
            {renderCatFilter()}

            {/* Tek promo kart: yüksek komisyonlu fırsatlar (3 reklam kartı yerine) */}
            {topCommissionListings.length > 0 ? (
              <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 10, padding: 14 }}>
                <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "900" }}>{translateCopy("Yüksek komisyonlu ilanlar", language)}</Text>
                {topCommissionListings.map((listing) => (
                  <SidebarListing key={listing.id} listing={listing} owner={resolveOwner(listing.ownerId)} />
                ))}
              </View>
            ) : null}
          </View>
        </View>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
      onScroll={loadMoreIfNeeded}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ backgroundColor: colors.surface, paddingBottom: (Platform.OS === "web" ? 28 : 102) + (compareIds.length > 0 ? 76 : 0) }}
      style={{ backgroundColor: colors.surface }}
    >
      {/* ÖLÜ KOD TEMİZLİĞİ: burası mobil/native dalı — geniş-web yukarıda ayrı bir
          return ile döner, yani buradaki isWideWeb HER ZAMAN false'tu. Masaüstü
          FilterPanel'i hiç render edilmiyordu (ve "web filtresini" düzenlemek
          isteyeni yanlış yere yönlendiriyordu). Kaldırıldı. */}
      <View>
      {/* Mobil: profesyonel alt-sayfa (bottom-sheet) modal — içeriği aşağı itmez. */}
      {!isWideWeb && Platform.OS !== "web" ? (
        <Modal visible={showMobileFilters} transparent animationType="slide" onRequestClose={() => setShowMobileFilters(false)}>
          <View style={{ backgroundColor: "rgba(6,26,32,0.5)", flex: 1, justifyContent: "flex-end" }}>
            <Pressable accessibilityLabel={translateCopy("Kapat", language)} onPress={() => setShowMobileFilters(false)} style={{ flex: 1 }} />
            <View style={{ backgroundColor: colors.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: "88%", overflow: "hidden" }}>
              <View style={{ alignItems: "center", paddingTop: 10 }}>
                <View style={{ backgroundColor: colors.line, borderRadius: 999, height: 5, width: 42 }} />
              </View>
              <Pressable accessibilityLabel={translateCopy("Kapat", language)} hitSlop={10} onPress={() => setShowMobileFilters(false)} style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderRadius: 999, height: 32, justifyContent: "center", position: "absolute", right: 14, top: 12, width: 32, zIndex: 5 }}>
                <MaterialCommunityIcons name="close" size={19} color={colors.ink} />
              </Pressable>
              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingBottom: 8, paddingHorizontal: 14, paddingTop: 12 }}>
                <FilterPanel
                  cities={cities} city={city} onCity={setCity}
                  minCommission={minCommission} onMinCommission={setMinCommission}
                  priceRange={priceRange} onPriceRange={setPriceRange}
                  statusOpen={statusOpen} onStatusOpen={setStatusOpen}
                  onClear={() => { setCity(""); setMinCommission(0); setPriceRange(""); setStockFilter(""); setStatusOpen(false); setOnlyVerified(false); setMinRate(0); setMinRating(0); setOnlyFeatured(false); router.setParams({ province: undefined, district: undefined }); clearCatFilter(); }}
                  width={Math.max(0, width - 28)} mobile
                  provinceId={provinceId} districtId={districtId}
                  onLocation={(v) => router.setParams({ province: v.provinceId != null ? getProvince(v.provinceId)?.slug : undefined, district: v.districtId != null ? getDistrict(v.districtId)?.slug : undefined })}
                  stockFilter={stockFilter} onStockFilter={setStockFilter}
                  onlyVerified={onlyVerified} onOnlyVerified={setOnlyVerified}
                  minRate={minRate} onMinRate={setMinRate}
                  minRating={minRating} onMinRating={setMinRating}
                  onlyFeatured={onlyFeatured} onOnlyFeatured={setOnlyFeatured}
                />
              </ScrollView>
              <View style={{ borderTopColor: colors.line, borderTopWidth: 1, flexDirection: "row", gap: 10, paddingBottom: insets.bottom + 12, paddingHorizontal: 14, paddingTop: 12 }}>
                <Pressable onPress={() => setShowMobileFilters(false)} style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 12, flex: 1, justifyContent: "center", paddingVertical: 14 }}>
                  <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "900" }}>{countLabel} {translateCopy("sonucu göster", language)}</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
      {/* Mobil sıralama alt-sayfası — tüm seçenekler görünür + aktif olan işaretli
          (eski kör ikon-döngü yerine). */}
      {!isWideWeb ? (
        <Modal visible={showSortSheet} transparent animationType="slide" onRequestClose={() => setShowSortSheet(false)}>
          <View style={{ backgroundColor: "rgba(6,26,32,0.5)", flex: 1, justifyContent: "flex-end" }}>
            <Pressable accessibilityLabel={translateCopy("Kapat", language)} onPress={() => setShowSortSheet(false)} style={{ flex: 1 }} />
            <View style={{ backgroundColor: colors.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, overflow: "hidden", paddingBottom: insets.bottom + 8 }}>
              <View style={{ alignItems: "center", paddingTop: 10 }}>
                <View style={{ backgroundColor: colors.line, borderRadius: 999, height: 5, width: 42 }} />
              </View>
              <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900", paddingHorizontal: 18, paddingTop: 12 }}>{translateCopy("Sırala", language)}</Text>
              <View style={{ paddingHorizontal: 8, paddingTop: 6 }}>
                {SORT_ORDER.map((key) => {
                  const on = sortMode === key;
                  return (
                    <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { setSortMode(key); setShowSortSheet(false); }} style={{ alignItems: "center", borderRadius: 12, flexDirection: "row", gap: 12, minHeight: 48, paddingHorizontal: 12 }}>
                      <MaterialCommunityIcons name={on ? "check-circle" : "circle-outline"} size={20} color={on ? colors.primary : colors.subtle} />
                      <Text style={{ color: on ? colors.primaryDark : colors.ink, flex: 1, fontSize: 15, fontWeight: on ? "900" : "700" }}>{translateCopy(SORT_LABELS[key], language)}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
      <View style={isWideWeb ? { flex: 1, minWidth: 0 } : undefined}>
      <View style={{ gap: 7, paddingBottom: 8, paddingHorizontal: isWideWeb ? 0 : padding, paddingTop: isWideWeb ? 0 : 6 }}>
        <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text selectable numberOfLines={1} accessibilityRole="header" {...({ role: "heading", "aria-level": 1 } as Record<string, unknown>)} style={{ color: colors.ink, fontSize: isWideWeb ? 24 : 20, fontWeight: "900" }}>
              {queryText ? (language === "en" ? `Results for “${queryText}”` : `“${queryText}” için sonuçlar`) : t("explore")}
            </Text>
            {/* Alt metin mobilde 320px'de 4 satıra yayılıp başlığı şişiriyordu → 2 satır sınırı
                + biraz küçük; ürünler daha yukarıda görünür (Instagram-vari kompakt başlık). */}
            <Text selectable numberOfLines={2} style={{ color: colors.muted, fontSize: 12.5, fontWeight: "700", lineHeight: 17 }}>
              {queryText ? (language === "en" ? "Commissioned listings matching your search" : "Aramanla eşleşen komisyonlu ilanlar") : t("visualExploreBody")}
            </Text>
          </View>
          {/* Sayaç artık İLAN sayısı (eskiden "içerik" = medya sayısıydı ve gridde
              görünen ürün sayısıyla uyuşmuyordu). */}
          {/* İl haritası: illere göre dağılım; bir ile dokununca bu sayfaya il filtresiyle döner. */}
          <PressLink href="/harita" accessibilityRole="link" accessibilityLabel={translateCopy("İlan haritası", language)} style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 999, height: 32, justifyContent: "center", width: 32 }}>
            <MaterialCommunityIcons name="map-marker-radius-outline" size={17} color={colors.primaryDark} />
          </PressLink>
          <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 999, minWidth: 74, paddingHorizontal: 10, paddingVertical: 6 }}>
            <Text selectable numberOfLines={1} style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "900" }}>
              {countLabel} {translateCopy("ilan", language)}
            </Text>
          </View>
        </View>

        {/* Mobil sıralama + filtre — KENDİ satırında (eskiden başlık satırındaydı; etiketli
            sıralama butonu 320px'de başlığı eziyordu). Sıralama flex:1 → etiket tam görünür,
            taşma yok. Dokunma hedefi 40px. Alt-sayfada tüm seçenekler işaretli. */}
        {!isWideWeb ? (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable onPress={() => setShowSortSheet(true)} accessibilityRole="button" accessibilityLabel={`${translateCopy("Sırala", language)}: ${translateCopy(SORT_LABELS[sortMode], language)}`} style={{ alignItems: "center", backgroundColor: sortMode !== "recommended" ? colors.primary : colors.surface, borderColor: sortMode !== "recommended" ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flex: 1, flexDirection: "row", gap: 5, justifyContent: "center", minHeight: 44, minWidth: 0, paddingHorizontal: 12, paddingVertical: 9 }}>
              <MaterialCommunityIcons name="sort" size={15} color={sortMode !== "recommended" ? "#FFFFFF" : colors.primaryDark} />
              <Text numberOfLines={1} style={{ color: sortMode !== "recommended" ? "#FFFFFF" : colors.primaryDark, fontSize: 12, fontWeight: "900" }}>{sortMode === "recommended" ? translateCopy("Sırala", language) : `${translateCopy("Sırala", language)}: ${translateCopy(SORT_LABELS[sortMode], language)}`}</Text>
            </Pressable>
            {/* Mobilde şehir/komisyon/il-ilçe/stok/onaylı filtreleri. */}
            <Pressable onPress={() => setShowMobileFilters((v) => !v)} accessibilityRole="button" accessibilityLabel={translateCopy("Filtrele", language)} style={{ alignItems: "center", backgroundColor: showMobileFilters ? colors.primary : colors.surface, borderColor: hasPanelFilter ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, minHeight: 44, paddingHorizontal: 14, paddingVertical: 9 }}>
              <MaterialCommunityIcons name="tune-variant" size={15} color={showMobileFilters ? "#FFFFFF" : colors.primaryDark} />
              <Text style={{ color: showMobileFilters ? "#FFFFFF" : colors.primaryDark, fontSize: 12, fontWeight: "900" }}>{translateCopy("Filtre", language)}</Text>
              {hasPanelFilter ? <View style={{ backgroundColor: showMobileFilters ? "#FFFFFF" : colors.accent, borderRadius: 999, height: 7, width: 7 }} /> : null}
            </Pressable>
          </View>
        ) : null}

        {Platform.OS === "web" && showMobileFilters ? <FilterPanel
                  onClose={() => setShowMobileFilters(false)}
                  activeCount={activeFilterCount} resultLabel={`${countLabel} ${translateCopy("sonucu göster", language)}`}
                  cities={cities} city={city} onCity={setCity}
                  minCommission={minCommission} onMinCommission={setMinCommission}
                  priceRange={priceRange} onPriceRange={setPriceRange}
                  statusOpen={statusOpen} onStatusOpen={setStatusOpen}
                  onClear={() => { setCity(""); setMinCommission(0); setPriceRange(""); setStockFilter(""); setStatusOpen(false); setOnlyVerified(false); setMinRate(0); setMinRating(0); setOnlyFeatured(false); router.setParams({ province: undefined, district: undefined }); clearCatFilter(); }}
                  width={Math.max(0, width - 28)} mobile
                  provinceId={provinceId} districtId={districtId}
                  onLocation={(v) => router.setParams({ province: v.provinceId != null ? getProvince(v.provinceId)?.slug : undefined, district: v.districtId != null ? getDistrict(v.districtId)?.slug : undefined })}
                  stockFilter={stockFilter} onStockFilter={setStockFilter}
                  onlyVerified={onlyVerified} onOnlyVerified={setOnlyVerified}
                  minRate={minRate} onMinRate={setMinRate}
                  minRating={minRating} onMinRating={setMinRating}
                  onlyFeatured={onlyFeatured} onOnlyFeatured={setOnlyFeatured}
                /> : null}

        <HorizontalScroll ref={feedScrollRef} testID="explore-feed-filters" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
          {feedFilters.map((item) => (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: filter === item.key }}
              onLayout={(e) => { const x = e.nativeEvent.layout.x; chipX.current[item.key] = x; }}
              onPress={() => setFilter(item.key)}
              style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: filter === item.key ? colors.primary : colors.surface,
                borderColor: filter === item.key ? colors.primary : colors.line,
                borderRadius: 999,
                borderWidth: 1,
                flexDirection: "row",
                gap: 6,
                minHeight: 44,
                opacity: pressed ? 0.72 : 1,
                paddingHorizontal: 13
              })}
            >
              <MaterialCommunityIcons name={item.icon} size={14} color={filter === item.key ? "#FFFFFF" : colors.primary} />
              <Text numberOfLines={1} style={{ color: filter === item.key ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "600" }}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </HorizontalScroll>

        {/* MOBİL KATEGORİ ŞERİDİ: mobilde üstte GERÇEK kategori girişi yoktu (yalnız
            davranışsal filtreler) → kullanıcı verticalleri göremeden akordeon içinde
            gizliydi. Gerçek taksonomi köklerini (Emlak/Vasıta/İkinci El…) yatay şerit
            olarak yüzeye çıkardık; dokununca o kategoriye filtreler (selectTop). chevron
            = "içine gir" sinyali (davranışsal çiplerden ayrışır). Masaüstünde sağ panel +
            nav "Kategoriler" zaten var → yalnız mobil. */}
        {!isWideWeb ? (
          <HorizontalScroll ref={catScrollRef} testID="explore-category-filters" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
            <Pressable onPress={() => setCatFilterOpen(v => !v)} accessibilityRole="button" accessibilityLabel={translateCopy("Tüm kategoriler", language)} accessibilityState={{ expanded: catFilterOpen }} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 12, borderWidth: 1, flexDirection: "row", gap: 5, minHeight: 44, paddingHorizontal: 12 }}>
              <MaterialCommunityIcons name="format-list-bulleted" size={16} color={colors.primaryDark} />
              <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "700" }}>{translateCopy("Kategoriler", language)}</Text>
              <MaterialCommunityIcons name={catFilterOpen ? "chevron-up" : "chevron-down"} size={14} color={colors.muted} />
            </Pressable>
            {(() => {
              const all = topCategories();
              const visible = all.slice(0, 6);
              const active = catPath[0] ? all.find((n) => n.key === catPath[0]) : undefined;
              return active && !visible.some((n) => n.key === active.key) ? [...visible, active] : visible;
            })().map((n) => {
              const on = catPath[0] === n.key;
              return (
                <Pressable key={n.key} onPress={() => selectTop(n.key)} onLayout={(e) => { const x = e.nativeEvent.layout.x; catChipX.current[n.key] = x; }} accessibilityRole="button" accessibilityLabel={translateCopy(n.label, language)} style={{ alignItems: "center", backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 4, maxWidth: 220, minHeight: 44, paddingHorizontal: 13 }}>
                  <Text numberOfLines={1} style={{ color: on ? "#FFFFFF" : colors.ink, flexShrink: 1, fontSize: 12, fontWeight: "800" }}>{translateCopy(categoryChipLabel(n.label), language)}</Text>
                  <MaterialCommunityIcons name="chevron-right" size={13} color={on ? "#FFFFFF" : colors.subtle} />
                </Pressable>
              );
            })}
          </HorizontalScroll>
        ) : null}

        {/* Karar verdiren sinyaller (anında ortak + ort. komisyon). 0/boş olanı GİZLE:
            cold-start'ta "Anında ortak: 0" negatif sinyaldi + üst kromu şişiriyordu.
            İkisi de anlamsızsa satır hiç render edilmez (ürünler yukarı gelir). */}
        {(openCount > 0 || avgRate > 0) ? (
          <View style={{ flexDirection: "row", gap: 6 }}>
            {openCount > 0 ? <ExploreStat icon="flash" label="Anında ortak" value={`${openCount}`} /> : null}
            {avgRate > 0 ? <ExploreStat icon="percent" label="Ort. komisyon" value={`%${avgRate}`} /> : null}
          </View>
        ) : null}

        {/* Aktif filtre çipleri (tek-tek kaldırılabilir + tümünü temizle). */}
        {activeChips.length > 0 ? (
          <HorizontalScroll  showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: "center", gap: 6, paddingVertical: 2 }}>
            {activeChips.map((c) => (
              <Pressable key={c.key} onPress={c.onRemove} accessibilityRole="button" accessibilityLabel={`${translateCopy(c.label, language)} — ${translateCopy("kaldır", language)}`} style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderColor: colors.primary, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, minHeight: 44, paddingHorizontal: 10, paddingVertical: 6 }}>
                <Text numberOfLines={1} style={{ color: colors.primaryDark, fontSize: 11.5, fontWeight: "800", maxWidth: 160 }}>{translateCopy(c.label, language)}</Text>
                <MaterialCommunityIcons name="close-circle" size={14} color={colors.primaryDark} />
              </Pressable>
            ))}
            {activeChips.length > 1 ? (
              <Pressable onPress={clearAllFilters} accessibilityRole="button" style={{ alignItems: "center", borderColor: colors.line, borderRadius: 999, borderWidth: 1, justifyContent: "center", minHeight: 44, paddingHorizontal: 10, paddingVertical: 6 }}>
                <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "800" }}>{translateCopy("Tümünü temizle", language)}</Text>
              </Pressable>
            ) : null}
          </HorizontalScroll>
        ) : null}

        {/* MOBİL PARİTE: Kayıtlı aramalar yalnız masaüstündeydi → hesaba kayıtlı + Supabase'e
            senkron olmasına rağmen mobil/native'de HİÇBİR yüzey gösteremiyordu. Yatay şerit
            (320px güvenli): mevcut aramayı/filtreyi kaydet + kayıtlı olanlara tek dokunuşla dön. */}
        {saveNote ? <Text testID="save-search-note" accessibilityRole="alert" style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "700" }}>{saveNote}</Text> : null}
        {(((queryText || hasSaveableFilter) && !isCurrentSaved) || savedSearches.length > 0) ? (
          <HorizontalScroll  showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: "center", gap: 8, paddingVertical: 2 }}>
            {(queryText || hasSaveableFilter) && !isCurrentSaved ? (
              <Pressable onPress={saveCurrentSearch} accessibilityRole="button" style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderColor: colors.primary, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, minHeight: 44, paddingHorizontal: 11, paddingVertical: 6 }}>
                <MaterialCommunityIcons name="bell-plus-outline" size={14} color={colors.primaryDark} />
                <Text numberOfLines={1} style={{ color: colors.primaryDark, fontSize: 11.5, fontWeight: "900", maxWidth: 190 }}>{queryText ? `“${queryText}” ${translateCopy("aramasını kaydet", language)}` : translateCopy("Bu filtreyi kaydet", language)}</Text>
              </Pressable>
            ) : null}
            {savedSearches.map((s) => {
              const hasF = s.f && Object.keys(s.f).length > 0;
              const label = s.q || translateCopy("Filtreli arama", language);
              return (
                <View key={s.id} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingLeft: 11, paddingRight: 5, paddingVertical: 5 }}>
                  <MaterialCommunityIcons name={hasF ? "filter-check-outline" : "bookmark-outline"} size={13} color={colors.muted} />
                  <Pressable accessibilityLabel={`${translateCopy("Kayıtlı aramayı aç", language)}: ${label}`} onPress={() => applySaved(s)} accessibilityRole="button" style={{ justifyContent: "center", minHeight: 36 }}><Text numberOfLines={1} style={{ color: colors.ink, fontSize: 12, fontWeight: "800", maxWidth: 150 }}>{label}</Text></Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Kayıtlı aramayı sil", language)} onPress={() => removeSaved(s.id)} hitSlop={8} style={{ alignItems: "center", height: 36, justifyContent: "center", width: 36 }}>
                    <MaterialCommunityIcons name="close" size={13} color={colors.subtle} />
                  </Pressable>
                </View>
              );
            })}
          </HorizontalScroll>
        ) : null}
      </View>

      {(catFilterOpen || catPath.length > 0) && renderCatFilter()}

      {searchNotice}
      {mediaItems.length === 0 && serverFailure ? null : mediaItems.length === 0 && (serverLoading || srvBusy) ? <Text accessibilityRole="progressbar" style={{ color: colors.muted, padding: 20 }}>{translateCopy("İlanlar aranıyor…", language)}</Text> : mediaItems.length === 0 && !useSrv && marketplaceLoadFailed && listings.length === 0 ? (
        <MarketplaceRetry onRetry={retryMarketplace} />
      ) : mediaItems.length === 0 ? (
        <View style={{ alignItems: "center", gap: 10, padding: 28 }}>
          <MaterialCommunityIcons name="image-search-outline" size={32} color={colors.primary} />
          <Text selectable style={{ color: colors.ink, fontSize: 17, fontWeight: "900", textAlign: "center" }}>
            {t("noResults")}
          </Text>
          {/* AKILLI BOŞ DURUM (mobil): filtre/arama varsa tek-tıkla temizlet (masaüstüyle parite). */}
          {activeFilterCount > 0 || queryText ? (
            <>
              <Text selectable style={{ color: colors.muted, fontSize: 13, fontWeight: "600", lineHeight: 19, maxWidth: 340, textAlign: "center" }}>
                {activeFilterCount > 0
                  ? `${activeFilterCount} ${translateCopy("filtre sonuçları daraltıyor. Filtreleri temizleyerek tüm ilanları görebilirsin.", language)}`
                  : translateCopy("Aramanla eşleşen ilan yok. Farklı bir kelime deneyebilirsin.", language)}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
                {activeFilterCount > 0 ? (
                  <Pressable accessibilityRole="button" onPress={() => { setPriceRange(""); setMinCommission(0); setMinRate(0); setMinRating(0); setOnlyFeatured(false); router.setParams({ province: undefined, district: undefined }); setStockFilter(""); setStatusOpen(false); setOnlyVerified(false); setCity(""); clearCatFilter(); }} style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.primary, borderRadius: 10, flexDirection: "row", gap: 7, opacity: pressed ? 0.85 : 1, paddingHorizontal: 18, paddingVertical: 11 })}>
                    <MaterialCommunityIcons name="filter-remove-outline" size={16} color="#FFFFFF" />
                    <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "900" }}>{translateCopy("Filtreleri temizle", language)}</Text>
                  </Pressable>
                ) : null}
                {queryText ? (
                  <Pressable accessibilityRole="button" onPress={() => router.setParams({ q: undefined })} style={({ pressed }) => ({ alignItems: "center", borderColor: colors.line, borderRadius: 10, borderWidth: 1, opacity: pressed ? 0.85 : 1, paddingHorizontal: 16, paddingVertical: 11 })}>
                    <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy("Aramayı temizle", language)}</Text>
                  </Pressable>
                ) : null}
              </View>
            </>
          ) : (
            <Text selectable style={{ color: colors.muted, fontSize: 13, fontWeight: "700", lineHeight: 19, textAlign: "center" }}>
              {t("retrySearchFilter")}
            </Text>
          )}
        </View>
      ) : (
        <>
          <ExploreMosaic listings={mosaicListings} width={contentW} onOpen={openListing} />
          {visibleMediaItems.length < mediaItems.length ? (
            <Text selectable style={{ color: colors.muted, fontSize: 12, fontWeight: "800", paddingVertical: 8, textAlign: "center" }}>
              {visibleMediaItems.length} / {countLabel} {translateCopy("ilan", language)}
            </Text>
          ) : null}
          {srvNotice}
        </>
      )}
      </View>
      </View>
      {!isWideWeb && <CompactFooter />}
    </ScrollView>
  );
}

function FilterPanel({
  cities,
  city,
  onCity,
  minCommission,
  onMinCommission,
  priceRange,
  onPriceRange,
  statusOpen,
  onStatusOpen,
  onClear,
  width,
  mobile,
  provinceId,
  districtId,
  onLocation,
  stockFilter,
  onStockFilter,
  onlyVerified,
  onOnlyVerified,
  minRate,
  onMinRate,
  minRating,
  onMinRating,
  onlyFeatured,
  onOnlyFeatured,
  onClose,
  activeCount,
  resultLabel
}: {
  cities: string[];
  city: string;
  onCity: (v: string) => void;
  minCommission: number;
  onMinCommission: (v: number) => void;
  priceRange: string;
  onPriceRange: (v: string) => void;
  statusOpen: boolean;
  onStatusOpen: (v: boolean) => void;
  onClear: () => void;
  width: number;
  // Mobil-özel: masaüstü bu filtreleri üst toolbar'da gösterdiğinden yalnız mobilde çizilir.
  mobile?: boolean;
  provinceId?: number;
  districtId?: number;
  onLocation?: (v: LocationValue) => void;
  stockFilter?: string;
  onStockFilter?: (v: string) => void;
  onlyVerified?: boolean;
  onOnlyVerified?: (v: boolean) => void;
  // MOBİL PARİTE: bu üçü masaüstü toolbar'ında vardı, mobilde HİÇ erişilemiyordu
  // (setMinRate/setMinRating/setOnlyFeatured yalnız isWideWeb dalında çağrılıyordu).
  // Komisyon ORANI (%) bir ortağın baktığı ana metrik — mobilde yokluğu ciddi boşluktu.
  minRate?: number;
  onMinRate?: (v: number) => void;
  minRating?: number;
  onMinRating?: (v: number) => void;
  onlyFeatured?: boolean;
  onOnlyFeatured?: (v: boolean) => void;
  onClose?: () => void;
  activeCount?: number;
  resultLabel?: string;
}) {
  const { language } = useLanguage();
  const commissionPresets = [0, 100, 250, 500];
  const [pMinDraft, setPMinDraft] = useState("");
  const [pMaxDraft, setPMaxDraft] = useState("");
  useEffect(() => {
    const [mn, mx] = priceRange ? priceRange.split("-") : ["", ""];
    setPriceError(null);
    setPMinDraft(mn ? listingNumberInput(Number(mn)) : "");
    setPMaxDraft(mx ? listingNumberInput(Number(mx)) : "");
  }, [priceRange]);
  const [priceError, setPriceError] = useState<string | null>(null);
  const applyPrice = () => {
    const error = filterRangeError(pMinDraft, pMaxDraft);
    setPriceError(error);
    if (!error) onPriceRange(serializePriceRange(pMinDraft, pMaxDraft));
  };
  const hasFilter = Boolean(city) || minCommission > 0 || Boolean(priceRange) || statusOpen || provinceId != null || districtId != null || Boolean(stockFilter) || Boolean(onlyVerified);
  if (mobile && Platform.OS === "web") {
    const inputStyle = { backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1, color: colors.ink, flex: 1, fontSize: 16, height: 44, minWidth: 0, paddingHorizontal: 12 } as const;
    return (
      <CompactFilterPanel activeCount={activeCount} onClear={onClear} onClose={() => onClose?.()} resultLabel={resultLabel ?? translateCopy("İlanlara dön", language)}>
        <CompactFilterSection id="price" label="Fiyat" badge={priceRange ? 1 : 0}>
          <FilterGroup title={translateCopy("Fiyat aralığı (₺)", language)}>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 8, minWidth: 0 }}>
              <TextInput value={pMinDraft} accessibilityLabel="Minimum fiyat" onChangeText={(t) => { setPMinDraft(t); setPriceError(null); }} onBlur={applyPrice} onSubmitEditing={applyPrice} keyboardType="number-pad" inputMode="numeric" placeholder={translateCopy("En az", language)} placeholderTextColor={colors.subtle} style={inputStyle} />
              <View style={{ backgroundColor: colors.line, height: 1, width: 8 }} />
              <TextInput value={pMaxDraft} accessibilityLabel="Maksimum fiyat" onChangeText={(t) => { setPMaxDraft(t); setPriceError(null); }} onBlur={applyPrice} onSubmitEditing={applyPrice} keyboardType="number-pad" inputMode="numeric" placeholder={translateCopy("En çok", language)} placeholderTextColor={colors.subtle} style={inputStyle} />
            </View>
            {priceError ? <Text accessibilityRole="alert" style={{ color: "#B42318", fontSize: 12 }}>{priceError}</Text> : null}
            <FilterOptionGrid options={PRICE_PRESETS.map((p) => ({ key: p.value, label: p.label, active: priceRange === p.value, onPress: () => onPriceRange(priceRange === p.value ? "" : p.value) }))} />
          </FilterGroup>
        </CompactFilterSection>
        <CompactFilterSection id="location" label="Konum" badge={provinceId != null ? 1 : 0}>
          {onLocation ? (
            <FilterGroup title={translateCopy("Konum (İl / İlçe)", language)}>
              <LocationSelector value={{ provinceId, districtId }} onChange={onLocation} showNeighborhood={false} mode="filter" />
            </FilterGroup>
          ) : null}
        </CompactFilterSection>
        <CompactFilterSection id="commission" label="Komisyon" badge={(minCommission > 0 ? 1 : 0) + ((minRate ?? 0) > 0 ? 1 : 0) + (statusOpen ? 1 : 0)}>
          {onMinRate ? (
            <FilterGroup title={translateCopy("En az komisyon oranı (%)", language)}>
              <FilterSegments options={[0, 10, 15, 20, 25].map((r) => ({ key: String(r), label: r === 0 ? translateCopy("Tümü", language) : `%${r}+`, active: (minRate ?? 0) === r, onPress: () => onMinRate(r) }))} />
            </FilterGroup>
          ) : null}
          <FilterGroup divided={Boolean(onMinRate)} title={translateCopy("En az komisyon (₺)", language)}>
            <FilterSegments options={commissionPresets.map((amount) => ({ key: String(amount), label: amount === 0 ? translateCopy("Tümü", language) : `₺${amount}+`, active: minCommission === amount, onPress: () => onMinCommission(amount) }))} />
          </FilterGroup>
          <FilterToggleRow divided active={statusOpen} icon="handshake-outline" label={translateCopy("Ortak satışa açık", language)} onPress={() => onStatusOpen(!statusOpen)} />
        </CompactFilterSection>
        <CompactFilterSection id="seller" label="Satıcı" badge={((minRating ?? 0) > 0 ? 1 : 0) + (onlyVerified ? 1 : 0)}>
          {onMinRating ? (
            <FilterGroup title={translateCopy("Satıcı puanı (en az)", language)}>
              <FilterSegments options={[0, 4, 4.5].map((r) => ({ key: String(r), label: r === 0 ? translateCopy("Tümü", language) : `${r}+`, icon: r > 0 ? ("star" as const) : undefined, active: (minRating ?? 0) === r, onPress: () => onMinRating(r) }))} />
            </FilterGroup>
          ) : null}
          {onOnlyVerified ? <FilterToggleRow divided={Boolean(onMinRating)} active={Boolean(onlyVerified)} icon="shield-check-outline" label={translateCopy("Sadece onaylı satıcılar", language)} onPress={() => onOnlyVerified(!onlyVerified)} /> : null}
        </CompactFilterSection>
        <CompactFilterSection id="other" label="Diğer" badge={(stockFilter ? 1 : 0) + (onlyFeatured ? 1 : 0)}>
          {onStockFilter ? (
            <FilterGroup title={translateCopy("Stok Durumu", language)}>
              <FilterSegments options={([["", "Tümü"], ["in", "Stokta var"], ["low", "Az stok"]] as const).map(([val, lbl]) => ({ key: val || "all", label: translateCopy(lbl, language), active: (stockFilter ?? "") === val, onPress: () => onStockFilter(val) }))} />
            </FilterGroup>
          ) : null}
          {onOnlyFeatured ? <FilterToggleRow divided={Boolean(onStockFilter)} active={Boolean(onlyFeatured)} icon="star-outline" label={translateCopy("Öne çıkan ilanlar", language)} onPress={() => onOnlyFeatured(!onlyFeatured)} /> : null}
        </CompactFilterSection>
      </CompactFilterPanel>
    );
  }
  return (
    <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 18, padding: 16, width }}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
        <MaterialCommunityIcons name="filter-variant" size={18} color={colors.primaryDark} />
        <Text style={{ color: colors.ink, flex: 1, fontSize: 16, fontWeight: "900" }}>{translateCopy("Filtrele", language)}</Text>
        {hasFilter ? (
          <Pressable onPress={onClear}>
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: "900" }}>{translateCopy("Temizle", language)}</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={{ gap: 8 }}>
        <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>{translateCopy("Durum", language)}</Text>
        <Pressable
          onPress={() => onStatusOpen(!statusOpen)}
          style={{ alignItems: "center", backgroundColor: statusOpen ? colors.primarySoft : colors.surfaceAlt, borderColor: statusOpen ? colors.primary : colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 10 }}
        >
          <MaterialCommunityIcons name={statusOpen ? "checkbox-marked" : "checkbox-blank-outline"} size={18} color={statusOpen ? colors.primary : colors.muted} />
          <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "700" }}>{translateCopy("Ortak satışa açık", language)}</Text>
        </Pressable>
      </View>

      <View style={{ gap: 8 }}>
        <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>{translateCopy("Fiyat aralığı (₺)", language)}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {PRICE_PRESETS.map((p) => {
            const on = priceRange === p.value;
            return (
              <Pressable key={p.value} onPress={() => onPriceRange(on ? "" : p.value)} style={{ backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 7 }}>
                <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 11.5, fontWeight: "800" }}>{p.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
          <TextInput
            value={pMinDraft}
            accessibilityLabel="Minimum fiyat"
            onChangeText={(t) => { setPMinDraft(t); setPriceError(null); }}
            keyboardType="number-pad"
            placeholder={translateCopy("En az", language)}
            placeholderTextColor={colors.subtle}
            style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 8, borderWidth: 1, color: colors.ink, flex: 1, fontSize: 16, height: 44, minWidth: 0, paddingHorizontal: 10 }}
          />
          <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "800" }}>—</Text>
          <TextInput
            value={pMaxDraft}
            accessibilityLabel="Maksimum fiyat"
            onChangeText={(t) => { setPMaxDraft(t); setPriceError(null); }}
            keyboardType="number-pad"
            placeholder={translateCopy("En çok", language)}
            placeholderTextColor={colors.subtle}
            onSubmitEditing={applyPrice}
            style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 8, borderWidth: 1, color: colors.ink, flex: 1, fontSize: 16, height: 44, minWidth: 0, paddingHorizontal: 10 }}
          />
          <Pressable onPress={applyPrice} style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 8, height: 42, justifyContent: "center", paddingHorizontal: 14 }}>
            <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "900" }}>{translateCopy("Uygula", language)}</Text>
          </Pressable>
        </View>
        {priceError && <Text accessibilityRole="alert" style={{ color: "#B42318", fontSize: 12 }}>{priceError}</Text>}
      </View>

      <View style={{ gap: 8 }}>
        <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>{translateCopy("Komisyon (en az)", language)}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {commissionPresets.map((amount) => {
            const active = minCommission === amount;
            return (
              <Pressable
                key={amount}
                onPress={() => onMinCommission(amount)}
                style={{ backgroundColor: active ? colors.primary : colors.surfaceAlt, borderColor: active ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}
              >
                <Text style={{ color: active ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>
                  {amount === 0 ? translateCopy("Tümü", language) : `₺${amount}+`}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Komisyon ORANI (%) — masaüstü toolbar paritesi. */}
      {onMinRate ? (
        <View style={{ gap: 8 }}>
          <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>{translateCopy("Komisyon oranı (en az)", language)}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {[10, 15, 20, 25].map((r) => {
              const on = (minRate ?? 0) === r;
              return (
                <Pressable key={r} accessibilityRole="button" onPress={() => onMinRate(on ? 0 : r)} style={{ backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>%{r}+</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {/* Satıcı puanı — masaüstü toolbar paritesi. */}
      {onMinRating ? (
        <View style={{ gap: 8 }}>
          <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>{translateCopy("Satıcı puanı (en az)", language)}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {[4, 4.5].map((r) => {
              const on = (minRating ?? 0) === r;
              return (
                <Pressable key={r} accessibilityRole="button" onPress={() => onMinRating(on ? 0 : r)} style={{ alignItems: "center", backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 4, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <MaterialCommunityIcons name="star" size={13} color={on ? "#FFFFFF" : colors.gold} />
                  <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>{r}+</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {/* Öne çıkan ilanlar — masaüstü toolbar paritesi. */}
      {onOnlyFeatured ? (
        <Pressable accessibilityRole="button" accessibilityState={{ checked: Boolean(onlyFeatured) }} onPress={() => onOnlyFeatured(!onlyFeatured)} style={{ alignItems: "center", flexDirection: "row", gap: 9 }}>
          <View style={{ alignItems: "center", backgroundColor: onlyFeatured ? colors.primary : colors.surface, borderColor: onlyFeatured ? colors.primary : colors.line, borderRadius: 6, borderWidth: 1.5, height: 20, justifyContent: "center", width: 20 }}>
            {onlyFeatured ? <MaterialCommunityIcons name="check" size={13} color="#FFFFFF" /> : null}
          </View>
          <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "700" }}>{translateCopy("Öne çıkan ilanlar", language)}</Text>
        </Pressable>
      ) : null}

      {/* Mobil: masaüstü toolbar'ındaki il/ilçe + stok + onaylı-satıcı filtreleri burada. */}
      {mobile && onLocation ? (
        <View style={{ gap: 8, zIndex: 20 }}>
          <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>{translateCopy("Konum (İl / İlçe)", language)}</Text>
          <LocationSelector value={{ provinceId, districtId }} onChange={onLocation} showNeighborhood={false} mode="filter" />
        </View>
      ) : null}

      {mobile && onStockFilter ? (
        <View style={{ gap: 8 }}>
          <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>{translateCopy("Stok Durumu", language)}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {([["", "Tümü"], ["in", "Stokta var"], ["low", "Az stok"]] as const).map(([val, lbl]) => {
              const on = (stockFilter ?? "") === val;
              return (
                <Pressable key={val || "all"} onPress={() => onStockFilter(on ? "" : val)} style={{ backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>{translateCopy(lbl, language)}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      {mobile && onOnlyVerified ? (
        <Pressable onPress={() => onOnlyVerified(!onlyVerified)} style={{ alignItems: "center", backgroundColor: onlyVerified ? colors.primarySoft : colors.surfaceAlt, borderColor: onlyVerified ? colors.primary : colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 10 }}>
          <MaterialCommunityIcons name={onlyVerified ? "checkbox-marked" : "checkbox-blank-outline"} size={18} color={onlyVerified ? colors.primary : colors.muted} />
          <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "700" }}>{translateCopy("Sadece onaylı satıcılar", language)}</Text>
        </Pressable>
      ) : null}

      {/* Masaüstü sidebar'ında düz şehir listesi (mobilde yerini LocationSelector alır). */}
      {!mobile ? (
        <View style={{ gap: 8 }}>
          <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>{translateCopy("Şehir", language)}</Text>
          <View style={{ gap: 4 }}>
            <Pressable onPress={() => onCity("")} style={{ alignItems: "center", flexDirection: "row", gap: 8, paddingVertical: 6 }}>
              <MaterialCommunityIcons name={city === "" ? "radiobox-marked" : "radiobox-blank"} size={18} color={city === "" ? colors.primary : colors.muted} />
              <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "700" }}>{translateCopy("Tüm şehirler", language)}</Text>
            </Pressable>
            {cities.map((c) => {
              const active = city === c;
              return (
                <Pressable key={c} onPress={() => onCity(active ? "" : c)} style={{ alignItems: "center", flexDirection: "row", gap: 8, paddingVertical: 6 }}>
                  <MaterialCommunityIcons name={active ? "radiobox-marked" : "radiobox-blank"} size={18} color={active ? colors.primary : colors.muted} />
                  <Text numberOfLines={1} style={{ color: colors.ink, flex: 1, fontSize: 13, fontWeight: "700" }}>{c}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function FilterDropdown({ label, value, options, onSelect, searchable }: { label: string; value: string | number; options: Array<{ label: string; value: string | number }>; onSelect: (value: string | number) => void; searchable?: boolean }) {
  const { language } = useLanguage();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = options.find((o) => o.value === value);
  const active = value !== "" && value !== 0;
  const filtered = searchable && query.trim()
    ? options.filter((o) => searchKey(o.label).includes(searchKey(query)))
    : options;
  function close() {
    setOpen(false);
    setQuery("");
  }
  // ÇAPALI KATMAN: eskiden ebeveyne göre absolute'du → `overflow:hidden` kapsayıcıda
  // kırpılıyor, zIndex savaşına giriyor ve ekran altında taşabiliyordu.
  const { ref: anchorRef, rect: anchorRect, measure } = useAnchor(open);
  return (
    <View>
      <View ref={anchorRef} collapsable={false} onLayout={measure}>
        <Pressable
          onPress={() => { if (open) { close(); return; } measure(); setOpen(true); }}
          style={{ alignItems: "center", backgroundColor: active ? colors.primarySoft : colors.surfaceAlt, borderColor: active ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, paddingHorizontal: 12, paddingVertical: 8 }}
        >
          <Text style={{ color: active ? colors.primaryDark : colors.ink, fontSize: 13, fontWeight: active ? "900" : "700" }}>
            {translateCopy(active && selected ? selected.label : label, language)}
          </Text>
          <MaterialCommunityIcons name={open ? "chevron-up" : "chevron-down"} size={15} color={colors.muted} />
        </Pressable>
      </View>
      <AnchoredDropdown visible={open} anchor={anchorRect} onClose={close} maxHeight={320} minWidth={220}>
        {searchable ? (
          <View style={{ paddingHorizontal: 10, paddingVertical: 8 }}>
            <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 8, borderWidth: 1, flexDirection: "row", gap: 6, paddingHorizontal: 10 }}>
              <MaterialCommunityIcons name="magnify" size={15} color={colors.muted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={translateCopy("Şehir ara", language)}
                placeholderTextColor={colors.muted}
                autoFocus
                style={{ color: colors.ink, flex: 1, fontSize: 13, fontWeight: "600", height: 36, paddingVertical: 0 }}
              />
            </View>
          </View>
        ) : null}
        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
          {filtered.length === 0 ? (
            <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600", paddingHorizontal: 14, paddingVertical: 10 }}>{translateCopy("Sonuç yok", language)}</Text>
          ) : (
            filtered.map((opt) => {
              const isSel = opt.value === value;
              return (
                <Pressable
                  key={`${opt.value}`}
                  onPress={() => { onSelect(opt.value); close(); }}
                  style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.surfaceAlt : "transparent", flexDirection: "row", gap: 8, paddingHorizontal: 14, paddingVertical: 10 })}
                >
                  <MaterialCommunityIcons name={isSel ? "check-circle" : "circle-outline"} size={16} color={isSel ? colors.primary : colors.subtle} />
                  <Text style={{ color: colors.ink, fontSize: 13, fontWeight: isSel ? "900" : "600" }}>{translateCopy(opt.label, language)}</Text>
                </Pressable>
              );
            })
          )}
        </ScrollView>
      </AnchoredDropdown>
    </View>
  );
}

/** Masaüstü filtre paneli bölümü: ikonlu başlık + (seçiliyse) mavi nokta ve "Kaldır"; bölümler ince çizgiyle ayrılır. */
function SideSection({ icon, title, active, onClear, zIndex, children }: { icon: string; title: string; active?: boolean; onClear?: () => void; zIndex?: number; children: React.ReactNode }) {
  const { language } = useLanguage();
  return (
    <View style={{ borderBottomColor: colors.line, borderBottomWidth: 1, gap: 9, paddingHorizontal: 16, paddingVertical: 14, position: "relative", zIndex: zIndex ?? 1 }}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 7 }}>
        <MaterialCommunityIcons name={icon as any} size={15} color={active ? colors.primary : colors.muted} />
        <Text style={{ color: colors.ink, flex: 1, fontSize: 13, fontWeight: "800" }}>{translateCopy(title, language)}</Text>
        {active && onClear ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`${translateCopy(title, language)} — ${translateCopy("kaldır", language)}`} onPress={onClear} hitSlop={6}>
            <Text style={{ color: colors.primary, fontSize: 11.5, fontWeight: "800" }}>{translateCopy("Kaldır", language)}</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** Eşit genişlikli seçenek ızgarası (kaydırmasız, satır başına en çok 4 / 3). */
function OptionGrid({ options, value, onSelect }: { options: Array<{ value: string | number; label: string }>; value: string | number; onSelect: (v: string | number) => void }) {
  const { language } = useLanguage();
  const perRow = options.length === 3 ? 3 : 2;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={String(o.value)} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onSelect(o.value)} style={({ hovered }: any) => ({ alignItems: "center", backgroundColor: on ? colors.primary : hovered ? colors.primarySoft : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 10, borderWidth: 1, flexBasis: perRow === 3 ? "30%" : "46%", flexGrow: 1, justifyContent: "center", minHeight: 36, paddingHorizontal: 6 })}>
            <Text numberOfLines={1} style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12.5, fontWeight: on ? "900" : "700" }}>{translateCopy(o.label, language)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Panelde açık duran fiyat aralığı: En az / En çok alanları + Uygula; altında hazır aralıklar. */
function InlinePriceRange({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { language } = useLanguage();
  const [minVal, setMinVal] = useState("");
  const [maxVal, setMaxVal] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const [mn, mx] = value ? value.split("-") : ["", ""];
    setError(null);
    setMinVal(mn ? listingNumberInput(Number(mn)) : "");
    setMaxVal(mx ? listingNumberInput(Number(mx)) : "");
  }, [value]);
  const apply = () => {
    const e = filterRangeError(minVal, maxVal);
    setError(e);
    if (e) return;
    onChange(serializePriceRange(minVal, maxVal));
  };
  const inputStyle = { backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 10, borderWidth: 1, color: colors.ink, flex: 1, fontSize: 13.5, fontWeight: "600" as const, height: 38, minWidth: 0, paddingHorizontal: 10 };
  return (
    <View style={{ gap: 8 }}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
        <TextInput testID="price-min" value={minVal} accessibilityLabel="Minimum fiyat" onChangeText={(t) => { setMinVal(t); setError(null); }} onSubmitEditing={apply} keyboardType="number-pad" placeholder={translateCopy("En az ₺", language)} placeholderTextColor={colors.subtle} style={inputStyle} />
        <Text style={{ color: colors.subtle, fontWeight: "800" }}>–</Text>
        <TextInput testID="price-max" value={maxVal} accessibilityLabel="Maksimum fiyat" onChangeText={(t) => { setMaxVal(t); setError(null); }} onSubmitEditing={apply} keyboardType="number-pad" placeholder={translateCopy("En çok ₺", language)} placeholderTextColor={colors.subtle} style={inputStyle} />
        <Pressable testID="price-apply" accessibilityRole="button" accessibilityLabel={translateCopy("Fiyatı uygula", language)} onPress={apply} style={({ hovered }: any) => ({ alignItems: "center", backgroundColor: hovered ? colors.primaryDark : colors.primary, borderRadius: 10, height: 38, justifyContent: "center", width: 38 })}>
          <MaterialCommunityIcons name="magnify" size={18} color="#FFFFFF" />
        </Pressable>
      </View>
      {error ? <Text accessibilityRole="alert" style={{ color: "#B42318", fontSize: 12 }}>{error}</Text> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
        {PRICE_PRESETS.map((p) => {
          const on = value === p.value;
          return (
            <Pressable key={p.value} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onChange(on ? "" : p.value)} style={({ hovered }: any) => ({ backgroundColor: on ? colors.primary : hovered ? colors.primarySoft : "transparent", borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 4 })}>
              <Text style={{ color: on ? "#FFFFFF" : colors.muted, fontSize: 11.5, fontWeight: "800" }}>{p.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// Fiyat aralığı filtresi: hazır aralıklar + serbest min/max girişi (value "min-max").
const PRICE_PRESETS: Array<{ label: string; value: string }> = [
  { label: "0 - ₺1.000", value: "0-1000" },
  { label: "₺1.000 - ₺5.000", value: "1000-5000" },
  { label: "₺5.000 - ₺20.000", value: "5000-20000" },
  { label: "₺20.000 - ₺100.000", value: "20000-100000" },
  { label: "₺100.000+", value: "100000-" }
];
function formatPriceLabel(value: string): string | null {
  if (!value) return null;
  const [mnRaw, mxRaw] = value.split("-");
  const mn = mnRaw ? Number(mnRaw) : 0;
  const mx = mxRaw ? Number(mxRaw) : 0;
  const fmt = (n: number) => `₺${new Intl.NumberFormat("tr-TR").format(n)}`;
  if (mn && mx) return `${fmt(mn)}–${fmt(mx)}`;
  if (mn && !mx) return `${fmt(mn)}+`;
  if (!mn && mx) return `≤ ${fmt(mx)}`;
  return null;
}
// Aranabilir çoklu-seçim marka filtresi (Sahibinden marka arama kutusu gibi).
function PriceRangeFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { language } = useLanguage();
  const [open, setOpen] = useState(false);
  const [minVal, setMinVal] = useState("");
  const [maxVal, setMaxVal] = useState("");
  useEffect(() => {
    const [mn, mx] = value ? value.split("-") : ["", ""];
    setPriceError(null);
    setMinVal(mn ? listingNumberInput(Number(mn)) : "");
    setMaxVal(mx ? listingNumberInput(Number(mx)) : "");
  }, [value, open]);
  const active = Boolean(value);
  const label = formatPriceLabel(value) ?? translateCopy("Fiyat", language);
  const [priceError, setPriceError] = useState<string | null>(null);
  function applyCustom() {
    const error = filterRangeError(minVal, maxVal);
    setPriceError(error);
    if (error) return;
    onChange(serializePriceRange(minVal, maxVal));
    setOpen(false);
  }
  // ÇAPALI KATMAN (ebeveyne-absolute → kırpılma/taşma sorunu giderildi).
  const { ref: anchorRef, rect: anchorRect, measure } = useAnchor(open);
  return (
    <View>
      <View ref={anchorRef} collapsable={false} onLayout={measure}>
        <Pressable
          onPress={() => { if (open) { setOpen(false); return; } measure(); setOpen(true); }}
          style={{ alignItems: "center", backgroundColor: active ? colors.primarySoft : colors.surfaceAlt, borderColor: active ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, paddingHorizontal: 12, paddingVertical: 8 }}
        >
          <MaterialCommunityIcons name="cash" size={14} color={active ? colors.primaryDark : colors.muted} />
          <Text style={{ color: active ? colors.primaryDark : colors.ink, fontSize: 13, fontWeight: active ? "900" : "700" }}>{label}</Text>
          <MaterialCommunityIcons name={open ? "chevron-up" : "chevron-down"} size={15} color={colors.muted} />
        </Pressable>
      </View>
      <AnchoredDropdown visible={open} anchor={anchorRect} onClose={() => setOpen(false)} maxHeight={360} minWidth={260}>
          <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, gap: 10, padding: 12 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {PRICE_PRESETS.map((p) => {
                const on = value === p.value;
                return (
                  <Pressable key={p.value} onPress={() => { onChange(p.value); setOpen(false); }} style={{ backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 6 }}>
                    <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 11.5, fontWeight: "800" }}>{p.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={{ backgroundColor: colors.line, height: 1 }} />
            <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "800" }}>{translateCopy("Kendi aralığın (₺)", language)}</Text>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
              <TextInput
                value={minVal}
                accessibilityLabel="Minimum fiyat"
                onChangeText={(t) => { setMinVal(t); setPriceError(null); }}
                keyboardType="number-pad"
                placeholder={translateCopy("En az", language)}
                placeholderTextColor={colors.subtle}
                style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 8, borderWidth: 1, color: colors.ink, flex: 1, fontSize: 14, height: 40, paddingHorizontal: 10 }}
              />
              <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "800" }}>—</Text>
              <TextInput
                value={maxVal}
                accessibilityLabel="Maksimum fiyat"
                onChangeText={(t) => { setMaxVal(t); setPriceError(null); }}
                keyboardType="number-pad"
                placeholder={translateCopy("En çok", language)}
                placeholderTextColor={colors.subtle}
                onSubmitEditing={applyCustom}
                style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 8, borderWidth: 1, color: colors.ink, flex: 1, fontSize: 14, height: 40, paddingHorizontal: 10 }}
              />
            </View>
            {priceError && <Text accessibilityRole="alert" style={{ color: "#B42318", fontSize: 12 }}>{priceError}</Text>}
            <View style={{ flexDirection: "row", gap: 8 }}>
              {active ? (
                <Pressable onPress={() => { onChange(""); setOpen(false); }} style={{ alignItems: "center", borderColor: colors.line, borderRadius: 9, borderWidth: 1, flex: 1, paddingVertical: 10 }}>
                  <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy("Temizle", language)}</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={applyCustom} style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 9, flex: 1, paddingVertical: 10 }}>
                <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "900" }}>{translateCopy("Uygula", language)}</Text>
              </Pressable>
            </View>
          </ScrollView>
      </AnchoredDropdown>
    </View>
  );
}


function SidebarListing({ listing, owner, showStock }: { listing: Listing; owner?: User; showStock?: boolean }) {
  void owner;
  const { language } = useLanguage();
  const commission = commissionAmount(listing);
  return (
    <PressLink href={`/listing/${listing.id}`} accessibilityLabel={displayListingTitle(listing.title)} pressedOpacity={0.8} style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
        <View style={{ backgroundColor: colors.line, borderRadius: 10, height: 56, overflow: "hidden", width: 56 }}>
          <SafeRemoteImage uri={listing.image} style={{ height: "100%", width: "100%" }} contentFit="cover" transition={120} />
        </View>
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{displayListingTitle(listing.title)}</Text>
          <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
            <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>{money(listing.price)}</Text>
            <Text numberOfLines={1} style={{ color: colors.primaryDark, fontSize: 11, fontWeight: "900" }}>{translateCopy("Kazanç", language)} {money(commission)}</Text>
          </View>
          {showStock ? (
            <Text style={{ color: colors.accent, fontSize: 10, fontWeight: "900" }}>{translateCopy("Son", language)} {listing.stockCount} {translateCopy("stok!", language)}</Text>
          ) : (
            <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, fontWeight: "700" }}>{displayText(listing.location)}</Text>
          )}
        </View>
    </PressLink>
  );
}

function ExploreStat({ icon, label, value }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; value: string }) {
  const { language } = useLanguage();

  return (
    <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 8, borderWidth: 1, flex: 1, flexDirection: "row", gap: 6, minHeight: 44, paddingHorizontal: 8 }}>
      <MaterialCommunityIcons name={icon} size={16} color={colors.primary} />
      <Text numberOfLines={1} style={{ color: colors.muted, flex: 1, fontSize: 11, fontWeight: "900" }}>
        {translateCopy(label, language)}
      </Text>
      <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, fontVariant: ["tabular-nums"], fontWeight: "900" }}>
        {value}
      </Text>
    </View>
  );
}

function exploreScore(listing: Listing, seed: number) {
  const recency = isNewListing(listing.createdAt) ? 120 : 0;
  const base = listing.favoriteCount * 3 + listing.leadCount * 7 + listing.partnerCount * 5;
  const rotation = ((listing.id.charCodeAt(listing.id.length - 1) || 0) * 17 + seed * 31) % 97;
  return base + recency + rotation;
}

function isNewListing(value: string) {
  const date = new Date(value);
  // Gerçek "şimdi" (REFERENCE_NOW dondurulmuştu → 30 Haziran sonrası ilanlar hiç "yeni"
  // sayılmıyor, zamanla kötüleşiyordu). Explore feed'i mount-gate'li → hidrasyon güvenli.
  const age = Date.now() - date.getTime();
  return Number.isFinite(age) && age >= 0 && age < 7 * 24 * 60 * 60 * 1000;
}

function isVideoUri(uri: string) {
  return /\.(mp4|mov|m4v|webm)(\?|$)/i.test(uri);
}
