import { isMobileApp } from "@/lib/mobile-app";
import { MobileProfile } from "@/components/mobile/profile";
import { UserAvatar } from "@/components/user-avatar";
import { MaterialCommunityIcons } from "@/components/icons";
import { Link, type Href } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";

import { colors } from "@/components/colors";
import { PartnerTier } from "@/components/partner-tier";
import { ProfileStrength } from "@/components/profile-strength";
import { AuthRequired } from "@/components/auth-gate";
import { PressLink } from "@/components/ui";
import { WebFooter } from "@/components/web-landing";
import { money } from "@/lib/format";
import { isOpenSale } from "@/lib/commission-buckets";
import { showToast } from "@/lib/toast";
import { shareOrCopy } from "@/lib/share";
import { haptic } from "@/lib/haptics";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useIsWideWeb, useMounted } from "@/lib/layout";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { compactNumber } from "@/lib/locale";
import { calculateUserTrustScores } from "@/lib/trust-score";
import { useStore } from "@/lib/use-store";

function ProfileScreenInner() {
  const { conversations, currentUser, favorites, followedSellerIds, leads, listings, messages, notifications, offers, partnerships, reports, reviews, sales } = useStore();
  const { language } = useLanguage();
  const myListings = listings.filter((listing) => listing.ownerId === currentUser.id);
  const myPartnerships = partnerships.filter((partnership) => partnership.partnerId === currentUser.id);
  const myFavorites = favorites.filter((favorite) => favorite.userId === currentUser.id);
  // Verdiğim teklifler — satıcının listesi vardı, alıcının yoktu.
  const myOffers = offers.filter((o) => o.buyerId === currentUser.id);
  const liveOffers = myOffers.filter((o) => o.status === "pending" || o.status === "countered");
  const reviewsByMe = reviews.filter((review) => review.reviewerId === currentUser.id);
  const reviewsAboutMe = reviews.filter((review) => review.reviewedUserId === currentUser.id);
  const activeListings = myListings.filter((listing) => listing.status === "active");
  const pausedListings = myListings.filter((listing) => listing.status === "paused");
  const pendingSellerApplications = partnerships.filter((partnership) => myListings.some((listing) => listing.id === partnership.listingId) && partnership.status === "pending");
  const pendingPartnerships = myPartnerships.filter((partnership) => partnership.status === "pending");
  const activePartnerships = myPartnerships.filter((partnership) => partnership.status === "active");
  const myPartnershipIds = new Set(myPartnerships.map((partnership) => partnership.id));
  const partnerSales = sales.filter((sale) => myPartnershipIds.has(sale.partnershipId));
  const paidCommission = partnerSales.filter((sale) => sale.status === "paid").reduce((sum, sale) => sum + sale.commissionAmount, 0);
  // Tek tanım (commission-buckets): iptal ve anlaşmazlıktaki satış "bekleyen" tutara girmez (Kazançlarım ile aynı).
  const pendingCommission = partnerSales.filter(isOpenSale).reduce((sum, sale) => sum + sale.commissionAmount, 0);
  const unreadMessages = messages.filter((message) => message.receiverId === currentUser.id && !message.read);
  const unreadNotifications = notifications.filter((notification) => notification.userId === currentUser.id && !notification.read);
  const myConversations = conversations.filter((conversation) => conversation.participantIds.includes(currentUser.id));
  const trust = calculateUserTrustScores({ leads, listings, partnerships, reports, reviews, sales, user: currentUser });
  // Yönetim Paneli girişi — yalnız staff. Hesabım'da belirgin dursun (kullanıcı "bulamıyorum" dedi).
  const isStaff = currentUser.role === "admin" || currentUser.role === "moderator" || currentUser.role === "super_admin";

  // Mağaza bağlantısını PAYLAŞ/KOPYALA (büyüme kaldıracı) — web'de navigator.share,
  // yoksa panoya kopyalar; native'de OS paylaşım paneli. Store sayfasıyla aynı desen.
  async function shareMyStore() {
    haptic.selection();
    const res = await shareOrCopy({
      title: `${currentUser.name} — OrtakSat`,
      message: `${currentUser.name} — OrtakSat mağazama göz at:`,
      url: `https://www.ortaksat.com/magaza/${currentUser.id}`
    });
    if (res === "copied") showToast(translateCopy("Mağaza bağlantın kopyalandı", language));
  }

  {
    // Rakam şeridi: yalnız sıfır olmayanlar (yeni üyede hiç görünmez → ₺0 duvarı yok).
    const strip = [
      { label: "Aktif ilan", value: String(activeListings.length), hint: myListings.length > activeListings.length ? `${myListings.length} toplam` : undefined, n: activeListings.length, href: "/(tabs)/seller" as Href },
      { label: "Aktif ortaklık", value: String(activePartnerships.length), hint: pendingPartnerships.length ? `${pendingPartnerships.length} bekliyor` : undefined, n: activePartnerships.length + pendingPartnerships.length, href: "/(tabs)/partner" as Href },
      { label: "Ödenen komisyon", value: money(paidCommission), hint: undefined, n: paidCommission, href: "/earnings" as Href },
      { label: "Tahsil edilecek", value: money(pendingCommission), hint: undefined, n: pendingCommission, href: "/earnings" as Href, warn: true }
    ].filter((x) => x.n > 0);
    type Todo = { href: Href; icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; n: number };
    const todoAll: Todo[] = [
      { href: "/(tabs)/seller", icon: "account-clock-outline", label: "Ortak başvurusu yanıt bekliyor", n: pendingSellerApplications.length },
      { href: "/(tabs)/partner", icon: "handshake-outline", label: "Ortaklık isteğin bekliyor", n: pendingPartnerships.length },
      { href: "/messages", icon: "message-badge-outline", label: "Okunmamış mesaj", n: unreadMessages.length },
      { href: "/notifications", icon: "bell-outline", label: "Yeni bildirim", n: unreadNotifications.length },
      { href: "/offers", icon: "tag-outline", label: "Süren teklif", n: liveOffers.length }
    ];
    const todo = todoAll.filter((x) => x.n > 0);
    const meta = [currentUser.city, currentUser.rating > 0 ? `★ ${currentUser.rating.toFixed(1)}` : translateCopy("Yeni üye", language), currentUser.successfulSales > 0 ? `${compactNumber(currentUser.successfulSales)} ${translateCopy("satış", language)}` : ""].filter(Boolean).join(" · ");
    const hasTrust = trust.seller.score != null || trust.partner.score != null;
    const btn = { alignItems: "center" as const, backgroundColor: colors.surface, borderColor: "#D0D5DD", borderRadius: 8, borderWidth: 1, flexDirection: "row" as const, gap: 6, minHeight: 36, paddingHorizontal: 12 };

    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" showsVerticalScrollIndicator={false} contentContainerStyle={{ backgroundColor: colors.background, flexGrow: 1, paddingBottom: 0 }} style={{ backgroundColor: colors.background }}>
        <View style={{ alignSelf: "center", gap: 16, maxWidth: 1280, paddingHorizontal: 20, paddingTop: 18, width: "100%" }}>
        {/* Başlık: açık zemin, tek satır künye + küçük düğmeler (koyu bant, emoji ve rozet yığını yok). */}
        <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 14, borderWidth: 1, flexDirection: "row", gap: 14, paddingHorizontal: 18, paddingVertical: 16 }}>
          <UserAvatar uri={currentUser.avatar} name={currentUser.name} size={56} />
          <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
            <Text numberOfLines={1} accessibilityRole="header" style={{ color: colors.ink, fontSize: 20, fontWeight: "900" }}>{currentUser.name}</Text>
            {meta ? <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 13, fontWeight: "600" }}>{meta}</Text> : null}
          </View>
          <PressLink href={{ pathname: "/store/[id]", params: { id: currentUser.id } }} accessibilityLabel={translateCopy("Mağazamı gör", language)} style={btn}>
            <MaterialCommunityIcons name="storefront-outline" size={16} color={colors.ink} />
            <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "700" }}>{translateCopy("Mağazamı gör", language)}</Text>
          </PressLink>
          <Pressable accessibilityRole="button" onPress={() => void shareMyStore()} style={btn}>
            <MaterialCommunityIcons name="share-variant-outline" size={16} color={colors.ink} />
            <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "700" }}>{translateCopy("Paylaş", language)}</Text>
          </Pressable>
          <PressLink href="/profile-edit" accessibilityLabel={translateCopy("Profili düzenle", language)} style={btn}>
            <MaterialCommunityIcons name="pencil-outline" size={16} color={colors.ink} />
            <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "700" }}>{translateCopy("Düzenle", language)}</Text>
          </PressLink>
        </View>

        {strip.length ? (
          <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 12, borderWidth: 1, flexDirection: "row", overflow: "hidden" }}>
            {strip.map((x, i) => (
              <PressLink key={x.label} href={x.href} accessibilityLabel={`${translateCopy(x.label, language)}: ${x.value}`} style={{ borderLeftColor: colors.line, borderLeftWidth: i ? 1 : 0, flex: 1, gap: 2, paddingHorizontal: 16, paddingVertical: 12 }}>
                <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>{translateCopy(x.label, language)}</Text>
                <Text style={{ color: x.warn ? "#B54708" : colors.ink, fontSize: 19, fontVariant: ["tabular-nums"], fontWeight: "900" }}>{x.value}</Text>
                {x.hint ? <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600" }}>{translateCopy(x.hint, language)}</Text> : null}
              </PressLink>
            ))}
          </View>
        ) : null}

        <View style={{ alignItems: "flex-start", flexDirection: "row", gap: 20 }}>
          <View style={{ flex: 1, gap: 16, minWidth: 0 }}>
            {/* Yalnız yapılacak iş varsa (yeni üyede bu kart hiç çıkmaz). */}
            {todo.length ? (
              <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 12, borderWidth: 1, overflow: "hidden" }}>
                <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "800", letterSpacing: 0.5, paddingHorizontal: 16, paddingTop: 12, textTransform: "uppercase" }}>{translateCopy("Seni bekleyenler", language)}</Text>
                {todo.map((x) => (
                  <PressLink key={x.label} href={x.href} accessibilityLabel={translateCopy(x.label, language)} style={{ alignItems: "center", flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingVertical: 10 }}>
                    <MaterialCommunityIcons name={x.icon} size={18} color="#B54708" />
                    <Text style={{ color: colors.ink, flex: 1, fontSize: 13.5, fontWeight: "700" }}>{translateCopy(x.label, language)}</Text>
                    <View style={{ backgroundColor: "#FEF3E2", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 }}><Text style={{ color: "#B54708", fontSize: 12, fontWeight: "800" }}>{x.n}</Text></View>
                    <MaterialCommunityIcons name="chevron-right" size={18} color={colors.subtle} />
                  </PressLink>
                ))}
              </View>
            ) : null}

            <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 12, borderWidth: 1, gap: 6, paddingBottom: 8, paddingHorizontal: 16, paddingTop: 12 }}>
              <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "800", letterSpacing: 0.5, textTransform: "uppercase" }}>{translateCopy("Hesabım", language)}</Text>
              <View style={{ flexDirection: "row", gap: 22 }}>
                <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
                  {isStaff ? <MenuRow icon="shield-crown-outline" label="Yönetim Paneli" detail="Kullanıcı, ilan, komisyon ve site yönetimi" href={"/admin" as Href} /> : null}
                  <MenuRow icon="storefront-outline" label="İlanlarım" detail={myListings.length ? `${activeListings.length} yayında${pausedListings.length ? ` · ${pausedListings.length} duraklatılmış` : ""}` : "İlk ilanını ver"} value={myListings.length} href="/(tabs)/seller" />
                  <MenuRow icon="handshake-outline" label="Ortaklıklarım" detail={myPartnerships.length ? `${activePartnerships.length} aktif${pendingPartnerships.length ? ` · ${pendingPartnerships.length} bekliyor` : ""}` : "Ortak olacağın ilanları keşfet"} value={myPartnerships.length} href="/(tabs)/partner" />
                  <MenuRow icon="cash-multiple" label="Kazançlarım" detail={partnerSales.length ? `${money(paidCommission)} ödendi${pendingCommission ? ` · ${money(pendingCommission)} bekliyor` : ""}` : "Komisyon kayıtların"} href={"/earnings" as Href} />
                  <MenuRow icon="tag-outline" label="Tekliflerim" detail={liveOffers.length ? `${liveOffers.length} süren teklif` : "Verdiğin teklifler"} value={myOffers.length} href="/offers" />
                  <MenuRow icon="chat-outline" label="Mesajlar" detail="Alıcı, satıcı ve ortak görüşmeleri" value={myConversations.length} href="/(tabs)/messages" />
                </View>
                <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
                  <MenuRow icon="heart-outline" label="Favoriler" detail="İlanlar, aramalar ve satıcılar" value={myFavorites.length} href="/favorites" />
                  <MenuRow icon="tag-arrow-down-outline" label="Fiyat Takibi" detail="Favorilerinde fiyatı değişenler" href={"/mobile-tools?mode=price-watch" as Href} />
                  <MenuRow icon="clock-outline" label="Son Gezdiklerim" detail="Bu cihazda baktığın ilanlar" href={"/mobile-tools?mode=recent" as Href} />
                  <MenuRow icon="star-outline" label="Değerlendirmeler" detail={reviewsAboutMe.length || reviewsByMe.length ? `${reviewsAboutMe.length} hakkımda · ${reviewsByMe.length} yazdığım` : "Henüz değerlendirme yok"} />
                  <MenuRow icon="cog-outline" label="Hesap Ayarları" detail="Güvenlik, bildirimler, gizlilik" href={"/account-settings" as Href} />
                </View>
              </View>
            </View>

            <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 12, borderWidth: 1, gap: 6, paddingBottom: 8, paddingHorizontal: 16, paddingTop: 12 }}>
              <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "800", letterSpacing: 0.5, textTransform: "uppercase" }}>{translateCopy("Ağını büyüt", language)}</Text>
              <View style={{ flexDirection: "row", gap: 22 }}>
                <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
                  <MenuRow icon="account-star-outline" label="Uzman Ortaklar" detail="Deneyimli ortak bul" href={"/ortaklar" as Href} />
                  <MenuRow icon="bullhorn-variant-outline" label="Ortak Aranıyor" detail="İlansız ortak talebi aç ya da başvur" href={"/ortak-araniyor" as Href} />
                </View>
                <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
                  <MenuRow icon="account-heart-outline" label="Davet Et" detail="Arkadaşını davet et" href={"/davet" as Href} />
                  <MenuRow icon="storefront-check-outline" label="Takip Ettiklerin" detail="Takip ettiğin satıcılar" value={followedSellerIds.length} href="/following" />
                </View>
              </View>
            </View>
          </View>

          <View style={{ gap: 16, width: 300 }}>
            <ProfileStrength user={currentUser} hasListing={myListings.length > 0} hasPartnership={myPartnerships.length > 0} />
            {/* Güven + seviye yalnız veri varsa ("Henüz karne yok" tekrarları yerine). */}
            {hasTrust || currentUser.responseRate > 0 ? (
              <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 12, borderWidth: 1, gap: 12, padding: 16 }}>
                <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "800", letterSpacing: 0.5, textTransform: "uppercase" }}>{translateCopy("Güven", language)}</Text>
                {trust.seller.score != null ? <DeskTrustBar label={translateCopy("Satıcı güveni", language)} value={trust.seller.score} /> : null}
                {trust.partner.score != null ? <DeskTrustBar label={translateCopy("Ortak güveni", language)} value={trust.partner.score} /> : null}
                {currentUser.responseRate > 0 ? <DeskTrustBar label={translateCopy("Yanıt oranı", language)} value={currentUser.responseRate} /> : null}
              </View>
            ) : null}
            {partnerSales.length ? <PartnerTier sales={partnerSales} /> : null}
          </View>
        </View>
        </View>

        <WebFooter />
      </ScrollView>
    );
  }

}

function DeskTrustBar({ label, value }: { label: string; value: number | null }) {
  const { language } = useLanguage();
  return (
    <View style={{ gap: 6 }}>
      <View style={{ alignItems: "center", flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "700" }}>{label}</Text>
        <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "900" }}>{value == null ? translateCopy("Henüz karne yok", language) : `%${value}`}</Text>
      </View>
      {value != null && <ProgressBar value={value} />}
    </View>
  );
}

function ProgressBar({ value }: { value: number }) {
  return (
    <View style={{ backgroundColor: colors.line, borderRadius: 999, height: 8, overflow: "hidden" }}>
      <View style={{ backgroundColor: value >= 75 ? colors.success : value >= 45 ? colors.warning : colors.accent, borderRadius: 999, height: "100%", width: `${value}%` }} />
    </View>
  );
}

function MenuRow({ detail, icon, label, value, href }: { detail: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; value?: number | string; href?: Href }) {
  const { language } = useLanguage();
  // Sayı yalnız 0'dan büyükse ("0" ve "→" gürültüsü yok).
  const shown = typeof value === "number" ? (value > 0 ? String(value) : "") : value && value !== "0" && value !== "→" ? value : "";
  const inner = (
    <View style={{ alignItems: "center", borderTopColor: colors.line, borderTopWidth: 1, flexDirection: "row", gap: 10, paddingTop: 11 }}>
      <MaterialCommunityIcons name={icon} size={19} color="#5B6B82" />
      <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
        <Text selectable numberOfLines={1} style={{ color: colors.ink, fontSize: 14, fontWeight: "700" }}>{translateCopy(label, language)}</Text>
        <Text numberOfLines={1} selectable style={{ color: colors.muted, fontSize: 12, fontWeight: "600" }}>{translateCopy(detail, language)}</Text>
      </View>
      {shown ? <Text selectable style={{ color: colors.muted, fontSize: 13, fontVariant: ["tabular-nums"], fontWeight: "800" }}>{shown}</Text> : null}
      {href ? <MaterialCommunityIcons name="chevron-right" size={18} color={colors.subtle} /> : null}
    </View>
  );
  if (!href) return inner;
  return <Link href={href} asChild><Pressable accessibilityRole="link" accessibilityLabel={`${translateCopy(label, language)}${shown ? ` — ${shown}` : ""}`}>{inner}</Pressable></Link>;
}

export default function ProfileScreen() {
  const { language } = useLanguage();
  const auth = useStore();
  const mounted = useMounted();
  const wide = useIsWideWeb();
  if (!mounted) return <ScreenSkeleton />; // hidrasyon-gate (#418)
  if (!auth.authReady) return <ScreenSkeleton />; // oturum geri-yüklenene kadar bekle (auth-flash önle)
  if (!auth.isAuthenticated) return <AuthRequired title={translateCopy("Hesabım için giriş yapın", language)} />;
  // Uygulama + telefon web: aynı sade profil (web-mobil paritesi). Masaüstü: geniş özet sayfası.
  return isMobileApp || !wide ? <MobileProfile /> : <ProfileScreenInner />;
}
