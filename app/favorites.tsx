import { isPublicPartnershipListing } from "@/lib/listing-actions";
import { showToast } from "@/lib/toast";
import { HorizontalScroll } from "@/components/horizontal-scroll";
import { CompactFooter } from "@/components/compact-footer";
import { RetryNotice } from "@/components/retry-notice";
import { displayListingTitle } from "@/lib/listing-title";
import { isMobileApp } from "@/lib/mobile-app";
import { MobileFavorites } from "@/components/mobile/favorites";
import { useLocalSearchParams, useRouter } from "expo-router";
import { FavoritesHubTabs } from "@/components/favorites-hub-tabs";
import { CollectionManageModal, FavoriteCollectionModal } from "@/components/favorite-collection-modal";
import { COMPARE_MAX, clearCompare, toggleCompare } from "@/lib/compare";
import { Alert } from "@/lib/alert";
import { MaterialCommunityIcons } from "@/components/icons";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";

import { colors } from "@/components/colors";
import { AuthRequired } from "@/components/auth-gate";
import { ListingCard } from "@/components/listing-card";
import { EmptyState, PrimaryButton } from "@/components/ui";
import { WebFooter } from "@/components/web-landing";
import { commissionAmount } from "@/lib/format";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useNativeRefresh } from "@/lib/use-native-refresh";
import { useIsWideWeb, useMounted } from "@/lib/layout";
import { marketplaceCardGrid } from "@/lib/card-layout";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { searchKey } from "@/lib/locale";
import { matchesQuery } from "@/lib/search";
import { isSupabaseConfigured } from "@/lib/supabase";
import { fetchListingsByIds } from "@/lib/supabase-data";
import type { Listing, User } from "@/lib/types";
import { useStore } from "@/lib/use-store";

function FavoritesScreenInner() {
  const { language } = useLanguage();
  const { width } = useWindowDimensions();
  const isWideWeb = useIsWideWeb();
  const router = useRouter();
  const { currentUser, favorites, findUser, listings, refreshUserData, removeFavorites, savePreferences } = useStore();
  const { refreshing, onRefresh } = useNativeRefresh(refreshUserData);
  const [query, setQuery] = useState("");
  const [favTab, setFavTab] = useState<"all" | "open" | "highcomm" | "dropped" | "recent">("all");
  const [sortMode, setSortMode] = useState<"new" | "priceAsc" | "priceDesc" | "commission">("new");
  const [catFilter, setCatFilter] = useState<string | null>(null); // kenar çubuğundaki kategori listesinden
  // KOLEKSİYONLAR (favori-klasör): filtre + atama modalı.
  const [colFilter, setColFilter] = useState<string | null>(null);
  const [assignTargets, setAssignTargets] = useState<Listing[]>([]);
  const [manageCol, setManageCol] = useState<string | null>(null);
  // TOPLU SEÇİM (Sahibinden "seçilenleri sil" paritesi): kaldır / koleksiyona taşı / karşılaştır.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggleSelected = (id: string) => setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const exitSelecting = () => { setSelecting(false); setSelected(new Set()); };
  // Sanallaştırma penceresi: uzun favori listelerinde ilk PAGE kadar render edilir; native'de
  // tüm kartların birden basılmasını önler (web'de data-vcard zaten off-screen paint'i atlar).
  const PAGE = 24;
  const [visibleCount, setVisibleCount] = useState(PAGE);
  useEffect(() => { setVisibleCount(PAGE); }, [favTab, catFilter, colFilter, sortMode, query]);
  const horizontalPadding = 12;
  const gap = 8;
  const cardWidth = marketplaceCardGrid({ available: width - horizontalPadding * 2, gap, minCardWidth: 142, maxCardWidth: 210, minColumns: 2, maxColumns: 4 }).cardWidth;
  const tokens = searchKey(query).split(" ").filter(Boolean);
  const myFavs = favorites.filter((favorite) => favorite.userId === currentUser.id);
  // listingId → koleksiyon eşlemesi + kullanıcının koleksiyon adları (distinct, boş hariç).
  const favColMap = new Map(myFavs.map((f) => [f.listingId, f.collection]));
  // İlan başına fiyat alarmı: varsayılan AÇIK; kapatılınca sunucu bu ilanın fiyat-düştü bildirimini yazmaz.
  const prefs = (currentUser.preferences ?? {}) as Record<string, unknown>;
  const priceAlertsGloballyOff = prefs.notify_all_off === true || prefs.notify_listings === false || prefs.notify_type_price_drop === false;
  const priceAlertOn = (id: string) => !priceAlertsGloballyOff && prefs[`notify_price_drop_skip:${id}`] !== true;
  const togglePriceAlert = (id: string) => {
    if (priceAlertsGloballyOff) { showToast(translateCopy("Fiyat bildirimleri ayarlardan kapalı", language)); return; }
    const turnOn = !priceAlertOn(id);
    void savePreferences({ [`notify_price_drop_skip:${id}`]: !turnOn }).then((ok) => showToast(ok ? translateCopy(turnOn ? "Fiyat düşünce haber vereceğiz" : "Bu ilan için fiyat alarmı kapatıldı", language) : translateCopy("Tercih kaydedilemedi", language)));
  };
  const collections = Array.from(new Set(myFavs.map((f) => f.collection).filter((c): c is string => Boolean(c))));

  // Bellek penceresi (MP_MAX=600) dışında kalan favori ilanları sunucudan getir → favori
  // sessizce kaybolmaz. Yüklü listelerde bulunanlar için sunucuya gidilmez.
  const [extraListings, setExtraListings] = useState<Map<string, Listing>>(new Map());
  const [extraUsers, setExtraUsers] = useState<Map<string, User>>(new Map());
  const fetchedRef = useRef<Set<string>>(new Set());
  const [favoriteFetchLoading, setFavoriteFetchLoading] = useState(false);
  const [favoriteFetchFailed, setFavoriteFetchFailed] = useState(false);
  const [favoriteRetry, setFavoriteRetry] = useState(0);

  const favIdsKey = myFavs.map((f) => f.listingId).sort().join(",");
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const inMemory = new Set(listings.map(l => l.id));
    const missing = myFavs.map(f => f.listingId).filter(id => !inMemory.has(id) && !fetchedRef.current.has(id));
    let alive = true;
    setFavoriteFetchFailed(false);
    setFavoriteFetchLoading(missing.length > 0);
    if (!missing.length) return;
    void (async () => {
      try {
        // Fetch every batch; the service caps each request at 300 IDs.
        for (let offset = 0; offset < missing.length; offset += 300) {
          const batch = missing.slice(offset, offset + 300);
          const res = await fetchListingsByIds(batch);
          if (!alive) return;
          if (!res) throw new Error("Favorites unavailable");
          batch.forEach(id => fetchedRef.current.add(id));
          if (res.listings.length) setExtraListings(m => { const n = new Map(m); res.listings.forEach(l => n.set(l.id, l)); return n; });
          if (res.users.length) setExtraUsers(m => { const n = new Map(m); res.users.forEach(u => n.set(u.id, u)); return n; });
        }
      } catch {
        if (alive) setFavoriteFetchFailed(true);
      } finally {
        if (alive) setFavoriteFetchLoading(false);
      }
    })();
    return () => { alive = false; };
    // Only IDs matter; query/sort changes must not refetch the saved listings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [favIdsKey, listings.length, favoriteRetry]);

  const resolveListing = (id: string): Listing | undefined => listings.find((l) => l.id === id) ?? extraListings.get(id);
  const resolveOwner = (ownerId: string): User | undefined => findUser(ownerId) ?? extraUsers.get(ownerId);
  const favoriteListings = myFavs
    .map((favorite) => resolveListing(favorite.listingId))
    .filter(Boolean);
  const unavailableIds = myFavs.filter(f => fetchedRef.current.has(f.listingId) && !resolveListing(f.listingId)).map(f => f.listingId);
  const unavailableFavorites = unavailableIds.length;
  const favoriteResolving = favoriteFetchLoading || !favoriteFetchFailed && myFavs.some(f => !fetchedRef.current.has(f.listingId) && !resolveListing(f.listingId));
  const favoriteNotice = favoriteFetchFailed ? <RetryNotice message="Bazı favori ilanların yüklenemedi. Kayıtların korunuyor; tekrar deneyebilirsin." onRetry={() => setFavoriteRetry(v => v + 1)} busy={favoriteFetchLoading}/> : favoriteResolving ? <Text accessibilityRole="progressbar" style={{ color: colors.muted, padding: 12 }}>{translateCopy("Favori ilanların yükleniyor…", language)}</Text> : unavailableFavorites > 0 ? (
    // Yayından kalkan ilanın kartı çizilmediği için tek tek kaldırılamıyordu (ölü uç) → toplu temizle.
    <View testID="fav-unavailable" style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 12, borderWidth: 1, flexDirection: "row", flexWrap: "wrap", gap: 10, paddingHorizontal: 12, paddingVertical: 10 }}>
      <MaterialCommunityIcons name="heart-broken-outline" size={18} color={colors.muted} />
      <Text style={{ color: colors.muted, flex: 1, fontSize: 13, lineHeight: 19, minWidth: 180 }}>{unavailableFavorites} {translateCopy("favori ilanı şu anda yayında değil veya erişime kapalı.", language)}</Text>
      <Pressable testID="fav-clear-unavailable" accessibilityRole="button" accessibilityLabel={translateCopy("Yayında olmayanları favorilerden kaldır", language)} onPress={() => { void removeFavorites(unavailableIds).then((ok) => { if (ok) showToast(translateCopy("Yayında olmayan ilanlar favorilerden kaldırıldı", language)); }); }} style={({ pressed }) => ({ backgroundColor: colors.surface, borderColor: colors.primary, borderRadius: 999, borderWidth: 1, opacity: pressed ? 0.75 : 1, paddingHorizontal: 12, paddingVertical: 7 })}>
        <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Favorilerden kaldır", language)}</Text>
      </Pressable>
    </View>
  ) : null;
  // Fiyat düşüşü/artışı göstergesi (spec 75): favoriye eklenen fiyat ile şu anki fiyat.
  const savedAtById = new Map(myFavs.map(f => [f.listingId, f.createdAt || ""]));
  const newestSaved = (a: Listing, b: Listing) => (savedAtById.get(b.id) || "").localeCompare(savedAtById.get(a.id) || "");
  const recentFavorite = (l: Listing) => { const age = Date.now() - new Date(savedAtById.get(l.id) || "").getTime(); return age >= 0 && age < 7 * 86400000; };
  const savedPriceById = new Map(myFavs.map((f) => [f.listingId, f.savedPrice]));
  const priceNoteFor = (listingId: string, currentPrice: number) => {
    const saved = savedPriceById.get(listingId);
    if (saved == null || saved <= 0 || saved === currentPrice) return undefined;
    const pct = Math.round((Math.abs(currentPrice - saved) / saved) * 100);
    if (pct < 1) return undefined;
    return { text: `%${pct}`, down: currentPrice < saved };
  };
  const priceDropped = (l: Listing) => (savedPriceById.get(l.id) ?? 0) > l.price;
  const droppedCount = favoriteListings.filter((l) => l && priceDropped(l)).length;
  // Mobil liste: arama + sekme (favTab) + kategori + sıralama uygulanır (masaüstü
  // paritesi — önceden mobilde yalnız arama vardı).
  const visibleListings = (() => {
    let base = favoriteListings.filter((l): l is Listing => Boolean(l));
    if (tokens.length) base = base.filter((l) => matchesQuery(l, undefined, tokens));
    if (favTab === "open") base = base.filter(isPublicPartnershipListing);
    else if (favTab === "dropped") base = base.filter(priceDropped);
    else if (favTab === "recent") base = base.filter(recentFavorite);
    else if (favTab === "highcomm") base = base.filter((l) => l.commissionType === "rate" && l.commissionValue >= 15);
    if (catFilter) base = base.filter((l) => l.category === catFilter);
    if (colFilter) base = base.filter((l) => favColMap.get(l.id) === colFilter);
    return base.slice().sort((a, b) =>
      sortMode === "priceAsc" ? a.price - b.price
        : sortMode === "priceDesc" ? b.price - a.price
          : sortMode === "commission" ? commissionAmount(b) - commissionAmount(a)
            : newestSaved(a, b)
    );
  })();

  // KOLEKSİYON pencereleri (iki düzende de aynı) — kart 📁 düğmesi veya toplu seçimden açılır.
  const collectionModal = (
    <>
      <FavoriteCollectionModal targets={assignTargets} onClose={() => { setAssignTargets([]); if (selecting) exitSelecting(); }} />
      <CollectionManageModal name={manageCol} listingIds={manageCol ? myFavs.filter((f) => f.collection === manageCol).map((f) => f.listingId) : []} onClose={() => setManageCol(null)} onRenamed={(next) => setColFilter(next)} />
    </>
  );

  // Toplu işlem çubuğu: görünür listeye göre "tümünü seç".
  const selectionBar = (visible: Listing[]) => {
    if (!selecting) return null;
    const picked = visible.filter((l) => selected.has(l.id));
    const allOn = visible.length > 0 && picked.length === visible.length;
    const removeSelected = () => {
      if (!picked.length) return;
      Alert.alert(translateCopy("Favorilerden kaldır", language), `${picked.length} ${translateCopy("ilan favorilerinden kaldırılsın mı?", language)}`, [
        { text: translateCopy("Vazgeç", language), style: "cancel" },
        { text: translateCopy("Kaldır", language), style: "destructive", onPress: () => { void removeFavorites(picked.map((l) => l.id)).then((ok) => { if (ok) { showToast(`${picked.length} ${translateCopy("ilan favorilerden kaldırıldı", language)}`); exitSelecting(); } }); } }
      ]);
    };
    const compareSelected = () => {
      if (picked.length < 2) { showToast(translateCopy("Karşılaştırmak için en az 2 ilan seç", language), "info"); return; }
      clearCompare();
      picked.slice(0, COMPARE_MAX).forEach((l) => toggleCompare(l.id));
      if (picked.length > COMPARE_MAX) showToast(`${translateCopy("En fazla", language)} ${COMPARE_MAX} ${translateCopy("ilan karşılaştırılabilir; ilk", language)} ${COMPARE_MAX} ${translateCopy("ilan eklendi", language)}`, "info");
      exitSelecting();
      if (Platform.OS !== "web") router.push("/mobile-tools?mode=compare" as never);
      else showToast(translateCopy("Karşılaştırma hazır — alttaki çubuktan aç", language));
    };
    const btn = (icon: keyof typeof MaterialCommunityIcons.glyphMap, label: string, onPress: () => void, opts: { disabled?: boolean; danger?: boolean; testID?: string } = {}) => (
      <Pressable key={label} testID={opts.testID} accessibilityRole="button" accessibilityLabel={translateCopy(label, language)} accessibilityState={{ disabled: !!opts.disabled }} disabled={opts.disabled} onPress={onPress} style={({ pressed }) => ({ alignItems: "center", backgroundColor: opts.danger ? colors.accentSoft : colors.surface, borderColor: opts.danger ? colors.accent : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, opacity: opts.disabled ? 0.45 : pressed ? 0.75 : 1, paddingHorizontal: 11, paddingVertical: 7 })}>
        <MaterialCommunityIcons name={icon} size={15} color={opts.danger ? colors.accent : colors.primaryDark} />
        <Text style={{ color: opts.danger ? colors.accent : colors.ink, fontSize: 12.5, fontWeight: "800" }}>{translateCopy(label, language)}</Text>
      </Pressable>
    );
    return (
      <View testID="fav-selection-bar" style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderColor: colors.primary, borderRadius: 12, borderWidth: 1, flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 12, paddingVertical: 10 }}>
        <Text style={{ color: colors.primaryDark, flexGrow: 1, fontSize: 13.5, fontWeight: "900" }}>{picked.length} {translateCopy("ilan seçildi", language)}</Text>
        {btn(allOn ? "checkbox-blank-outline" : "checkbox-multiple-marked-outline", allOn ? "Seçimi temizle" : "Tümünü seç", () => setSelected(allOn ? new Set() : new Set(visible.map((l) => l.id))), { testID: "fav-select-all" })}
        {btn("folder-move-outline", "Koleksiyona taşı", () => setAssignTargets(picked), { disabled: !picked.length })}
        {btn("compare", "Karşılaştır", compareSelected, { disabled: picked.length < 2 })}
        {btn("heart-off-outline", "Kaldır", removeSelected, { disabled: !picked.length, danger: true, testID: "fav-remove-selected" })}
        {btn("close", "Vazgeç", exitSelecting)}
      </View>
    );
  };
  // Seçim kipinde kartın üstüne dokunma katmanı + onay kutusu (kart bağlantısı açılmaz).
  const selectable = (listing: Listing, node: ReactNode) => {
    if (!selecting) return node;
    const on = selected.has(listing.id);
    return (
      <View key={listing.id} style={{ position: "relative" }}>
        {node}
        <Pressable testID="fav-select-card" accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={displayListingTitle(listing.title)} onPress={() => toggleSelected(listing.id)} style={{ backgroundColor: on ? "rgba(6,69,201,0.10)" : "rgba(255,255,255,0.01)", borderColor: on ? colors.primary : colors.line, borderRadius: 12, borderWidth: on ? 2 : 1, bottom: 0, left: 0, position: "absolute", right: 0, top: 0 }}>
          <View style={{ alignItems: "center", backgroundColor: on ? colors.primary : "#FFFFFF", borderColor: on ? colors.primary : colors.subtle, borderRadius: 8, borderWidth: 2, height: 26, justifyContent: "center", left: 8, position: "absolute", top: 8, width: 26 }}>
            {on ? <MaterialCommunityIcons name="check" size={17} color="#FFFFFF" /> : null}
          </View>
        </Pressable>
      </View>
    );
  };
  const selectToggle = myFavs.length > 0 ? (
    <Pressable testID="fav-select-toggle" accessibilityRole="button" accessibilityState={{ selected: selecting }} accessibilityLabel={translateCopy(selecting ? "Seçimi bitir" : "Seç ve düzenle", language)} onPress={() => (selecting ? exitSelecting() : setSelecting(true))} style={({ pressed }) => ({ alignItems: "center", backgroundColor: selecting ? colors.primary : colors.surface, borderColor: selecting ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, opacity: pressed ? 0.75 : 1, paddingHorizontal: 12, paddingVertical: 7 })}>
      <MaterialCommunityIcons name={selecting ? "check" : "checkbox-multiple-marked-outline"} size={14} color={selecting ? "#FFFFFF" : colors.muted} />
      <Text style={{ color: selecting ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>{translateCopy(selecting ? "Bitti" : "Seç", language)}</Text>
    </Pressable>
  ) : null;
  // Seçili koleksiyonu düzenle (yeniden adlandır / sil) düğmesi.
  const editCollectionChip = colFilter ? (
    <Pressable testID="fav-collection-edit" accessibilityRole="button" accessibilityLabel={translateCopy("Koleksiyonu düzenle", language)} onPress={() => setManageCol(colFilter)} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 11, paddingVertical: 7 }}>
      <MaterialCommunityIcons name="pencil-outline" size={13} color={colors.primaryDark} />
      <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "800" }}>{translateCopy("Düzenle", language)}</Text>
    </Pressable>
  ) : null;

  if (isWideWeb) {
    const base = favoriteListings.filter(Boolean) as Listing[];
    const savedCount = myFavs.length;
    const highComm = base.filter((l) => l.commissionType === "rate" && l.commissionValue >= 15);
    const openCount = base.filter(isPublicPartnershipListing).length;
    const recent = base.filter(recentFavorite).sort(newestSaved);
    const dropped = base.filter(priceDropped);
    let filtered = favTab === "open" ? base.filter(isPublicPartnershipListing)
      : favTab === "highcomm" ? highComm
      : favTab === "dropped" ? dropped
      : favTab === "recent" ? recent
      : base;
    if (tokens.length) filtered = filtered.filter(l => matchesQuery(l, undefined, tokens));
    if (catFilter) filtered = filtered.filter((l) => l.category === catFilter);
    if (colFilter) filtered = filtered.filter((l) => favColMap.get(l.id) === colFilter);
    // Sıralama (çalışır — eskiden statik etiketti).
    filtered = filtered.slice().sort((a, b) =>
      sortMode === "priceAsc" ? a.price - b.price
      : sortMode === "priceDesc" ? b.price - a.price
      : sortMode === "commission" ? commissionAmount(b) - commissionAmount(a)
      : newestSaved(a, b));
    const SORT_LABELS: Record<typeof sortMode, string> = { new: "En yeni", priceAsc: "Fiyat: artan", priceDesc: "Fiyat: azalan", commission: "En yüksek komisyon" };
    const SORT_ORDER: Array<typeof sortMode> = ["new", "priceAsc", "priceDesc", "commission"];
    const sidebarWidth = 300;
    const cardWidth = marketplaceCardGrid({ available: Math.min(width, 1480) - 40 - sidebarWidth - 24, gap: 16, minCardWidth: 170, maxCardWidth: 210, minColumns: 3, maxColumns: 6 }).cardWidth;
    const tabs: Array<{ key: typeof favTab; label: string; count: number }> = [
      { key: "all", label: translateCopy("Tümü", language), count: savedCount },
      { key: "open", label: translateCopy("Ortak satışa açık", language), count: openCount },
      { key: "highcomm", label: translateCopy("Yüksek komisyon (%15+)", language), count: highComm.length },
      { key: "dropped", label: translateCopy("Fiyatı düşenler", language), count: dropped.length },
      { key: "recent", label: translateCopy("Son eklenenler", language), count: recent.length }
    ];
    // Favori kategorilerinden türetilen dinamik listeler (uydurma sayı yok).
    const catCounts = new Map<string, number>();
    base.forEach((l) => catCounts.set(l.category, (catCounts.get(l.category) ?? 0) + 1));
    const topCats = Array.from(catCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4);
    // Tıklanır listeler: filtreyi/sekmeyi değiştirir (eskiden ölü dekorasyondu).
    const lists: Array<{ icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; count: number; active: boolean; onPress: () => void }> = [
      { icon: "check-circle", label: translateCopy("Tüm Favoriler", language), count: savedCount, active: favTab === "all" && !catFilter, onPress: () => { setFavTab("all"); setCatFilter(null); } },
      { icon: "percent", label: translateCopy("Yüksek Komisyon Fırsatları", language), count: highComm.length, active: favTab === "highcomm" && !catFilter, onPress: () => { setFavTab("highcomm"); setCatFilter(null); } },
      { icon: "tag-arrow-down-outline", label: translateCopy("Fiyatı Düşenler", language), count: dropped.length, active: favTab === "dropped" && !catFilter, onPress: () => { setFavTab("dropped"); setCatFilter(null); } },
      ...topCats.map(([cat, n]) => ({ icon: "tag-outline" as const, label: cat, count: n, active: catFilter === cat, onPress: () => { setCatFilter(catFilter === cat ? null : cat); setFavTab("all"); } }))
    ];

    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" showsVerticalScrollIndicator={false} contentContainerStyle={{ backgroundColor: colors.background, flexGrow: 1, paddingBottom: 0 }} style={{ backgroundColor: colors.background }}>
        <View style={{ alignSelf: "center", gap: 16, maxWidth: 1280, paddingHorizontal: 20, paddingTop: 16, width: "100%" }}>
        <View style={{ gap: 4 }}>
          <Text style={{ color: colors.ink, fontSize: 26, fontWeight: "900" }}>{translateCopy("Favorilerim", language)}</Text>
          <Text style={{ color: colors.muted, fontSize: 14, fontWeight: "600" }}>{translateCopy("Beğendiğin ürünleri burada bulabilir, fırsatları kaçırmadan kazanmaya başlayabilirsin.", language)}</Text>
        </View>
        <View style={{ maxWidth: 620 }}><FavoritesHubTabs active="listings" /></View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
          <FavStat icon="heart" tint={colors.accentSoft} color={colors.accent} value={`${savedCount}`} title={translateCopy("Kaydedilen ilan", language)} sub={translateCopy("Toplam favori", language)} />
          <FavStat icon="percent" tint={colors.primarySoft} color={colors.primaryDark} value={`${highComm.length}`} title={translateCopy("Yüksek komisyon fırsatı", language)} sub={translateCopy("%15 ve üzeri komisyon", language)} />
          <FavStat icon="handshake-outline" tint={colors.goldSoft} color={colors.gold} value={`${openCount}`} title={translateCopy("Ortaklığa açık", language)} sub={translateCopy("Hemen ortak olabileceğin ilan", language)} />
        </View>

        <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: 10, flexDirection: "row", gap: 10, paddingHorizontal: 12 }}>
          <MaterialCommunityIcons name="magnify" size={21} color={colors.muted} />
          <TextInput accessibilityLabel={translateCopy("Favorilerde ara", language)} placeholder={translateCopy("Favorilerinde ürün, şehir veya kategori ara", language)} value={query} onChangeText={setQuery} maxLength={120} returnKeyType="search" style={{ color: colors.ink, flex: 1, minWidth: 0, minHeight: 46, fontSize: 14 }} />
          {!!query && <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Aramayı temizle", language)} onPress={() => setQuery("")} hitSlop={8}><MaterialCommunityIcons name="close-circle" size={20} color={colors.muted} /></Pressable>}
        </View>

        <View style={{ alignItems: "flex-start", flexDirection: "row", gap: 20 }}>
          <View style={{ flex: 1, gap: 14, minWidth: 0 }}>
            <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {tabs.map((t) => {
                const on = favTab === t.key;
                return (
                  <Pressable key={t.key} accessibilityRole="button" accessibilityState={{ selected: on }} aria-pressed={on} onPress={() => setFavTab(t.key)} style={{ alignItems: "center", backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 13, paddingVertical: 8 }}>
                    <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12.5, fontWeight: "800" }}>{t.label}</Text>
                    <Text style={{ color: on ? "rgba(255,255,255,0.85)" : colors.muted, fontSize: 11, fontWeight: "800" }}>({t.count})</Text>
                  </Pressable>
                );
              })}
              <View style={{ flex: 1 }} />
              {selectToggle}
              <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Sıralamayı değiştir", language)} onPress={() => setSortMode(SORT_ORDER[(SORT_ORDER.indexOf(sortMode) + 1) % SORT_ORDER.length])} style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, opacity: pressed ? 0.7 : 1, paddingHorizontal: 12, paddingVertical: 7 })}>
                <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>{translateCopy("Sıralama", language)}: <Text style={{ color: colors.ink, fontWeight: "900" }}>{translateCopy(SORT_LABELS[sortMode], language)}</Text></Text>
                <MaterialCommunityIcons name="swap-vertical" size={14} color={colors.muted} />
              </Pressable>
            </View>

            {collections.length > 0 ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
                <Pressable onPress={() => setColFilter(null)} style={{ alignItems: "center", backgroundColor: !colFilter ? colors.primary : colors.surface, borderColor: !colFilter ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <MaterialCommunityIcons name="folder-multiple-outline" size={13} color={!colFilter ? "#FFFFFF" : colors.muted} />
                  <Text style={{ color: !colFilter ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>{translateCopy("Tüm koleksiyonlar", language)}</Text>
                </Pressable>
                {collections.map((c) => {
                  const on = colFilter === c;
                  return <Pressable key={c} onPress={() => setColFilter(on ? null : c)} style={{ backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}><Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>{c} ({myFavs.filter((f) => f.collection === c).length})</Text></Pressable>;
                })}
                {editCollectionChip}
              </View>
            ) : null}

            {selectionBar(filtered.slice(0, visibleCount))}
            {favoriteNotice}
            {filtered.length === 0 && (favoriteResolving || favoriteFetchFailed) ? null : filtered.length === 0 ? (
              <EmptyState title={translateCopy(myFavs.length ? "Bu görünümde favori ilan yok" : "Favori yok", language)} body={translateCopy(myFavs.length ? "Arama ve filtrelerini değiştirebilirsin. Yayından kaldırılan ilanlar listelenmez; favori kaydın korunur." : "Ürün detayında kalp simgesine basarak favorilerine ekleyebilirsin.", language)} action={myFavs.length && favoriteListings.length ? { label: "Filtreleri Temizle", onPress: () => { setQuery(""); setFavTab("all"); setCatFilter(null); setColFilter(null); } } : { label: "Ürünleri keşfet", href: "/explore", icon: "compass-outline" }} mascot="heart" />
            ) : (
              <>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
                  {filtered.slice(0, visibleCount).map((listing, index) => selectable(listing, <ListingCard key={listing.id} listing={listing} owner={resolveOwner(listing.ownerId)} width={cardWidth} priceNote={priceNoteFor(listing.id, listing.price)} onCollection={() => setAssignTargets([listing])} collectionOn={Boolean(favColMap.get(listing.id))} onPriceAlert={() => togglePriceAlert(listing.id)} priceAlertOn={priceAlertOn(listing.id)} eager={index < 4} />))}
                </View>
                {filtered.length > visibleCount ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Daha fazla göster", language)} onPress={() => setVisibleCount((c) => c + PAGE * 2)} style={({ pressed }) => ({ alignItems: "center", alignSelf: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, opacity: pressed ? 0.7 : 1, paddingHorizontal: 18, paddingVertical: 10 })}>
                    <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy("Daha fazla göster", language)}</Text>
                    <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>({filtered.length - visibleCount})</Text>
                  </Pressable>
                ) : null}
              </>
            )}
          </View>

          {/* Sidebar */}
          <View style={{ gap: 16, width: sidebarWidth }}>
            <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 6, padding: 16 }}>
              <View style={{ alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 4 }}>
                <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900" }}>{translateCopy("Hızlı filtreler", language)}</Text>
                {catFilter ? <Pressable onPress={() => { setCatFilter(null); setFavTab("all"); }} hitSlop={6}><Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "800" }}>{translateCopy("Temizle", language)}</Text></Pressable> : null}
              </View>
              {lists.map((l) => (
                <Pressable key={l.label} onPress={l.onPress} style={({ pressed }) => ({ alignItems: "center", backgroundColor: l.active ? colors.primarySoft : "transparent", borderRadius: 9, flexDirection: "row", gap: 10, opacity: pressed ? 0.7 : 1, paddingHorizontal: 8, paddingVertical: 8 })}>
                  <MaterialCommunityIcons name={l.icon} size={18} color={l.active ? colors.primary : colors.muted} />
                  <Text numberOfLines={1} style={{ color: l.active ? colors.primaryDark : colors.ink, flex: 1, fontSize: 13, fontWeight: l.active ? "900" : "700" }}>{l.label}</Text>
                  {l.active ? <MaterialCommunityIcons name="check-circle" size={16} color={colors.primary} /> : <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>{l.count} {translateCopy("ilan", language)}</Text>}
                </Pressable>
              ))}
            </View>
          </View>
        </View>
        </View>

        {collectionModal}
        <WebFooter />
      </ScrollView>
    );
  }

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, gap: 12, padding: 12, paddingBottom: Platform.OS === "web" ? 16 : 96 }} refreshControl={Platform.OS === "web" ? undefined : <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} />}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
        <View style={{ alignItems: "center", backgroundColor: colors.accentSoft, borderRadius: 12, height: 46, justifyContent: "center", width: 46 }}>
          <MaterialCommunityIcons name="heart" size={22} color={colors.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text selectable style={{ color: colors.ink, fontSize: 22, fontWeight: "900" }}>{translateCopy("Favoriler", language)}</Text>
          <Text selectable style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>{translateCopy("Kaydettiğin ürünleri buradan takip et.", language)}</Text>
        </View>
        {selectToggle}
      </View>
      <FavoritesHubTabs active="listings" />

      {/* Stat çipleri (mobil parite — masaüstündeki FavStat satırının kompakt karşılığı). */}
      {(() => {
        const favs = favoriteListings.filter(Boolean) as Listing[];
        const hi = favs.filter((l) => l.commissionType === "rate" && (l.commissionValue ?? 0) >= 15).length;
        const op = favs.filter(isPublicPartnershipListing).length;
        if (favs.length === 0) return null;
        return (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <FavMini icon="heart" tint={colors.accentSoft} color={colors.accent} value={`${favs.length}`} label={translateCopy("Kaydedilen", language)} />
            <FavMini icon="percent" tint={colors.primarySoft} color={colors.primaryDark} value={`${hi}`} label={translateCopy("Yüksek komisyon", language)} />
            <FavMini icon="handshake-outline" tint={colors.goldSoft} color={colors.gold} value={`${op}`} label={translateCopy("Ortak satışa açık", language)} />
          </View>
        );
      })()}

      <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 10, minHeight: 50, paddingHorizontal: 12 }}>
        <MaterialCommunityIcons name="magnify" size={21} color={colors.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={language === "en" ? "Search saved products, city, or category" : "Favorilerde ürün, şehir veya kategori ara"}
          placeholderTextColor={colors.muted}
          style={{ color: colors.ink, flex: 1, fontSize: 15, minHeight: 48, paddingVertical: 8 }}
        />
        {query ? (
          <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Aramayı temizle", language)} onPress={() => setQuery("")} hitSlop={10}>
            <MaterialCommunityIcons name="close-circle" size={19} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>

      {/* Filtre çipleri + sıralama (masaüstü paritesi) */}
      <HorizontalScroll  showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingRight: 12 }}>
        {([["all", "Tümü"], ["open", "Ortak satışa açık"], ["highcomm", "Yüksek komisyon"], ["dropped", "Fiyatı düşenler"], ["recent", "Son eklenenler"]] as const).map(([k, lbl]) => {
          const on = favTab === k && !catFilter;
          return (
            <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: on }} aria-pressed={on} onPress={() => { setFavTab(k); setCatFilter(null); }} style={{ backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}>
              <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>{translateCopy(lbl, language)}</Text>
            </Pressable>
          );
        })}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={translateCopy("Sıralamayı değiştir", language)}
          onPress={() => setSortMode((["new", "priceAsc", "priceDesc", "commission"] as const)[((["new", "priceAsc", "priceDesc", "commission"] as const).indexOf(sortMode) + 1) % 4])}
          style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 12, paddingVertical: 7 }}
        >
          <MaterialCommunityIcons name="sort" size={14} color={colors.muted} />
          <Text style={{ color: colors.ink, fontSize: 12, fontWeight: "800" }}>{translateCopy({ new: "En yeni", priceAsc: "Fiyat: artan", priceDesc: "Fiyat: azalan", commission: "En yüksek komisyon" }[sortMode], language)}</Text>
        </Pressable>
      </HorizontalScroll>

      {/* KOLEKSİYON çipleri (favori-klasörler) — kart üstündeki 📁 ile atanır. */}
      {collections.length > 0 ? (
        <HorizontalScroll  showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingRight: 12 }}>
          <Pressable onPress={() => setColFilter(null)} style={{ alignItems: "center", backgroundColor: !colFilter ? colors.primary : colors.surface, borderColor: !colFilter ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 12, paddingVertical: 7 }}>
            <MaterialCommunityIcons name="folder-multiple-outline" size={13} color={!colFilter ? "#FFFFFF" : colors.muted} />
            <Text style={{ color: !colFilter ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>{translateCopy("Tüm koleksiyonlar", language)}</Text>
          </Pressable>
          {collections.map((c) => {
            const on = colFilter === c;
            return (
              <Pressable key={c} onPress={() => setColFilter(on ? null : c)} style={{ backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}>
                <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>{c} ({myFavs.filter((f) => f.collection === c).length})</Text>
              </Pressable>
            );
          })}
          {editCollectionChip}
        </HorizontalScroll>
      ) : null}

      <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
        <Text selectable style={{ color: colors.ink, flex: 1, fontSize: 18, fontWeight: "900" }}>{translateCopy(colFilter ?? "Ürünler", language)}</Text>
        <Text selectable style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "900" }}>{visibleListings.length} {language === "en" ? "results" : "sonuç"}</Text>
      </View>

      {selectionBar(visibleListings.slice(0, visibleCount))}
      {favoriteNotice}
      {favoriteListings.length === 0 && !favoriteResolving && !favoriteFetchFailed ? <EmptyState title={translateCopy(myFavs.length ? "Bu görünümde favori ilan yok" : "Favori yok", language)} body={translateCopy(myFavs.length ? "Yayından kaldırılan ilanlar listelenmez; favori kaydın korunur." : "Ürün detayında kalp simgesine basarak ürünleri favorilerine ekleyebilirsin.", language)} action={{ label: "Ürünleri keşfet", href: "/explore", icon: "compass-outline" }} mascot="heart" /> : null}
      {favoriteListings.length > 0 && visibleListings.length === 0 ? <EmptyState title={translateCopy("Sonuç yok", language)} body={language === "en" ? "Change your search term to list your favorites again." : "Arama kelimesini değiştirerek favorilerini tekrar listeleyebilirsin."} mascot="thinking" /> : null}

      {droppedCount > 0 ? (
        <View style={{ alignItems: "center", backgroundColor: colors.successSoft, borderRadius: 12, flexDirection: "row", gap: 8, marginBottom: 4, paddingHorizontal: 14, paddingVertical: 10 }}>
          <MaterialCommunityIcons name="tag-heart" size={18} color={colors.success} />
          <Text style={{ color: colors.success, flex: 1, fontSize: 13, fontWeight: "800" }}>{translateCopy("Favorilerinden", language)} {droppedCount} {translateCopy("ilanın fiyatı düştü — kaçırma!", language)}</Text>
        </View>
      ) : null}

      <View style={{ alignItems: "flex-start", flexDirection: "row", flexWrap: "wrap", gap }}>
        {visibleListings.slice(0, visibleCount).map((listing) =>
          listing ? selectable(listing, <ListingCard key={listing.id} listing={listing} owner={resolveOwner(listing.ownerId)} width={cardWidth} priceNote={priceNoteFor(listing.id, listing.price)} onCollection={() => setAssignTargets([listing])} collectionOn={Boolean(favColMap.get(listing.id))} onPriceAlert={() => togglePriceAlert(listing.id)} priceAlertOn={priceAlertOn(listing.id)} />) : null
        )}
      </View>
      {visibleListings.length > visibleCount ? (
        <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Daha fazla göster", language)} onPress={() => setVisibleCount((c) => c + PAGE * 2)} style={({ pressed }) => ({ alignItems: "center", alignSelf: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, opacity: pressed ? 0.7 : 1, paddingHorizontal: 18, paddingVertical: 11 })}>
          <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy("Daha fazla göster", language)}</Text>
          <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>({visibleListings.length - visibleCount})</Text>
        </Pressable>
      ) : null}
      {/* Boşken üstteki EmptyState CTA'sı zaten var; çift buton olmasın. */}
      {favoriteListings.length > 0 ? <PrimaryButton href="/(tabs)/explore" tone="secondary">{translateCopy("Keşfete dön", language)}</PrimaryButton> : null}

      {collectionModal}
      <CompactFooter />
    </ScrollView>
  );
}

// Kompakt stat çipi (mobil) — masaüstü FavStat'ın 3'lü satıra sığan hâli.
function FavMini({ icon, tint, color, value, label }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; tint: string; color: string; value: string; label: string }) {
  return (
    <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 12, borderWidth: 1, flex: 1, gap: 5, minWidth: 0, padding: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
        <View style={{ backgroundColor: tint, width: 24, height: 24, borderRadius: 7, alignItems: "center", justifyContent: "center" }}><MaterialCommunityIcons name={icon} size={14} color={color} /></View>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: colors.ink, fontSize: 17, fontWeight: "800" }}>{value}</Text>
      </View>
      <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 10.5, fontWeight: "600" }}>{label}</Text>
    </View>
  );
}

function FavStat({ icon, tint, color, value, title, sub }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; tint: string; color: string; value: string; title: string; sub: string }) {
  return (
    <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, flexBasis: 280, flexDirection: "row", flexGrow: 1, gap: 14, maxWidth: 460, paddingHorizontal: 18, paddingVertical: 16 }}>
      <View style={{ alignItems: "center", backgroundColor: tint, borderRadius: 12, height: 48, justifyContent: "center", width: 48 }}>
        <MaterialCommunityIcons name={icon} size={24} color={color} />
      </View>
      <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
        <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "900" }}>{value}</Text>
        <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{title}</Text>
        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, fontWeight: "600" }}>{sub}</Text>
      </View>
    </View>
  );
}


export default function FavoritesScreen() {
  const params = useLocalSearchParams<{ view?: string }>();
  const { language } = useLanguage();
  const auth = useStore();
  const mounted = useMounted();
  if (!mounted) return <ScreenSkeleton />; // hidrasyon-gate: SSG↔istemci-ilk render eşitlenir (#418)
  // Oturum GERİ-YÜKLENENE kadar bekle: aksi halde girişli kullanıcı yenilemede getSession çözülene
  // dek isAuthenticated=false → "Giriş yap" ekranı FLAŞ eder. authReady demo modda zaten true.
  if (!auth.authReady) return <ScreenSkeleton />;
  if (!auth.isAuthenticated) return <AuthRequired title={translateCopy("Favorilerin için giriş yapın", language)} />;
  // Store ilk yüklemesi bitmeden "Favori yok" YALANINI flaşlama (favoriler pazaryeri
  // ilanlarına göre çözülür; ilanlar/hesap gelmeden boş görünür).
  if (auth.marketplaceInitialLoading || !auth.accountLoaded) return <ScreenSkeleton />;
  return isMobileApp && params.view !== "collections" ? <MobileFavorites /> : <FavoritesScreenInner key={auth.currentUser.id} />;
}
