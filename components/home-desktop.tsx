import { useContentWidth } from "@/lib/layout";
import { listingInCategoryNode, listingRootNode } from "@/lib/category-match";
import { marketplaceCardGrid } from "@/lib/card-layout";
import { ListingCard } from "@/components/listing-card";
import { displayListingTitle } from "@/lib/listing-title";
import { UserAvatar } from "@/components/user-avatar";
import { MaterialCommunityIcons } from "@/components/icons";
import { LinearGradient } from "expo-linear-gradient";
import { Link, useRouter, type Href } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, TextInput, View, type ViewInstance } from "react-native";

import { BrandFilter } from "@/components/brand-filter";
import { Mascot } from "@/components/brand/Mascot";
import { colors, heroGradient, shadow } from "@/components/colors";
import { PressLink } from "@/components/ui";
import { SafeRemoteImage } from "@/components/safe-remote-image";
import { categoryChipLabel, getCategoryIcon, getCategoryShortLabel } from "@/lib/categories";
import { getFormSchema, resolveFormKey, type CategoryNode, type FieldDef } from "@/lib/category-tree";
import { LocationSelector, type LocationValue } from "@/components/location-selector";
import { NUM_RANGE_FILTERS } from "@/lib/filter-fields";
import { matchesLocationFilter } from "@/lib/locations";
import { commissionAmount, commissionRatePct, groupThousands, moneyIn } from "@/lib/format";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { MarketplaceRetry } from "@/components/marketplace-retry";
import { Skeleton } from "@/components/skeleton";
import { getRecent } from "@/lib/recent";
import { loadPartnerDirectory, type PartnerDirectoryEntry } from "@/lib/supabase-data";
import { displayText } from "@/lib/text";
import type { Listing } from "@/lib/types";
import { useStore } from "@/lib/use-store";
import { CATALOGUE_TOTAL_CAP, catalogueCountLabel, catalogueRanges, useCatalogueFill, useServerCatalogue, type WebCatalogueSort } from "@/lib/web-catalogue";
import { RetryNotice } from "@/components/retry-notice";


// Bir kategori düğümünün tüm alt etiketleri (hiyerarşik filtre için).
function descendantLabels(node: CategoryNode, out: string[] = []): string[] {
  out.push(node.label);
  for (const ch of node.children ?? []) descendantLabels(ch, out);
  return out;
}

export function HomeDesktop() {
  const pageWidth = useContentWidth();
  const [gridWidth, setGridWidth] = useState(0);
  const cardGrid = marketplaceCardGrid({ available: gridWidth || Math.max(300, Math.min(1280, pageWidth - 40) - 268), gap: 14, minCardWidth: 170, maxCardWidth: 210, minColumns: 2, maxColumns: 7 });
  const { language } = useLanguage();
  const router = useRouter();
  const { categoryTree, listings, findUser, isFavorite, toggleFavorite, marketplaceInitialLoading, marketplaceLoadFailed, retryMarketplace } = useStore();

  const active = useMemo(() => listings.filter((l) => l.status === "active"), [listings]);
  // Filtreler
  const [selectedNode, setSelectedNode] = useState<CategoryNode | null>(null);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [priceMin, setPriceMin] = useState("");
  const [priceMax, setPriceMax] = useState("");
  // Konum: eskiden yalnız MEVCUT ilanlarda geçen şehirlerden (en fazla 60) seçilebiliyordu
  // ve ilçe yoktu. Artık tüm 81 il + ilçe seçilebilir (keşfet/kategori ile aynı seçici).
  const [loc, setLoc] = useState<LocationValue>({});
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [onlyFeatured, setOnlyFeatured] = useState(false);
  const [minCommission, setMinCommission] = useState(0);
  const [minRate, setMinRate] = useState(0);                 // en az komisyon ORANI (%)
  const [commTypeFilter, setCommTypeFilter] = useState<"all" | "rate" | "fixed">("all");
  const [minRating, setMinRating] = useState(0);             // en az satıcı puanı
  const [onlyVerified, setOnlyVerified] = useState(false);   // doğrulanmış satıcı
  const [inStock, setInStock] = useState(false);
  const [onlyNew, setOnlyNew] = useState(false);
  // Kategori-özel facet (Yakıt/Isıtma/İç Özellik…) + sayısal aralık (m²/km/yıl…) — Keşfet paritesi.
  const [attrFilters, setAttrFilters] = useState<Record<string, string[]>>({});
  const [numRange, setNumRange] = useState<Record<string, { min: string; max: string }>>({});
  const [sortMode, setSortMode] = useState<"featured" | "newest" | "priceAsc" | "priceDesc" | "commission" | "commissionRate" | "rating">("featured");
  const [visibleCount, setVisibleCount] = useState(18);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  useEffect(() => { setRecentIds(getRecent()); }, []);
  // ÖNE ÇIKAN ORTAKLAR — mevcut /ortaklar dizini kaynağı (loadPartnerDirectory). Ana sayfada
  // performansa göre; ortakları platforma çeker. Yalnız gerçek aktiviteli ortaklar (boş profil yok).
  const [featuredPartners, setFeaturedPartners] = useState<PartnerDirectoryEntry[]>([]);
  useEffect(() => {
    void loadPartnerDirectory({ sort: "performance", limit: 12 })
      .then((ps) => setFeaturedPartners(ps.filter((p) => p.confirmedSales > 0 || p.completedPartnerships > 0 || p.activePartnerships > 0).slice(0, 8)))
      .catch(() => {});
  }, []);
  const recentListings = useMemo(() => recentIds.map((id) => listings.find((l) => l.id === id)).filter((l): l is Listing => !!l && l.status === "active").slice(0, 8), [recentIds, listings]);

  const pMin = Number(priceMin.replace(/[^\d]/g, "")) || 0;
  const pMax = Number(priceMax.replace(/[^\d]/g, "")) || 0;

  // Seçili kategorinin (ve tüm alt kategorilerinin) etiket kümesi.
  const catLabelSet = useMemo(() => (selectedNode ? new Set(descendantLabels(selectedNode).map((s) => s.toLocaleLowerCase("tr-TR"))) : null), [selectedNode]);

  // Kategori-özel filtre: seçili düğümün şemasından facet + sayısal alanlar (Keşfet ile aynı mantık).
  const catSchema = useMemo(() => (selectedNode ? getFormSchema(resolveFormKey([selectedNode])) : undefined), [selectedNode]);
  const catFacets = useMemo<FieldDef[]>(() => (catSchema ? catSchema.fields.filter((f) => {
    const n = f.options?.length ?? 0;
    if (f.key === "seller") return false;
    if (f.key === "brand" && f.type === "select" && n > 16) return false; // marka ayrı aranabilir filtreye
    if (f.type === "select") return n >= 2 && n <= 80;
    if (f.type === "multiselect") return n >= 2 && n <= 80;
    return false;
  }) : []), [catSchema]);
  const catBrandField = useMemo<FieldDef | undefined>(() => (catSchema ? catSchema.fields.find((f) => f.key === "brand" && f.type === "select" && (f.options?.length ?? 0) > 16) : undefined), [catSchema]);
  const catNums = useMemo(() => {
    if (!catSchema) return [] as Array<{ key: string; label: string; suffix?: string }>;
    const keys = new Set(catSchema.fields.map((f) => f.key));
    const seen = new Set<string>();
    return NUM_RANGE_FILTERS.filter((f) => keys.has(f.key) && !seen.has(f.label) && (seen.add(f.label), true));
  }, [catSchema]);
  const toggleAttr = (key: string, val: string) => setAttrFilters((s) => { const cur = s[key] ?? []; const next = cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val]; const copy = { ...s }; if (next.length) copy[key] = next; else delete copy[key]; return copy; });
  const setNum = (key: string, side: "min" | "max", v: string) => setNumRange((s) => ({ ...s, [key]: { min: s[key]?.min ?? "", max: s[key]?.max ?? "", [side]: v } }));
  // Kategori değişince facet/sayısal seçimler kategoriye özel olduğundan sıfırlanır.
  useEffect(() => { setAttrFilters({}); setNumRange({}); }, [selectedNode?.key]);
  const matchesCat = (l: Listing) => !selectedNode || listingInCategoryNode(l, selectedNode);

  // ÖLÇEK: herhangi bir filtre/kategori/varsayılan-dışı sıralama etkinken sonuç ve GERÇEK toplam
  // SUNUCUDAN gelir (mobile_catalogue_page; bellek penceresiyle sınırlı değil). Hiçbir şey etkin
  // değilken eski davranış (store akışı). RPC yoksa/hata verirse yerel süzme sürer (srv.ready=false).
  const criteriaActive = Boolean(selectedNode) || pMin > 0 || pMax > 0 || loc.provinceId != null || onlyOpen || onlyFeatured || minCommission > 0 || minRate > 0
    || commTypeFilter !== "all" || minRating > 0 || onlyVerified || inStock || onlyNew || Object.keys(attrFilters).length > 0
    || Object.keys(catalogueRanges(catNums, numRange)).length > 0 || sortMode !== "featured";
  const srvTrail = useMemo<CategoryNode[]>(() => {
    if (!selectedNode) return [];
    for (const root of categoryTree) {
      if (root.key === selectedNode.key) return [root];
      const child = (root.children ?? []).find((ch) => ch === selectedNode);
      if (child) return [root, child];
    }
    return [selectedNode];
  }, [categoryTree, selectedNode]);
  const srvRanges = catalogueRanges(catNums, numRange);
  const srvSort: WebCatalogueSort = sortMode === "featured" ? "recommended" : sortMode;
  const srv = useServerCatalogue({
    enabled: criteriaActive,
    criteria: { trail: srvTrail, priceMin: pMin, priceMax: pMax, provinceId: loc.provinceId, districtId: loc.districtId, attrs: attrFilters, ranges: srvRanges, instant: onlyOpen, onlyFeatured, sort: srvSort,
      minCommission, minRate, minRating, verified: onlyVerified, commissionType: commTypeFilter === "all" ? null : commTypeFilter, stock: inStock ? "in" : null, newerThanDays: onlyNew ? 7 : undefined },
    pageSize: 36
  });
  const useSrv = criteriaActive && srv.ready;
  // Sunucu sonucu geçerli ölçütlere aitse eşlenen süzmeler yerelde tekrar uygulanmaz; bayat
  // sonuçta (yeni ölçüt yüklenirken) hepsi yerelde uygulanır → anında geri bildirim.
  const srvFiltered = useSrv && srv.settled;
  const srvOwners = srv.owners;
  const ownerOf = (id: string) => srvOwners[id] ?? findUser(id);
  const source = useSrv ? srv.listings : active;

  const filtered = useMemo(() => {
    return source.filter((l) => {
      if (!srvFiltered) {
        if (!matchesCat(l)) return false;
        if (pMin && l.price < pMin) return false;
        if (pMax && l.price > pMax) return false;
        if (!matchesLocationFilter(l, loc.provinceId, loc.districtId)) return false;
        // Aşağıdakiler de sunucu yolunda sunucuda (instant/featured/minCommission/minRate/
        // commissionType/minRating/verified/stock/createdAfter).
        if (onlyOpen && l.partnershipMode !== "open") return false;
        if (onlyFeatured && !l.featured) return false;
        if (minCommission && commissionAmount(l) < minCommission) return false;
        if (minRate && commissionRatePct(l) < minRate) return false;
        if (commTypeFilter !== "all" && l.commissionType !== commTypeFilter) return false;
        if (minRating > 0 && (ownerOf(l.ownerId)?.rating ?? 0) < minRating) return false;
        if (onlyVerified) { const o = ownerOf(l.ownerId); if (!o || !(o.verifiedIdentity || o.verifiedPhone)) return false; }
        if (inStock && l.stockCount <= 0) return false;
        if (onlyNew && !(Date.parse(l.createdAt ?? "") > Date.now() - 7 * 86400000)) return false;
      }
      // Kategori-özel facet eşleşmesi (Yakıt=Dizel…): ilan attribute'u seçili değerlerden biriyse geçer.
      // Sunucu yolunda facet'ler sunucuda (attrs / attrsAny).
      for (const key of Object.keys(attrFilters)) {
        const want = attrFilters[key];
        if (srvFiltered) continue;
        const have = l.attributes?.[key];
        const ok = Array.isArray(have) ? have.some((v) => want.includes(String(v))) : want.includes(String(have ?? ""));
        if (!ok) return false;
      }
      // Sayısal aralık (m²/km/yıl…): değer yoksa eler; değer=0 geçerlidir ("yok" ≠ "0").
      for (const nf of srvFiltered ? [] : catNums) {
        const r = numRange[nf.key];
        const mn = r?.min?.trim() ? Number(r.min) : null;
        const mx = r?.max?.trim() ? Number(r.max) : null;
        if (mn === null && mx === null) continue;
        const raw = l.attributes?.[nf.key] ?? (nf.key === "grossM2" ? l.attributes?.m2 : undefined);
        if (raw === undefined || raw === null || raw === "") return false;
        const val = Number(raw);
        if (!Number.isFinite(val)) return false;
        if (mn !== null && val < mn) return false;
        if (mx !== null && val > mx) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, srvFiltered, srvOwners, catLabelSet, pMin, pMax, loc.provinceId, loc.districtId, onlyOpen, onlyFeatured, minCommission, minRate, commTypeFilter, minRating, onlyVerified, inStock, onlyNew, attrFilters, numRange, catNums]);

  const sorted = useMemo(() => {
    // Sunucu yolunda sıra sunucudan gelir (tüm sıralamalar destekli) → yerelde yeniden sıralama yok.
    if (useSrv) return filtered;
    const arr = [...filtered];
    if (sortMode === "priceAsc") arr.sort((a, b) => a.price - b.price);
    else if (sortMode === "priceDesc") arr.sort((a, b) => b.price - a.price);
    else if (sortMode === "newest") arr.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
    else if (sortMode === "commission") arr.sort((a, b) => commissionAmount(b) - commissionAmount(a));
    else if (sortMode === "commissionRate") arr.sort((a, b) => commissionRatePct(b) - commissionRatePct(a));
    else if (sortMode === "rating") arr.sort((a, b) => (ownerOf(b.ownerId)?.rating ?? 0) - (ownerOf(a.ownerId)?.rating ?? 0));
    else arr.sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
    return arr;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, sortMode, srvOwners, useSrv]);

  const grid = sorted.slice(0, visibleCount);
  // Sunucu toplamı gerçek toplamdır; yalnız sunucu üst sınırı aşılınca "100.000+" gösterilir.
  const srvExact = srv.total <= CATALOGUE_TOTAL_CAP;
  const countLabel = useSrv ? catalogueCountLabel(srv, srvExact, filtered.length) : String(filtered.length);
  const canShowMore = visibleCount < filtered.length || (useSrv && srv.hasMore);
  const moreBusy = useSrv && (srv.loadingMore || srv.loading) && visibleCount >= filtered.length;
  // "Daha fazla göster" visibleCount'u artırır; yüklü ilan yetmiyorsa sonraki sunucu sayfası çekilir.
  useCatalogueFill(srv, filtered.length, visibleCount);

  // Filtre/sıralama değişince baştan göster.
  useEffect(() => { setVisibleCount(18); }, [selectedNode, pMin, pMax, loc.provinceId, loc.districtId, onlyOpen, onlyFeatured, minCommission, minRate, commTypeFilter, minRating, onlyVerified, inStock, onlyNew, sortMode, attrFilters, numRange]);

  const topCats = categoryTree.filter((c) => c.label !== "Diğer");
  const popular = topCats.slice(0, 12);
  // Ortak-satış modeli: en çok kazandıran (en yüksek komisyonlu) fırsatlar.
  const topEarn = useMemo(() => [...active].filter((l) => commissionAmount(l) > 0).sort((a, b) => commissionAmount(b) - commissionAmount(a)).slice(0, 10), [active]);
  const activeFilterCount = (selectedNode ? 1 : 0) + (pMin || pMax ? 1 : 0) + (loc.provinceId != null ? 1 : 0) + (onlyOpen ? 1 : 0) + (onlyFeatured ? 1 : 0) + (minCommission ? 1 : 0) + (minRate ? 1 : 0) + (commTypeFilter !== "all" ? 1 : 0) + (minRating ? 1 : 0) + (onlyVerified ? 1 : 0) + (inStock ? 1 : 0) + (onlyNew ? 1 : 0) + Object.keys(attrFilters).length + Object.keys(numRange).length;
  // SONUÇ MODU: sol ağaçtan kategori / filtre seçilince ana sayfa vitrin bölümleri (hero, en çok kazandıran,
  // öne çıkan ortaklar, son gezdiklerin, popüler kategoriler) gizlenir ve seçilen ilanlar sağ sütunun EN
  // ÜSTÜNE çıkar. Eskiden ızgara bu bölümlerin altında kalıyordu: kullanıcı kategoriye basıyor, ekranda hiçbir
  // şey değişmiyor, aşağı kaydırması gerektiğini bilmiyordu. Temizle / Ana sayfaya dön / yenileme → vitrin geri gelir.
  const browsing = activeFilterCount > 0;
  const rightColRef = useRef<ViewInstance>(null);
  const prevSelKey = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const key = selectedNode?.key ?? null;
    if (prevSelKey.current === undefined) { prevSelKey.current = key; return; } // ilk çizim: kaydırma yok
    if (prevSelKey.current === key) return;
    prevSelKey.current = key;
    if (Platform.OS !== "web") return;
    const el = rightColRef.current as unknown as HTMLElement | null;
    requestAnimationFrame(() => { try { el?.scrollIntoView?.({ block: "start", behavior: "smooth" }); } catch { /* desteklenmiyor */ } });
  }, [selectedNode?.key]);
  const selectedRoot = selectedNode ? topCats.find((r) => r.key === selectedNode.key || r.children?.some((c) => c.key === selectedNode.key)) : undefined;
  const resetFilters = () => { setSelectedNode(null); setExpandedKey(null); setPriceMin(""); setPriceMax(""); setLoc({}); setOnlyOpen(false); setOnlyFeatured(false); setMinCommission(0); setMinRate(0); setCommTypeFilter("all"); setMinRating(0); setOnlyVerified(false); setInStock(false); setOnlyNew(false); setAttrFilters({}); setNumRange({}); };
  const COMMISSION_PRESETS: Array<[number, string]> = [[500, "500 ₺+"], [1000, "1.000 ₺+"], [2500, "2.500 ₺+"], [5000, "5.000 ₺+"]];
  const PRICE_PRESETS: Array<[string, string, string]> = [["0", "1000", "0 - 1.000 ₺"], ["1000", "5000", "1.000 - 5.000 ₺"], ["5000", "25000", "5.000 - 25.000 ₺"], ["25000", "100000", "25.000 - 100.000 ₺"], ["100000", "", "100.000 ₺ +"]];
  const SORTS: Array<[typeof sortMode, string]> = [["featured", "Öne çıkanlar"], ["newest", "En yeni"], ["priceAsc", "Fiyat ↑"], ["priceDesc", "Fiyat ↓"], ["commission", "Kazanç"], ["commissionRate", "Komisyon %"], ["rating", "Puan"]];

  return (
    <View style={{ alignItems: "flex-start", alignSelf: "center", flexDirection: "row", gap: 20, maxWidth: 1280, width: "100%" }}>
      {/* SOL: kategori + filtre paneli */}
      <View style={{ gap: 14, width: 248 }}>
        <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, overflow: "hidden" }}>
          <View style={{ alignItems: "center", flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingVertical: 13 }}>
            <MaterialCommunityIcons name="view-grid-outline" size={18} color={colors.primaryDark} />
            <Text style={{ color: colors.ink, fontSize: 14.5, fontWeight: "900" }}>{translateCopy("Kategoriler", language)}</Text>
          </View>
          <View style={{ backgroundColor: colors.line, height: 1 }} />
          <ScrollView style={{ maxHeight: 440 }} nestedScrollEnabled showsVerticalScrollIndicator>
            {topCats.map((n) => {
              const on = selectedNode?.key === n.key;
              const expanded = expandedKey === n.key;
              const children = n.children ?? [];
              return (
                <View key={n.key}>
                  <Pressable
                    onPress={() => { setSelectedNode(n); setExpandedKey(expanded ? null : n.key); }}
                    style={{ alignItems: "center", backgroundColor: on ? colors.primarySoft : "transparent", borderLeftColor: on ? colors.primary : "transparent", borderLeftWidth: 3, flexDirection: "row", gap: 11, paddingHorizontal: 14, paddingVertical: 10 }}
                  >
                    <MaterialCommunityIcons name={getCategoryIcon(n.label)} size={17} color={on ? colors.primaryDark : colors.muted} />
                    <Text numberOfLines={1} style={{ color: on ? colors.primaryDark : colors.ink, flex: 1, fontSize: 13, fontWeight: on ? "900" : "600" }}>{translateCopy(categoryChipLabel(n.label), language)}</Text>
                    {children.length ? <MaterialCommunityIcons name={expanded ? "chevron-down" : "chevron-right"} size={16} color={colors.subtle} /> : null}
                  </Pressable>
                  {expanded && children.length ? (
                    <View style={{ backgroundColor: colors.surfaceAlt, paddingVertical: 4 }}>
                      <Pressable onPress={() => setSelectedNode(n)} style={{ paddingHorizontal: 16, paddingLeft: 44, paddingVertical: 8 }}>
                        <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Tümü", language)} · {translateCopy(n.label, language)}</Text>
                      </Pressable>
                      {children.map((ch) => {
                        const con = selectedNode?.key === ch.key;
                        return (
                          <Pressable key={ch.key} onPress={() => setSelectedNode(con ? n : ch)} style={{ paddingHorizontal: 16, paddingLeft: 44, paddingVertical: 8 }}>
                            <Text numberOfLines={1} style={{ color: con ? colors.primaryDark : colors.ink, fontSize: 12.5, fontWeight: con ? "800" : "600" }}>{translateCopy(ch.label, language)}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              );
            })}
            <Link href="/kategoriler" asChild>
              <Pressable style={{ alignItems: "center", borderTopColor: colors.line, borderTopWidth: 1, flexDirection: "row", gap: 11, paddingHorizontal: 16, paddingVertical: 11 }}>
                <MaterialCommunityIcons name="dots-grid" size={17} color={colors.primaryDark} />
                <Text style={{ color: colors.primaryDark, flex: 1, fontSize: 13, fontWeight: "800" }}>{translateCopy("Tüm Kategoriler", language)}</Text>
              </Pressable>
            </Link>
          </ScrollView>
        </View>

        {/* Filtre paneli */}
        <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 14, padding: 16 }}>
          <View style={{ alignItems: "center", flexDirection: "row", justifyContent: "space-between" }}>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 7 }}>
              <MaterialCommunityIcons name="tune-variant" size={16} color={colors.primaryDark} />
              <Text style={{ color: colors.ink, fontSize: 13.5, fontWeight: "900" }}>{translateCopy("Filtrele", language)}</Text>
              {activeFilterCount > 0 ? <View style={{ backgroundColor: colors.primary, borderRadius: 999, minWidth: 18, paddingHorizontal: 5, paddingVertical: 1 }}><Text style={{ color: "#FFFFFF", fontSize: 10.5, fontWeight: "900", textAlign: "center" }}>{activeFilterCount}</Text></View> : null}
            </View>
            <Pressable onPress={resetFilters}><Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "800" }}>{translateCopy("Temizle", language)}</Text></Pressable>
          </View>

          {/* Fiyat aralığı: min/max + hazır aralıklar */}
          <View style={{ borderTopColor: colors.line, borderTopWidth: 1, gap: 8, paddingTop: 12 }}>
            <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Fiyat Aralığı (₺)", language)}</Text>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
              <TextInput value={priceMin} onChangeText={setPriceMin} keyboardType="numeric" placeholder={translateCopy("En az", language)} placeholderTextColor={colors.subtle} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 9, borderWidth: 1, color: colors.ink, flexBasis: 0, flexGrow: 1, fontSize: 12.5, fontWeight: "700", minHeight: 40, minWidth: 0, paddingHorizontal: 8, textAlign: "center" }} />
              <Text style={{ color: colors.subtle, fontSize: 13, fontWeight: "800" }}>—</Text>
              <TextInput value={priceMax} onChangeText={setPriceMax} keyboardType="numeric" placeholder={translateCopy("En çok", language)} placeholderTextColor={colors.subtle} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 9, borderWidth: 1, color: colors.ink, flexBasis: 0, flexGrow: 1, fontSize: 12.5, fontWeight: "700", minHeight: 40, minWidth: 0, paddingHorizontal: 8, textAlign: "center" }} />
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {PRICE_PRESETS.map(([mn, mx, lbl]) => {
                const on = priceMin === mn && priceMax === mx;
                return <FilterPill key={lbl} label={lbl} on={on} onPress={() => { if (on) { setPriceMin(""); setPriceMax(""); } else { setPriceMin(mn); setPriceMax(mx); } }} />;
              })}
            </View>
          </View>

          {/* Konum: tüm 81 il + ilçe (keşfet/kategori ile aynı LocationSelector) */}
          <View style={{ borderTopColor: colors.line, borderTopWidth: 1, gap: 8, paddingTop: 12 }}>
            <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Konum (İl / İlçe)", language)}</Text>
            <LocationSelector mode="filter" showNeighborhood={false} value={loc} onChange={setLoc} />
          </View>

          {/* Ortak kazancı (min komisyon ₺) */}
          <View style={{ borderTopColor: colors.line, borderTopWidth: 1, gap: 8, paddingTop: 12 }}>
            <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "900" }}>{translateCopy("En Az Ortak Kazancı", language)}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {COMMISSION_PRESETS.map(([v, lbl]) => {
                const on = minCommission === v;
                return <FilterPill key={v} label={lbl} on={on} onPress={() => setMinCommission(on ? 0 : v)} />;
              })}
            </View>
          </View>

          {/* Komisyon ORANI (%) — ortakların en çok baktığı */}
          <View style={{ borderTopColor: colors.line, borderTopWidth: 1, gap: 8, paddingTop: 12 }}>
            <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "900" }}>{translateCopy("En Az Komisyon Oranı (%)", language)}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {[10, 15, 20, 25].map((r) => {
                const on = minRate === r;
                return <FilterPill key={r} label={`%${r}+`} on={on} onPress={() => setMinRate(on ? 0 : r)} />;
              })}
            </View>
          </View>

          {/* Komisyon tipi */}
          <View style={{ borderTopColor: colors.line, borderTopWidth: 1, gap: 8, paddingTop: 12 }}>
            <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Komisyon Tipi", language)}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {([["all", translateCopy("Tümü", language)], ["rate", translateCopy("Oran %", language)], ["fixed", translateCopy("Sabit ₺", language)]] as Array<["all" | "rate" | "fixed", string]>).map(([v, lbl]) => {
                const on = commTypeFilter === v;
                return <FilterPill key={v} label={lbl} on={on} onPress={() => setCommTypeFilter(v)} />;
              })}
            </View>
          </View>

          {/* Satıcı puanı */}
          <View style={{ borderTopColor: colors.line, borderTopWidth: 1, gap: 8, paddingTop: 12 }}>
            <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Satıcı Puanı", language)}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {[4, 4.5].map((r) => {
                const on = minRating === r;
                return <FilterPill key={r} label={`${r}+`} icon="star" on={on} onPress={() => setMinRating(on ? 0 : r)} />;
              })}
            </View>
          </View>

          {/* Hızlı anahtarlar */}
          <View style={{ borderTopColor: colors.line, borderTopWidth: 1, gap: 11, paddingTop: 12 }}>
            <SwitchRow label={translateCopy("Sadece ortak satışa açık", language)} on={onlyOpen} onPress={() => setOnlyOpen((v) => !v)} />
            <SwitchRow label={translateCopy("Öne çıkan ilanlar", language)} on={onlyFeatured} onPress={() => setOnlyFeatured((v) => !v)} />
            <SwitchRow label={translateCopy("Doğrulanmış satıcı", language)} on={onlyVerified} onPress={() => setOnlyVerified((v) => !v)} />
            <SwitchRow label={translateCopy("Stokta olanlar", language)} on={inStock} onPress={() => setInStock((v) => !v)} />
            <SwitchRow label={translateCopy("Yeni ilanlar (7 gün)", language)} on={onlyNew} onPress={() => setOnlyNew((v) => !v)} />
          </View>

          {/* Kategori-özel filtreler (Keşfet paritesi): kategori seçilince şemasından
              sayısal aralık (m²/km/yıl…) + facet (Yakıt/Isıtma/İç Özellik…) gelir. */}
          {!selectedNode ? (
            <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 7, paddingHorizontal: 11, paddingVertical: 9 }}>
              <MaterialCommunityIcons name="filter-plus-outline" size={15} color={colors.muted} />
              <Text style={{ color: colors.muted, flex: 1, fontSize: 11.5, fontWeight: "700" }}>{translateCopy("Detaylı filtreler için soldan kategori seçin", language)}</Text>
            </View>
          ) : (catNums.length > 0 || catFacets.length > 0 || catBrandField) ? (
            <View style={{ borderTopColor: colors.line, borderTopWidth: 1, gap: 12, paddingTop: 12 }}>
              <Text style={{ color: colors.ink, fontSize: 12, fontWeight: "900" }}>{translateCopy(selectedNode.label, language)} {translateCopy("özellikleri", language)}</Text>
              {catBrandField ? (
                <BrandFilter label={catBrandField.label} options={catBrandField.options ?? []} selected={attrFilters.brand ?? []} onToggle={(b) => toggleAttr("brand", b)} language={language} />
              ) : null}
              {catNums.map((nf) => (
                <View key={nf.key} style={{ gap: 5 }}>
                  <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "800" }}>{translateCopy(nf.label, language)}{nf.suffix ? ` (${nf.suffix})` : ""}</Text>
                  <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
                    <TextInput value={numRange[nf.key]?.min ?? ""} onChangeText={(v) => setNum(nf.key, "min", v)} keyboardType="numeric" placeholder={translateCopy("En az", language)} placeholderTextColor={colors.subtle} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 9, borderWidth: 1, color: colors.ink, flexBasis: 0, flexGrow: 1, fontSize: 12.5, minHeight: 38, minWidth: 0, paddingHorizontal: 8, textAlign: "center" }} />
                    <Text style={{ color: colors.subtle }}>—</Text>
                    <TextInput value={numRange[nf.key]?.max ?? ""} onChangeText={(v) => setNum(nf.key, "max", v)} keyboardType="numeric" placeholder={translateCopy("En çok", language)} placeholderTextColor={colors.subtle} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 9, borderWidth: 1, color: colors.ink, flexBasis: 0, flexGrow: 1, fontSize: 12.5, minHeight: 38, minWidth: 0, paddingHorizontal: 8, textAlign: "center" }} />
                  </View>
                </View>
              ))}
              {catFacets.map((f) => {
                const opts = f.options ?? [];
                const selected = attrFilters[f.key] ?? [];
                // Çok seçenekli facet (İç Özellikler, Muhit, renk…) → aranabilir kutu; azsa çip.
                if (opts.length > 12) {
                  return <BrandFilter key={f.key} label={f.label} options={opts} selected={selected} onToggle={(v) => toggleAttr(f.key, v)} language={language} />;
                }
                return (
                  <View key={f.key} style={{ gap: 5 }}>
                    <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "800" }}>{translateCopy(f.label, language)}{selected.length ? ` · ${selected.length}` : ""}</Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
                      {opts.map((opt) => {
                        const on = selected.includes(opt);
                        return (
                          <Pressable key={opt} onPress={() => toggleAttr(f.key, opt)} style={{ backgroundColor: on ? colors.primarySoft : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 4 }}>
                            <Text style={{ color: on ? colors.primaryDark : colors.ink, fontSize: 11, fontWeight: "800" }}>{translateCopy(opt, language)}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 10, paddingVertical: 11 }}>
            <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "900" }}>{countLabel} {translateCopy("sonuç bulundu", language)}</Text>
          </View>
        </View>
      </View>

      {/* SAĞ: ana içerik */}
      <View ref={rightColRef} style={{ flex: 1, gap: 18, minWidth: 0, scrollMarginTop: 90 } as never}>
        {!browsing ? (<>
        {/* Hero + istatistikler */}
        <View style={{ alignItems: "stretch", flexDirection: "row", gap: 16 }}>
          <LinearGradient colors={heroGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 18, flex: 1, flexDirection: "row", minWidth: 0, overflow: "hidden", paddingHorizontal: 22, paddingVertical: 18 }}>
            <View style={{ flex: 1.5, gap: 11, justifyContent: "center", minWidth: 0 }}>
              <Text accessibilityRole="header" {...({ role: "heading", "aria-level": 1 } as Record<string, unknown>)} style={{ color: "#FFFFFF", fontSize: 21, fontWeight: "900", lineHeight: 26 }}>
                {translateCopy("Ortak satış pazaryeri — ", language)}<Text style={{ color: colors.gold }}>{translateCopy("iki taraf da kazanır", language)}</Text>
              </Text>
              {/* İKİ AYRI KULLANICI YOLU (satıcı / ortak) — mesaj netliği */}
              {/* STATİK style: `<Link asChild>` fonksiyon-style'ı web'de düşürür → beyaz kart
                  kaybolur, koyu metin turkuaz üzerine biner (kontrast çöker). Statik obje korunur. */}
              <Link href="/create" asChild>
                <Pressable style={{ backgroundColor: "#FFFFFF", borderRadius: 12, gap: 3, paddingHorizontal: 14, paddingVertical: 11 }}>
                  <View style={{ alignItems: "center", flexDirection: "row", gap: 7 }}>
                    <MaterialCommunityIcons name="store-plus-outline" size={16} color={colors.primaryDark} />
                    <Text style={{ color: colors.primaryDark, flex: 1, fontSize: 13.5, fontWeight: "900" }}>{translateCopy("Satıcıyım · Ürünümü Ortak Satışa Aç", language)}</Text>
                    <MaterialCommunityIcons name="arrow-right" size={16} color={colors.primaryDark} />
                  </View>
                  <Text style={{ color: colors.ink, fontSize: 11.5, fontWeight: "700", lineHeight: 15 }}>{translateCopy("Ürününü ortaklarla daha geniş kitleye ulaştır; yalnızca sonuç aldığında belirlediğin komisyonu öde.", language)}</Text>
                </Pressable>
              </Link>
              <Link href="/partner" asChild>
                <Pressable style={{ backgroundColor: "rgba(255,255,255,0.16)", borderColor: "rgba(255,255,255,0.55)", borderRadius: 12, borderWidth: 1, gap: 3, paddingHorizontal: 14, paddingVertical: 11 }}>
                  <View style={{ alignItems: "center", flexDirection: "row", gap: 7 }}>
                    <MaterialCommunityIcons name="handshake-outline" size={16} color="#FFFFFF" />
                    <Text style={{ color: "#FFFFFF", flex: 1, fontSize: 13.5, fontWeight: "900" }}>{translateCopy("Ortağım · Kazanç Fırsatlarını İncele", language)}</Text>
                    <MaterialCommunityIcons name="arrow-right" size={16} color="#FFFFFF" />
                  </View>
                  <Text style={{ color: "#FFFFFF", fontSize: 11.5, fontWeight: "600", lineHeight: 15 }}>{translateCopy("Ürünleri paylaş; doğrulanan satış veya taleplerden komisyon kazan. Sermaye ve stok gerekmez.", language)}</Text>
                </Pressable>
              </Link>
            </View>
            {/* OrtakSat maskotu (başparmak yukarı) — açık daire arkalıkta, tam gövde önde. */}
            <View style={{ alignItems: "center", alignSelf: "center", flex: 0.9, justifyContent: "center", minHeight: 210, minWidth: 0, position: "relative", width: "100%" }}>
              <Mascot name="success" size={148} priority panel panelColor={colors.background} />
            </View>
          </LinearGradient>

        </View>

        {/* Ortak-satış: nasıl kazanılır + en çok kazandıran fırsatlar */}
        {topEarn.length > 0 ? (
          <View style={{ backgroundColor: colors.primaryDark, borderRadius: 16, gap: 12, padding: 16 }}>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
              <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
                <Text style={{ color: "#FFFFFF", fontSize: 16, fontWeight: "900" }}>{translateCopy("En Çok Kazandıran Fırsatlar", language)}</Text>
                <Text numberOfLines={1} style={{ color: "rgba(255,255,255,0.8)", fontSize: 11.5, fontWeight: "600" }}>{translateCopy("Ortak ol, sat, komisyonu kazan — komisyonu satıcı öder.", language)}</Text>
              </View>
              <Link href="/partner" asChild>
                <Pressable style={{ alignItems: "center", backgroundColor: "#FFFFFF", borderRadius: 999, flexDirection: "row", gap: 5, paddingHorizontal: 14, paddingVertical: 8 }}>
                  <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "900" }}>{translateCopy("Tümü", language)}</Text>
                  <MaterialCommunityIcons name="arrow-right" size={14} color={colors.primaryDark} />
                </Pressable>
              </Link>
            </View>
            {/* En çok kazandıran fırsatlar */}
            <ScrollView style={{ flexGrow: 0 }} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 4 }}>
              {topEarn.map((l) => (
                <Pressable key={l.id} onPress={() => router.push(`/listing/${l.id}`)} style={{ backgroundColor: colors.surface, borderRadius: 14, overflow: "hidden", width: 156 }}>
                  <View style={{ height: 92, width: "100%" }}>
                    <SafeRemoteImage uri={l.image} style={{ height: 92, width: "100%" }} contentFit="cover" />
                    <View style={{ backgroundColor: colors.badgeGold, borderRadius: 999, left: 8, maxWidth: 140, paddingHorizontal: 8, paddingVertical: 3, position: "absolute", top: 8 }}>
                      <Text numberOfLines={1} style={{ color: colors.badgeInk, fontSize: 10.5, fontWeight: "800", lineHeight: 13 }}>{translateCopy("Komisyon", language)} {moneyIn(commissionAmount(l), l.currency)}</Text>
                    </View>
                  </View>
                  <View style={{ gap: 4, padding: 9 }}>
                    <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 12, fontWeight: "800" }}>{displayListingTitle(l.title)}</Text>
                    <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "700" }}>{moneyIn(l.price, l.currency)}</Text>
                    <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 8, paddingVertical: 6 }}>
                      <Text style={{ color: colors.primaryDark, fontSize: 11.5, fontWeight: "900" }}>{translateCopy("Ortak Ol", language)}</Text>
                    </View>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* ÖNE ÇIKAN ORTAKLAR — mevcut /ortaklar dizini verisi; ana sayfada ortakları çeker. */}
        {featuredPartners.length > 0 ? (
          <View style={{ gap: 10 }}>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
              <Text style={{ color: colors.ink, flex: 1, fontSize: 17, fontWeight: "900" }}>{translateCopy("Öne Çıkan Ortaklar", language)}</Text>
              <Link href={"/ortaklar" as Href} asChild>
                <Pressable style={{ alignItems: "center", flexDirection: "row", gap: 4 }}>
                  <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Tümü", language)}</Text>
                  <MaterialCommunityIcons name="arrow-right" size={14} color={colors.primaryDark} />
                </Pressable>
              </Link>
            </View>
            <ScrollView style={{ flexGrow: 0 }} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 12 }}>
              {featuredPartners.map((p) => (
                <Pressable key={p.partnerId} onPress={() => router.push(`/ortak/${p.partnerId}`)} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 6, padding: 14, width: 150 }}>
                  <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 999, height: 56, justifyContent: "center", overflow: "hidden", width: 56 }}>
                    <UserAvatar uri={p.avatarUrl} name={p.fullName} size={56} />
                  </View>
                  {/* Ad + doğrulama simgesi tek satırda (simge alt satıra düşüp kart boylarını bozuyordu). */}
                  <View style={{ alignItems: "center", flexDirection: "row", gap: 4, maxWidth: 128 }}>
                    <Text numberOfLines={1} style={{ color: colors.ink, flexShrink: 1, fontSize: 13, fontWeight: "900" }}>{p.fullName}</Text>
                    {p.verifiedIdentity || p.verifiedPhone ? <MaterialCommunityIcons name="check-decagram" size={13} color={colors.primaryDark} /> : null}
                  </View>
                  {/* Alt satır: puan varsa puan · satış; satış yoksa "Yeni ortak" ("0 satış" yok). */}
                  <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11.5, fontVariant: ["tabular-nums"], fontWeight: "700" }}>
                    {[p.rating ? `★ ${p.rating}` : "", p.confirmedSales > 0 ? `${p.confirmedSales} ${translateCopy("satış", language)}` : translateCopy("Yeni ortak", language)].filter(Boolean).join(" · ")}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* Son gezdiklerin */}
        {recentListings.length > 0 ? (
          <View style={{ gap: 10 }}>
            <Text style={{ color: colors.ink, fontSize: 17, fontWeight: "900" }}>{translateCopy("Son Gezdiklerin", language)}</Text>
            <ScrollView style={{ flexGrow: 0 }} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 12 }}>
              {recentListings.map((l) => (
                <Pressable key={l.id} onPress={() => router.push(`/listing/${l.id}`)} style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 14, borderWidth: 1, overflow: "hidden", width: 150 }}>
                  <SafeRemoteImage uri={l.image} style={{ height: 96, width: "100%" }} contentFit="cover" />
                  <View style={{ gap: 3, padding: 9 }}>
                    <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 12, fontWeight: "800" }}>{displayListingTitle(l.title)}</Text>
                    <Text style={{ color: colors.ink, fontSize: 13.5, fontWeight: "900" }}>{moneyIn(l.price, l.currency)}</Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* Popüler kategoriler */}
        <View style={{ gap: 10 }}>
          <Text style={{ color: colors.ink, fontSize: 17, fontWeight: "900" }}>{translateCopy("Popüler Kategoriler", language)}</Text>
          <ScrollView style={{ flexGrow: 0 }} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 12 }}>
            {popular.map((n) => (
              <Link key={n.key} href={{ pathname: "/kategori/[slug]", params: { slug: n.key } } as unknown as Href} asChild>
                <Pressable accessibilityRole="link" accessibilityLabel={`${translateCopy(n.label, language)} kategorisi`} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 7, paddingHorizontal: 14, paddingVertical: 9 }}>
                  <MaterialCommunityIcons name={getCategoryIcon(n.label)} size={16} color={colors.primary} />
                  <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy(n.label, language)}</Text>
                </Pressable>
              </Link>
            ))}
          </ScrollView>
        </View>
        </>) : null}

        {/* İlanlar başlığı + sıralama */}
        <View style={{ gap: 10 }}>
          <View style={{ alignItems: "flex-end", flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
              {browsing ? (
                <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 4 }}>
                  <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Ana sayfaya dön", language)} onPress={resetFilters} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, minHeight: 34, paddingHorizontal: 12 }}>
                    <MaterialCommunityIcons name="arrow-left" size={15} color={colors.primaryDark} />
                    <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Ana sayfaya dön", language)}</Text>
                  </Pressable>
                  {selectedRoot && selectedNode && selectedRoot.key !== selectedNode.key ? (
                    <Pressable accessibilityRole="button" onPress={() => setSelectedNode(selectedRoot)} style={{ minHeight: 34, justifyContent: "center", paddingHorizontal: 4 }}>
                      <Text style={{ color: colors.primary, fontSize: 12.5, fontWeight: "700" }}>{translateCopy(selectedRoot.label, language)} ›</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
              <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 20, fontWeight: "900" }}>{selectedNode ? translateCopy(selectedNode.label, language) : browsing ? translateCopy("Filtrelenen ilanlar", language) : translateCopy("Öne Çıkan İlanlar", language)}</Text>
              <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600" }}>{countLabel} {translateCopy("ilan listeleniyor", language)}</Text>
            </View>
            <Link href="/explore" asChild>
              <Pressable><Text style={{ color: colors.primaryDark, fontSize: 13.5, fontWeight: "900" }}>{translateCopy("Tümünü Gör →", language)}</Text></Pressable>
            </Link>
          </View>
          <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
            <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Sırala:", language)}</Text>
            <ScrollView style={{ flexGrow: 0 }} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingRight: 12 }}>
              {SORTS.map(([key, lbl]) => {
                const on = sortMode === key;
                return (
                  <Pressable key={key} onPress={() => setSortMode(key)} style={{ backgroundColor: on ? colors.ink : colors.surface, borderColor: on ? colors.ink : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 7 }}>
                    <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12.5, fontWeight: "800" }}>{translateCopy(lbl, language)}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
          {selectedNode?.children?.length ? (
            <ScrollView style={{ flexGrow: 0 }} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 12 }}>
              {selectedNode.children.filter((c) => c.label !== "Diğer").map((c) => (
                <Pressable key={c.key} accessibilityRole="button" onPress={() => setSelectedNode(c)} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, minHeight: 36, paddingHorizontal: 13 }}>
                  <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 12.5, fontWeight: "700" }}>{translateCopy(categoryChipLabel(c.label), language)}</Text>
                  {c.children?.length ? <MaterialCommunityIcons name="chevron-right" size={14} color={colors.subtle} /> : null}
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
          {/* Uygulanan filtreler — kaldırılabilir özet çipler (mobil ile parite) */}
          {activeFilterCount > 0 ? (
            <ScrollView style={{ flexGrow: 0 }} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: "center", gap: 8, paddingRight: 12 }}>
              {selectedNode ? <ActiveChip label={translateCopy(selectedNode.label, language)} onRemove={() => setSelectedNode(null)} /> : null}
              {pMin || pMax ? <ActiveChip label={`${pMin ? moneyIn(pMin, "TRY") : "0"}–${pMax ? moneyIn(pMax, "TRY") : "∞"}`} onRemove={() => { setPriceMin(""); setPriceMax(""); }} /> : null}
              {loc.provinceId != null ? <ActiveChip label={translateCopy("Konum", language)} onRemove={() => setLoc({})} /> : null}
              {minCommission ? <ActiveChip label={`${moneyIn(minCommission, "TRY")}+`} onRemove={() => setMinCommission(0)} /> : null}
              {minRate ? <ActiveChip label={`%${minRate}+`} onRemove={() => setMinRate(0)} /> : null}
              {commTypeFilter !== "all" ? <ActiveChip label={commTypeFilter === "rate" ? translateCopy("Oran %", language) : translateCopy("Sabit ₺", language)} onRemove={() => setCommTypeFilter("all")} /> : null}
              {minRating ? <ActiveChip label={`★ ${minRating}+`} onRemove={() => setMinRating(0)} /> : null}
              {onlyOpen ? <ActiveChip label={translateCopy("Ortaklığa açık", language)} onRemove={() => setOnlyOpen(false)} /> : null}
              {onlyFeatured ? <ActiveChip label={translateCopy("Öne çıkan", language)} onRemove={() => setOnlyFeatured(false)} /> : null}
              {onlyVerified ? <ActiveChip label={translateCopy("Doğrulanmış", language)} onRemove={() => setOnlyVerified(false)} /> : null}
              {inStock ? <ActiveChip label={translateCopy("Stokta", language)} onRemove={() => setInStock(false)} /> : null}
              {onlyNew ? <ActiveChip label={translateCopy("Yeni (7 gün)", language)} onRemove={() => setOnlyNew(false)} /> : null}
              <Pressable accessibilityRole="button" onPress={resetFilters} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1, paddingHorizontal: 6, paddingVertical: 6 })}>
                <Text style={{ color: colors.accent, fontSize: 12, fontWeight: "900" }}>{translateCopy("Tümünü temizle", language)}</Text>
              </Pressable>
            </ScrollView>
          ) : null}
        </View>

        {useSrv && srv.failed ? <RetryNotice message="Diğer ilanlar yüklenemedi. Mevcut sonuçlar korunuyor." onRetry={srv.retry} busy={srv.loadingMore} /> : null}
        {grid.length === 0 && (marketplaceInitialLoading || (criteriaActive && !srv.fallback && (srv.loading || srv.loadingMore))) ? (
          // HomeCard ile birebir aynı flex düzeni — skeleton→içerik geçişinde
          // kart genişliği/satır sayısı değişmez, "pop"/layout-shift olmaz.
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
            {Array.from({ length: 9 }).map((_, i) => (
              <View key={i} style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, flexBasis: 176, flexGrow: 1, gap: 9, maxWidth: 240, minWidth: 0, overflow: "hidden", padding: 10 }}>
                <Skeleton style={{ borderRadius: 10, height: 150, marginHorizontal: -10, marginTop: -10, width: "auto" }} />
                <Skeleton style={{ height: 12, width: "55%" }} />
                <Skeleton style={{ height: 15, width: "92%" }} />
                <Skeleton style={{ height: 15, width: "70%" }} />
                <Skeleton style={{ height: 18, width: "42%" }} />
                <Skeleton style={{ borderRadius: 999, height: 22, width: "58%" }} />
              </View>
            ))}
          </View>
        ) : grid.length === 0 && !useSrv && active.length === 0 && marketplaceLoadFailed ? (
          // Yükleme başarısız → "Henüz ilan yok" YERİNE yeniden-dene (yanıltıcı olmasın).
          <MarketplaceRetry onRetry={retryMarketplace} />
        ) : grid.length === 0 && !useSrv && active.length === 0 ? (
          // Katalogda hiç ilan yok → ilk-ilan çağrısı (mobil ile tutarlı).
          <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 10, padding: 44 }}>
            <MaterialCommunityIcons name="storefront-outline" size={34} color={colors.primary} />
            <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900" }}>{translateCopy("Henüz ilan yok", language)}</Text>
            <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600", textAlign: "center" }}>{translateCopy("İlk ilanı sen ver, ortaklarınla birlikte sat ve kazan.", language)}</Text>
            <PressLink href="/create" accessibilityRole="button" accessibilityLabel={translateCopy("İlk ilanı ver", language)} style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 11, flexDirection: "row", gap: 7, marginTop: 4, paddingHorizontal: 22, paddingVertical: 12 }}>
              <MaterialCommunityIcons name="store-plus-outline" size={17} color="#FFFFFF" />
              <Text style={{ color: "#FFFFFF", fontSize: 13.5, fontWeight: "900" }}>{translateCopy("İlk İlanı Ver", language)}</Text>
            </PressLink>
          </View>
        ) : grid.length === 0 ? (
          <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 8, padding: 40 }}>
            <MaterialCommunityIcons name="magnify-close" size={30} color={colors.primary} />
            <Text style={{ color: colors.ink, fontSize: 15, fontWeight: "900" }}>{translateCopy("Sonuç bulunamadı", language)}</Text>
            <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600" }}>{translateCopy("Filtreleri değiştirerek tekrar dene.", language)}</Text>
            {activeFilterCount > 0 ? (
              <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Filtreleri temizle", language)} onPress={resetFilters} style={({ pressed }) => ({ backgroundColor: colors.primarySoft, borderRadius: 9, marginTop: 4, opacity: pressed ? 0.85 : 1, paddingHorizontal: 16, paddingVertical: 8 })}>
                <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Filtreleri temizle", language)}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <>
            <View testID="home-listings-grid" onLayout={(event) => { const next = event.nativeEvent.layout.width;setGridWidth((previous) => Math.abs(previous - next) > 1 ? next : previous); }} style={{ flexDirection: "row", flexWrap: "wrap", gap: 14, alignItems: "flex-start" }}>
              {grid.map((l) => (
                <ListingCard key={l.id} listing={l} owner={ownerOf(l.ownerId)} width={cardGrid.cardWidth} />
              ))}
            </View>
            {canShowMore ? (
              <Pressable disabled={moreBusy} onPress={() => setVisibleCount((c) => c + 18)} style={({ pressed }) => ({ alignItems: "center", alignSelf: "center", backgroundColor: colors.surface, borderColor: colors.primary, borderRadius: 12, borderWidth: 1.5, flexDirection: "row", gap: 8, opacity: pressed || moreBusy ? 0.85 : 1, paddingHorizontal: 26, paddingVertical: 13 })}>
                <MaterialCommunityIcons name="chevron-down" size={18} color={colors.primaryDark} />
                <Text style={{ color: colors.primaryDark, fontSize: 13.5, fontWeight: "900" }}>{moreBusy ? translateCopy("Yükleniyor…", language) : `${translateCopy("Daha fazla göster", language)}${!useSrv ? ` (${filtered.length - visibleCount})` : srvExact ? ` (${groupThousands(Math.max(0, srv.total - visibleCount))})` : filtered.length > visibleCount ? ` (${filtered.length - visibleCount}${srv.hasMore ? "+" : ""})` : ""}`}</Text>
              </Pressable>
            ) : (
              <Text style={{ color: colors.subtle, fontSize: 12, fontWeight: "700", textAlign: "center" }}>{translateCopy("Tüm ilanları gördün", language)} · {countLabel} {translateCopy("ilan", language)}</Text>
            )}
            {/* AZ-İLAN (cold-start) arz CTA'sı: içerik sütunu filtre rayından kısa kalınca
                sağda büyük boş alan oluyordu. Boşluğu ANLAMLI dolduruyor + arz tarafını
                (platformun #1 ihtiyacı) büyütüyor. İlan çoğalınca kendiliğinden kaybolur. */}
            {active.length < 8 ? (
              <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 16, gap: 7, marginTop: 6, paddingHorizontal: 24, paddingVertical: 26 }}>
                <MaterialCommunityIcons name="store-plus-outline" size={28} color={colors.primaryDark} />
                <Text style={{ color: colors.ink, fontSize: 15.5, fontWeight: "900", textAlign: "center" }}>{translateCopy("Vitrini birlikte büyütelim", language)}</Text>
                <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600", lineHeight: 19, maxWidth: 440, textAlign: "center" }}>{translateCopy("Ürününü ücretsiz ekle; ortakların kitlesiyle daha fazla kişiye ulaş, satışta komisyon paylaş.", language)}</Text>
                <PressLink href="/create" accessibilityRole="button" accessibilityLabel={translateCopy("İlan Ver", language)} style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 11, flexDirection: "row", gap: 7, marginTop: 4, paddingHorizontal: 22, paddingVertical: 12 }}>
                  <MaterialCommunityIcons name="store-plus-outline" size={17} color="#FFFFFF" />
                  <Text style={{ color: "#FFFFFF", fontSize: 13.5, fontWeight: "900" }}>{translateCopy("Ücretsiz İlan Ver", language)}</Text>
                </PressLink>
              </View>
            ) : null}
          </>
        )}
      </View>
    </View>
  );
}

// Filtre pili — eskiden 5 ayrı inline Pressable (a11y'siz). Tek kaynak + accessibilityRole/
// State + hitSlop (küçük dokunma hedefi telafisi). İkon opsiyonel (satıcı puanı yıldızı).
function FilterPill({ label, on, onPress, icon }: { label: string; on: boolean; onPress: () => void; icon?: keyof typeof MaterialCommunityIcons.glyphMap }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      style={{ alignItems: "center", backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 9, borderWidth: 1, flexDirection: "row", flexGrow: 1, gap: 3, justifyContent: "center", minHeight: 32, paddingHorizontal: 10, paddingVertical: 5 }}
    >
      {icon ? <MaterialCommunityIcons name={icon} size={12} color={on ? "#FFFFFF" : colors.gold} /> : null}
      <Text numberOfLines={1} style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 11.5, fontWeight: "800" }}>{label}</Text>
    </Pressable>
  );
}

function SwitchRow({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={label} onPress={onPress} style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
      <View style={{ alignItems: on ? "flex-end" : "flex-start", backgroundColor: on ? colors.primary : colors.line, borderRadius: 999, height: 22, justifyContent: "center", paddingHorizontal: 2, width: 38 }}>
        <View style={{ backgroundColor: "#FFFFFF", borderRadius: 999, height: 18, width: 18 }} />
      </View>
      <Text style={{ color: colors.ink, flex: 1, fontSize: 12.5, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );
}

// Uygulanan filtre özeti çipi (dokununca kaldırır) — grid başlığında.
function ActiveChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onRemove} style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 999, flexDirection: "row", gap: 4, opacity: pressed ? 0.7 : 1, paddingHorizontal: 11, paddingVertical: 6 })}>
      <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "800" }}>{label}</Text>
      <MaterialCommunityIcons name="close" size={13} color={colors.primaryDark} />
    </Pressable>
  );
}

