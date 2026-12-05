import { MaterialCommunityIcons } from "@/components/icons";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View, useWindowDimensions } from "react-native";

import { AuthRequired } from "@/components/auth-gate";
import { colors } from "@/components/colors";
import { ListingCard } from "@/components/listing-card";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { UserAvatar } from "@/components/user-avatar";
import { FavoritesHubTabs } from "@/components/favorites-hub-tabs";
import { headingLevel } from "@/lib/heading";
import { PrimaryButton } from "@/components/ui";
import { WebFooter } from "@/components/web-landing";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useMounted } from "@/lib/layout";
import { marketplaceCardGrid } from "@/lib/card-layout";
import { fetchListingsBySellers } from "@/lib/supabase-data";
import type { Listing, User } from "@/lib/types";
import { useNativeRefresh } from "@/lib/use-native-refresh";
import { useStore } from "@/lib/use-store";

export default function FollowingScreen() {
  const { language } = useLanguage();
  const { isAuthenticated, authReady, accountLoaded } = useStore();
  const mounted = useMounted();
  if (!mounted) return <ScreenSkeleton />;
  if (!authReady) return <ScreenSkeleton />; // oturum geri-yüklenene kadar bekle (auth-flash önle)
  if (!isAuthenticated) {
    return (
      <AuthRequired
        title={translateCopy("Takip ettiklerin için giriş yap", language)}
        body={translateCopy("Takip ettiğin satıcıların yeni ilanları burada toplanır; görmek için giriş yapman gerekir.", language)}
      />
    );
  }
  // Hesap verisi (takip listesi) gelmeden "Takip listen boş" yanlış boş durumu gösterilmesin.
  if (!accountLoaded) return <ScreenSkeleton />;
  return <FollowingInner />;
}

function FollowingInner() {
  const { language } = useLanguage();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { followedSellerIds, findUser, listings, refreshUserData, toggleFollow } = useStore();
  const { refreshing, onRefresh } = useNativeRefresh(refreshUserData);

  const gap = 8;
  const horizontalPadding = 12;
  const cardWidth = marketplaceCardGrid({ available: width - horizontalPadding * 2, gap, minCardWidth: 142, maxCardWidth: 210, minColumns: 2, maxColumns: 4 }).cardWidth;

  // Takip edilen satıcıların aktif ilanlarını sunucudan getir (bellek penceresinde
  // olmayabilir → beslemesi eksik kalmasın). Yerel listelerle birleştirilir.
  const [feed, setFeed] = useState<Listing[]>([]);
  const [feedUsers, setFeedUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  // Zaten çekilmiş satıcılar: "Takibi bırak" listeyi yalnız küçültür → yeniden çekip TÜM ızgarayı
  // iskelete çevirmeye gerek yok (eskiden her takip bırakışta sayfa titriyordu). Yalnız yeni satıcı çekilir.
  const fetchedFor = useRef<Set<string> | null>(null);

  useEffect(() => {
    let alive = true;
    if (followedSellerIds.length === 0) { setLoading(false); setFailed(false); return; }
    const known = fetchedFor.current;
    if (known && retryTick === 0 && followedSellerIds.every((id) => known.has(id))) return;
    if (!known) setLoading(true); // iskelet yalnız ilk yüklemede
    setFailed(false);
    void fetchListingsBySellers(followedSellerIds).then((res) => {
      if (!alive) return;
      if (res) { setFeed(res.listings); setFeedUsers(res.users); fetchedFor.current = new Set(followedSellerIds); }
      else setFailed(true);
    }).catch(() => { if (alive) setFailed(true); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [followedSellerIds, retryTick]);

  // Sunucu + bellek birleşimi (tekilleştir), yalnız aktif, en yeni önce.
  const byId = new Map<string, Listing>();
  for (const l of listings) if (followedSellerIds.includes(l.ownerId) && l.status === "active") byId.set(l.id, l);
  for (const l of feed) if (followedSellerIds.includes(l.ownerId)) byId.set(l.id, l);
  const items = Array.from(byId.values()).sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  // Satıcıya göre süz (Sahibinden "favori satıcılar" → o satıcının ilanları) + sıralama.
  const [sellerFilter, setSellerFilter] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<"new" | "priceAsc" | "priceDesc">("new");
  useEffect(() => { if (sellerFilter && !followedSellerIds.includes(sellerFilter)) setSellerFilter(null); }, [followedSellerIds, sellerFilter]);
  const shown = items
    .filter((l) => !sellerFilter || l.ownerId === sellerFilter)
    .sort((a, b) => sortMode === "priceAsc" ? a.price - b.price : sortMode === "priceDesc" ? b.price - a.price : 0);
  const weekAgo = Date.now() - 7 * 86400000;
  const newThisWeek = items.filter((l) => new Date(l.createdAt ?? 0).getTime() >= weekAgo).length;
  const SORT_LABEL = { new: "En yeni", priceAsc: "Fiyat: artan", priceDesc: "Fiyat: azalan" } as const;
  const resolveOwner = (ownerId: string) => findUser(ownerId) ?? feedUsers.find((u) => u.id === ownerId);

  return (
    <ScrollView
      style={{ backgroundColor: colors.background, flex: 1 }}
      contentContainerStyle={{ backgroundColor: colors.background, flexGrow: 1, paddingBottom: 0 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
    >
      {/* İçerik 1280 ortalı (layout standardı); footer full-bleed + dibe sabit. */}
      <View style={{ alignSelf: "center", gap: 14, maxWidth: 1280, paddingHorizontal: horizontalPadding, paddingTop: 16, width: "100%" }}>
        {/* Markalı başlık: ikon çipi + sayı çipi (empty-state'lerle ve app'in çip diliyle tutarlı). */}
        <View style={{ alignItems: "center", flexDirection: "row", gap: 11 }}>
          <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 12, height: 46, justifyContent: "center", width: 46 }}>
            <MaterialCommunityIcons name="storefront-check-outline" size={24} color={colors.primaryDark} />
          </View>
          <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
              <Text accessibilityRole="header" {...headingLevel(1)} style={{ color: colors.ink, fontSize: 22, fontWeight: "900" }}>{translateCopy("Takip Ettiklerin", language)}</Text>
              {followedSellerIds.length > 0 ? (
                <View style={{ backgroundColor: colors.primarySoft, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2 }}>
                  <Text style={{ color: colors.primaryDark, fontSize: 12, fontVariant: ["tabular-nums"], fontWeight: "900" }}>{followedSellerIds.length}</Text>
                </View>
              ) : null}
            </View>
            <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 13, fontWeight: "600" }}>
              {followedSellerIds.length > 0
                ? translateCopy("Takip ettiğin satıcıların yeni ilanları burada.", language)
                : translateCopy("Takip ettiğin satıcıların yeni ilanları burada toplanır.", language)}
            </Text>
          </View>
        </View>

        <View style={{ maxWidth: 620, width: "100%" }}><FavoritesHubTabs active="sellers" /></View>

        {/* Takip edilen SATICILAR: kimi takip ettiğini gör, mağazasına geç, takibi buradan bırak.
            Eskiden sayfa yalnız ilanları gösteriyordu; ilanı olmayan satıcı hiç görünmüyordu. */}
        {followedSellerIds.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 10, paddingVertical: 2 }}>
            {followedSellerIds.map((sellerId) => {
              const seller = resolveOwner(sellerId);
              const activeCount = items.filter((l) => l.ownerId === sellerId).length;
              const name = seller?.name || translateCopy("Satıcı", language);
              return (
                <View key={sellerId} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: sellerFilter === sellerId ? colors.primary : colors.line, borderRadius: 14, borderWidth: sellerFilter === sellerId ? 2 : 1, gap: 6, paddingHorizontal: 12, paddingVertical: 12, width: 148 }}>
                  <Pressable accessibilityRole="link" accessibilityLabel={`${name} ${translateCopy("mağazası", language)}`} onPress={() => router.push(`/store/${sellerId}` as never)} style={{ alignItems: "center", gap: 6, width: "100%" }}>
                    <UserAvatar uri={seller?.avatar} name={name} size={52} />
                    <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13.5, fontWeight: "800", maxWidth: "100%" }}>{name}</Text>
                    <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "600" }}>{activeCount > 0 ? `${activeCount} ${translateCopy("aktif ilan", language)}` : translateCopy("Aktif ilan yok", language)}</Text>
                  </Pressable>
                  {activeCount > 0 ? (
                    <Pressable testID="following-filter-seller" accessibilityRole="button" accessibilityState={{ selected: sellerFilter === sellerId }} accessibilityLabel={`${name} ${translateCopy("ilanlarını göster", language)}`} onPress={() => setSellerFilter(sellerFilter === sellerId ? null : sellerId)} hitSlop={6} style={{ alignItems: "center", backgroundColor: sellerFilter === sellerId ? colors.primary : colors.primarySoft, borderRadius: 999, justifyContent: "center", minHeight: 32, paddingHorizontal: 12, width: "100%" }}>
                      <Text style={{ color: sellerFilter === sellerId ? "#FFFFFF" : colors.primaryDark, fontSize: 12, fontWeight: "800" }}>{translateCopy(sellerFilter === sellerId ? "Tümünü göster" : "İlanlarını göster", language)}</Text>
                    </Pressable>
                  ) : null}
                  <Pressable accessibilityRole="button" accessibilityLabel={`${name} ${translateCopy("takibini bırak", language)}`} onPress={() => toggleFollow(sellerId)} hitSlop={6} style={{ alignItems: "center", borderColor: colors.line, borderRadius: 999, borderWidth: 1, justifyContent: "center", minHeight: 32, paddingHorizontal: 12, width: "100%" }}>
                    <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "800" }}>{translateCopy("Takibi bırak", language)}</Text>
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
        ) : null}

        {loading ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap }}>
            {[0, 1, 2, 3].map((i) => <View key={i} style={{ backgroundColor: colors.surfaceAlt, borderRadius: 14, height: 210, width: cardWidth }} />)}
          </View>
        ) : followedSellerIds.length === 0 ? (
          <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 18, borderWidth: 1, gap: 14, paddingHorizontal: 20, paddingVertical: 30 }}>
            <View style={{ alignItems: "center", alignSelf: "center", backgroundColor: colors.primarySoft, borderRadius: 999, height: 62, justifyContent: "center", width: 62 }}>
              <MaterialCommunityIcons name="storefront-plus-outline" size={30} color={colors.primaryDark} />
            </View>
            <Text style={{ color: colors.ink, fontSize: 18, fontWeight: "900", textAlign: "center" }}>{translateCopy("Takip listen boş", language)}</Text>
            <Text style={{ color: colors.muted, fontSize: 13.5, fontWeight: "600", lineHeight: 20, maxWidth: 460, alignSelf: "center", textAlign: "center" }}>{translateCopy("Beğendiğin satıcıların mağaza sayfasından 'Takip Et' ile takip et; yeni ilanları burada ve bildirimlerinde görünsün.", language)}</Text>
            <View style={{ alignItems: "center", marginTop: 2 }}>
              <PrimaryButton tone="secondary" icon="compass-outline" onPress={() => router.push("/explore")}>{translateCopy("Satıcıları keşfet", language)}</PrimaryButton>
            </View>
          </View>
        ) : failed && items.length === 0 ? (
          <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 18, borderWidth: 1, gap: 12, paddingHorizontal: 20, paddingVertical: 28 }}>
            <MaterialCommunityIcons name="wifi-off" size={28} color={colors.muted} />
            <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900", textAlign: "center" }}>{translateCopy("İlanlar yüklenemedi", language)}</Text>
            <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600", textAlign: "center" }}>{translateCopy("Bağlantını kontrol edip tekrar dene.", language)}</Text>
            <PrimaryButton tone="secondary" icon="refresh" onPress={() => setRetryTick((t) => t + 1)}>{translateCopy("Tekrar dene", language)}</PrimaryButton>
          </View>
        ) : items.length === 0 ? (
          <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 18, borderWidth: 1, gap: 12, paddingHorizontal: 20, paddingVertical: 30 }}>
            <View style={{ alignItems: "center", alignSelf: "center", backgroundColor: colors.surfaceAlt, borderRadius: 999, height: 56, justifyContent: "center", width: 56 }}>
              <MaterialCommunityIcons name="clock-outline" size={26} color={colors.muted} />
            </View>
            <Text style={{ color: colors.ink, fontSize: 17, fontWeight: "900", textAlign: "center" }}>{translateCopy("Yeni ilan yok", language)}</Text>
            <Text style={{ color: colors.muted, fontSize: 13.5, fontWeight: "600", lineHeight: 20, maxWidth: 460, alignSelf: "center", textAlign: "center" }}>{translateCopy("Takip ettiğin satıcıların şu an aktif ilanı yok. Yeni ilan yayınladıklarında bildirim alacaksın.", language)}</Text>
          </View>
        ) : (
          <>
          <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Text style={{ color: colors.ink, flexGrow: 1, fontSize: 15, fontWeight: "900" }}>
              {sellerFilter ? `${resolveOwner(sellerFilter)?.name || translateCopy("Satıcı", language)} · ${shown.length} ${translateCopy("ilan", language)}` : `${items.length} ${translateCopy("ilan", language)}`}
              {!sellerFilter && newThisWeek > 0 ? <Text style={{ color: colors.success, fontSize: 12.5, fontWeight: "800" }}>{`  · ${newThisWeek} ${translateCopy("yeni (son 7 gün)", language)}`}</Text> : null}
            </Text>
            {sellerFilter ? (
              <Pressable accessibilityRole="button" onPress={() => setSellerFilter(null)} style={{ borderColor: colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}>
                <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "800" }}>{translateCopy("Tüm satıcılar", language)}</Text>
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Sıralamayı değiştir", language)} onPress={() => setSortMode((m) => (m === "new" ? "priceAsc" : m === "priceAsc" ? "priceDesc" : "new"))} style={{ alignItems: "center", borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 12, paddingVertical: 7 }}>
              <MaterialCommunityIcons name="sort" size={14} color={colors.muted} />
              <Text style={{ color: colors.ink, fontSize: 12, fontWeight: "800" }}>{translateCopy(SORT_LABEL[sortMode], language)}</Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap }}>
            {shown.map((listing, index) => <ListingCard key={listing.id} listing={listing} owner={resolveOwner(listing.ownerId)} width={cardWidth} eager={index < 4} />)}
          </View>
          </>
        )}
      </View>

      <WebFooter />
    </ScrollView>
  );
}
