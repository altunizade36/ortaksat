import { UserAvatar } from "@/components/user-avatar";
import { MaterialCommunityIcons } from "@/components/icons";
import { Link, usePathname, useRouter, type Href } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppStoreMobileBanner, AppStoreTopStrip } from "@/components/app-store-link";
import { colors } from "@/components/colors";
import { SideAdRails } from "@/components/side-ads";
import { PressLink } from "@/components/ui";
import { GlobalSearchBar } from "@/components/global-search-bar";
import { MobileNavMenu } from "@/components/mobile-nav-menu";
import { HeaderActions } from "@/components/header-actions";
import { MobileBrand } from "@/components/mobile-brand";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useIsWideWeb } from "@/lib/layout";
import { useStore } from "@/lib/use-store";
import { hasProfilePhoto } from "@/lib/profile-photo";
import { useBackNavigation } from "@/lib/use-back-navigation";

type NavItem = { href: Href; label: string; match: (path: string) => boolean; caret?: boolean };

export function AppHeader() {
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const router = useRouter();
  const goBack = useBackNavigation();
  const { width } = useWindowDimensions();
  const { language, t } = useLanguage();
  const isWideWeb = useIsWideWeb();
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const isHome = pathname === "/" || pathname === "/index";
  const showBack = !isWideWeb && !isHome;
  const compactMobile = mounted && !isWideWeb && width < 360;
  // Masaüstünde de alt sayfalarda (ilan detayı, sohbet, mağaza, form ekranları…)
  // geri butonu göster ki kullanıcı tarayıcı geri tuşuna muhtaç kalmasın.
  const showDesktopBack = isWideWeb && !isHome && router.canGoBack();

  const navItems: NavItem[] = [
    { href: "/", label: "Ana Sayfa", match: (p) => p === "/" || p === "/index" },
    { href: "/explore", label: "Keşfet", match: (p) => p.startsWith("/explore") },
    { href: "/create", label: "İlan Ver", match: (p) => p.startsWith("/create") },
    { href: "/partner", label: "Ortak Satış", match: (p) => p.startsWith("/partner") },
    { href: "/kategoriler", label: "Kategoriler", match: (p) => p.startsWith("/kategoriler"), caret: true },
    { href: "/nasil-calisir", label: "Nasıl Çalışır?", match: (p) => p.startsWith("/nasil-calisir") },
    { href: "/blog", label: "Blog", match: (p) => p.startsWith("/blog") }
  ];

  if (isWideWeb) {
    return (
      <View>
        <MaintenanceBanner />
        {/* Uygulama şeridi: başlığın üstünde, kapatılabilir (sunucu anahtarı kapalıyken hiçbir şey çizmez). */}
        <AppStoreTopStrip />
        {/* Tek temiz üst bar: [geri] · logo · arama · aksiyonlar */}
        <View style={{ alignItems: "center", backgroundColor: colors.surface, borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: "row", gap: 24, paddingHorizontal: 28, paddingVertical: 12, position: "relative", zIndex: 30 }}>
          {showDesktopBack ? (
            <Pressable
              accessibilityLabel={translateCopy("Geri", language)}
              accessibilityRole="button"
              onPress={goBack}
              style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, marginRight: -14, opacity: pressed ? 0.75 : 1, paddingHorizontal: 12, paddingVertical: 9 })}
            >
              <MaterialCommunityIcons name="chevron-left" size={20} color={colors.primaryDark} />
              <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "800" }}>{translateCopy("Geri", language)}</Text>
            </Pressable>
          ) : null}
          <Link href="/" asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={translateCopy("OrtakSat ana sayfa", language)} style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
              <MobileBrand size={29} />
            </Pressable>
          </Link>
          <View style={{ flexShrink: 1, maxWidth: 640, minWidth: 168, width: 640 }}>
            <GlobalSearchBar />
          </View>
          {/* Boşluk: aksiyonları en sağa sabitler (minWidth 0 → dar tablette 3px taşmayı emer) */}
          <View style={{ flex: 1, minWidth: 0 }} />
          <DesktopActions />
        </View>
        {/* İkincil yatay gezinme çubuğu — masaüstünde ana bölümlere tek tıkla erişim.
            Her öğe SABİT yükseklikte (44) ve içeriği ortalı; böylece caret'li
            "Kategoriler" dahil hepsi aynı hizada durur, eşit aralıklı. */}
        <View style={{ backgroundColor: colors.surface, borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: "row", gap: 6, paddingHorizontal: 22, zIndex: 20 }}>
          {navItems.map((item) => {
            const active = item.match(pathname);
            // Düz Pressable + router.push: Link asChild sarmalayınca Pressable'ın
            // padding'i düşüyordu (öğeler yapışıyordu). Bu yol eşit aralığı garanti eder.
            return (
              <Pressable
                key={item.label}
                accessibilityRole="link"
                onPress={() => router.push(item.href as never)}
                style={({ pressed }) => ({
                  alignItems: "center",
                  borderBottomColor: active ? colors.primary : "transparent",
                  borderBottomWidth: 2,
                  flexDirection: "row",
                  gap: 4,
                  height: 46,
                  justifyContent: "center",
                  opacity: pressed ? 0.7 : 1,
                  paddingHorizontal: 16
                })}
              >
                <Text numberOfLines={1} style={{ color: active ? colors.primaryDark : colors.ink, fontSize: 14, fontWeight: active ? "900" : "700", lineHeight: 18 }}>{translateCopy(item.label, language)}</Text>
                {item.caret ? <MaterialCommunityIcons name="chevron-down" size={16} color={active ? colors.primaryDark : colors.muted} style={{ marginTop: 1 }} /> : null}
              </Pressable>
            );
          })}
          <View style={{ flex: 1, minWidth: 8 }} />
        </View>
        {/* Yan reklam alanları: yalnız çok geniş ekranda, içeriğin dışındaki boşlukta (anahtar kapalıyken hiçbir şey çizmez). */}
        <SideAdRails />
      </View>
    );
  }

  // --- Mobile / native header --- (temiz beyaz üst bar; normal web sitesi görünümü)
  return (
    <View>
    {/* iPhone / iPad tarayıcısı: başlığın üstünde uygulama bandı (anahtar kapalıyken ve uygulamada çizilmez). */}
    <AppStoreMobileBanner />
    <View
      style={{
        backgroundColor: colors.surface,
        borderBottomColor: colors.line,
        borderBottomWidth: 1,
        gap: 7,
        paddingBottom: 8,
        paddingLeft: 12,
        paddingRight: 12,
        paddingTop: insets.top + 6
      }}
    >
      <MaintenanceBanner />
      <View style={{ alignItems: "center", flexDirection: "row", minHeight: 44, overflow: "hidden" }}>
        {showBack ? (
          // 44×44 şeffaf dokunma hedefi (Apple HIG); görsel daire 34px iç View'de.
          <Pressable
            accessibilityLabel={translateCopy("Geri", language)}
            accessibilityRole="button"
            hitSlop={6}
            onPress={goBack}
            style={({ pressed }) => ({ alignItems: "center", justifyContent: "center", marginRight: 4, minHeight: 44, minWidth: 44, opacity: pressed ? 0.7 : 1, zIndex: 2 })}
          >
            <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, height: 34, justifyContent: "center", width: 34 }}>
              <MaterialCommunityIcons name="chevron-left" size={22} color={colors.primaryDark} />
            </View>
          </Pressable>
        ) : null}
        {!showBack ? <View style={{ marginRight: compactMobile ? 4 : 8, zIndex: 2 }}><MobileNavMenu /></View> : null}
        <Link href="/" asChild>
          <Pressable accessibilityRole="link" accessibilityLabel={translateCopy("OrtakSat ana sayfa", language)} style={{ alignItems: "center", flex: 1, flexDirection: "row", gap: compactMobile ? 6 : 9, minWidth: 0 }}>
            <MobileBrand size={compactMobile ? 21 : 25} />
          </Pressable>
        </Link>
        <HeaderActions />
      </View>
      <GlobalSearchBar />
      <View testID="mobile-web-primary-nav" style={{ flexDirection: "row", borderTopWidth: 1, borderTopColor: colors.line, marginTop: 4 }}>
        {([{ href: "/explore", label: "Keşfet" }, { href: "/partner", label: "Ortak Satış" }, { href: "/kategoriler", label: "Kategoriler" }, { href: "/menu", label: "Menü" }] as const).map(item => <Link key={item.href} href={item.href} asChild><Pressable accessibilityRole="link" style={{ flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderBottomWidth: 2, borderBottomColor: pathname.startsWith(item.href) ? colors.primary : "transparent" }}><Text style={{ color: pathname.startsWith(item.href) ? colors.primaryDark : colors.muted, fontSize: 12, fontWeight: "700" }}>{translateCopy(item.label, language)}</Text></Pressable></Link>)}
      </View>
    </View>
    </View>
  );
}

// Görünür TR/EN dil değiştirici — yabancı ziyaretçi ana sayfada anında bulabilsin.

function MaintenanceBanner() {
  const { language } = useLanguage();
  const { platformSettings, currentUser, isSuspended } = useStore();
  // Askıya alınan kullanıcıya her sayfada net uyarı.
  if (isSuspended) {
    return (
      <View style={{ alignItems: "center", backgroundColor: colors.accent, flexDirection: "row", gap: 8, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 7 }}>
        <MaterialCommunityIcons name="account-cancel-outline" size={15} color="#FFFFFF" />
        <Text style={{ color: "#FFFFFF", fontSize: 12.5, fontWeight: "800", textAlign: "center" }}>
          {translateCopy("Hesabın askıya alındı. İlan verme, mesajlaşma ve ortaklık işlemleri geçici olarak kapalı. Destek için Yasal & Destek sayfasına bakabilirsin.", language)}
        </Text>
      </View>
    );
  }
  const isStaff = currentUser.role === "admin" || currentUser.role === "moderator" || currentUser.role === "super_admin";
  // Admin duyurusu (bakim modundan bagimsiz, ozel metin).
  if (platformSettings.announcementActive && platformSettings.announcement.trim()) {
    return (
      <View style={{ alignItems: "center", backgroundColor: colors.primaryDark, flexDirection: "row", gap: 8, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 7 }}>
        <MaterialCommunityIcons name="bullhorn-outline" size={15} color="#FFFFFF" />
        <Text numberOfLines={2} style={{ color: "#FFFFFF", fontSize: 12.5, fontWeight: "800", textAlign: "center" }}>{platformSettings.announcement.trim()}</Text>
      </View>
    );
  }
  if (!platformSettings.maintenanceMode) return null;
  return (
    <View style={{ alignItems: "center", backgroundColor: isStaff ? colors.goldSoft : colors.accent, flexDirection: "row", gap: 8, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 7 }}>
      <MaterialCommunityIcons name="wrench-outline" size={15} color={isStaff ? colors.gold : "#FFFFFF"} />
      <Text style={{ color: isStaff ? colors.ink : "#FFFFFF", fontSize: 12.5, fontWeight: "800", textAlign: "center" }}>
        {isStaff ? translateCopy("Bakım modu AÇIK — ziyaretçilere bakım uyarısı gösteriliyor.", language) : translateCopy("Sitemiz kısa süreli bakımda. Bazı işlemler geçici olarak sınırlı olabilir.", language)}
      </Text>
    </View>
  );
}

function DesktopActions() {
  const { language } = useLanguage();
  const { currentUser, isAuthenticated, messages, notifications } = useStore();
  const unreadMessages = messages.filter((m) => m.receiverId === currentUser.id && !m.read).length;
  // "Yeni mesaj" bildirimleri hariç: okunmamış mesajlar Mesajlar rozetinde zaten sayılıyor (çift sayım).
  const unreadNotifications = notifications.filter((n) => n.userId === currentUser.id && !n.read && n.type !== "message").length;

  // Girişsizken belirgin "Giriş / Kayıt ol" butonu göster (kullanıcı giriş
  // noktasını kolayca bulsun). Girişliyken hesap ikonları + Hesabım menüsü.
  if (!isAuthenticated) {
    // Sahibinden mantığı: sade "Giriş yap | Kayıt ol" metin linkleri + EN BELİRGİN
    // "Ücretsiz İlan Ver" butonu (arz tarafının #1 CTA'sı). Butona basınca /create'e
    // gider; anonim form doldurulur, kapı yalnız Yayınla anında (kayıt/giriş) çıkar.
    return (
      <View style={{ alignItems: "center", flexDirection: "row", gap: 9 }}>
        <PressLink href="/auth" accessibilityLabel={translateCopy("Giriş yap", language)} pressedOpacity={0.7} style={{ paddingHorizontal: 3, paddingVertical: 8 }}>
          <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy("Giriş yap", language)}</Text>
        </PressLink>
        <View style={{ backgroundColor: colors.line, height: 16, width: 1 }} />
        <PressLink href="/auth" accessibilityLabel={translateCopy("Kayıt ol", language)} pressedOpacity={0.7} style={{ paddingHorizontal: 3, paddingVertical: 8 }}>
          <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy("Kayıt ol", language)}</Text>
        </PressLink>
        <PressLink href="/create" accessibilityLabel={translateCopy("Ücretsiz İlan Ver", language)} style={{ alignItems: "center", backgroundColor: colors.accent, borderRadius: 999, flexDirection: "row", gap: 6, paddingHorizontal: 15, paddingVertical: 10, shadowColor: colors.accent, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.28, shadowRadius: 7 }}>
          <MaterialCommunityIcons name="plus-box" size={18} color="#FFFFFF" />
          <Text style={{ color: "#FFFFFF", fontSize: 13.5, fontWeight: "900" }}>{translateCopy("Ücretsiz İlan Ver", language)}</Text>
        </PressLink>
      </View>
    );
  }

  const items: Array<{ icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; href: Href; badge?: number }> = [
    { icon: "heart-outline", label: "Favorilerim", href: "/favorites" },
    { icon: "message-text-outline", label: "Mesajlar", href: "/messages", badge: unreadMessages },
    { icon: "bell-outline", label: "Bildirimler", href: "/notifications-tab", badge: unreadNotifications }
  ];

  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 16 }}>
      {/* KIRMIZI "Ücretsiz İlan Ver" — girişli kullanıcıda da EN belirgin CTA (ikon değil buton). */}
      <PressLink href="/create" accessibilityLabel={translateCopy("Ücretsiz İlan Ver", language)} style={{ alignItems: "center", backgroundColor: colors.accent, borderRadius: 999, flexDirection: "row", gap: 6, paddingHorizontal: 15, paddingVertical: 10, shadowColor: colors.accent, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.28, shadowRadius: 7 }}>
        <MaterialCommunityIcons name="plus-box" size={18} color="#FFFFFF" />
        <Text style={{ color: "#FFFFFF", fontSize: 13.5, fontWeight: "900" }}>{translateCopy("Ücretsiz İlan Ver", language)}</Text>
      </PressLink>
      {items.map((item) => (
        <Link key={item.label} href={item.href} asChild>
          {/* Dokunma hedefi: ikonun kendisi 22px → kutu 20x21px oluyordu (44px erişilebilirlik
              hedefinin çok altında) ve bunlar HER ekranda duran en çok kullanılan kontroller.
              minWidth/minHeight 44 + hitSlop ile hedef büyütüldü (görsel boyut değişmiyor). */}
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={translateCopy(item.label, language)}
            hitSlop={10}
            style={{ alignItems: "center", gap: 2, justifyContent: "center", minHeight: 44, minWidth: 44 }}
          >
            <View>
              <MaterialCommunityIcons name={item.icon} size={22} color={colors.primaryDark} />
              {item.badge ? (
                <View style={{ alignItems: "center", backgroundColor: colors.accent, borderColor: "#FFFFFF", borderRadius: 999, borderWidth: 1, minWidth: 17, paddingHorizontal: 3, position: "absolute", right: -8, top: -6 }}>
                  <Text style={{ color: "#FFFFFF", fontSize: 10, fontWeight: "900", lineHeight: 13 }}>{item.badge > 9 ? "9+" : item.badge}</Text>
                </View>
              ) : null}
            </View>
            <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "700" }}>{translateCopy(item.label, language)}</Text>
          </Pressable>
        </Link>
      ))}
      <AccountMenu />
    </View>
  );
}

type AccountItem = { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; href: Href; tint?: string; color?: string; badge?: number };

// Hesap menüsü satırı. `Link asChild` + FONKSİYON biçimli `style` web'de bağlantı öğesine düşerken
// stil kayboluyordu (bkz. PressLink): satır dolgusu sıfırlanıp simge kutuları sol kenara yapışıyor,
// alt alta birleşip tek mavi şerit gibi görünüyordu. Durum burada tutulur, stil SABİT nesnedir.
function AccountMenuRow({ href, onPress, children, tile }: { href: Href; onPress: () => void; children: ReactNode; tile?: boolean }) {
  const [active, setActive] = useState(false);
  const style = tile
    ? { alignItems: "center" as const, backgroundColor: active ? colors.primarySoft : colors.surfaceAlt, borderColor: active ? colors.primary : colors.line, borderRadius: 12, borderWidth: 1, flex: 1, gap: 5, minWidth: 0, paddingVertical: 10 }
    : { backgroundColor: active ? colors.surfaceAlt : "transparent", borderRadius: 8, marginHorizontal: 6, paddingHorizontal: 8, paddingVertical: 7 };
  return (
    <Link href={href} asChild>
      <Pressable
        onPress={onPress}
        onHoverIn={() => setActive(true)}
        onHoverOut={() => setActive(false)}
        onPressIn={() => setActive(true)}
        onPressOut={() => setActive(false)}
        style={style}
      >
        {children}
      </Pressable>
    </Link>
  );
}

function MenuBadge({ n, floating }: { n?: number; floating?: boolean }) {
  if (!n) return null;
  return (
    <View style={[{ alignItems: "center", backgroundColor: colors.accent, borderRadius: 999, justifyContent: "center", minWidth: 18, paddingHorizontal: 5, paddingVertical: 1 }, floating ? { borderColor: "#FFFFFF", borderWidth: 1.5, position: "absolute", right: -8, top: -6 } : null]}>
      <Text style={{ color: "#FFFFFF", fontSize: 10, fontWeight: "900" }}>{n > 9 ? "9+" : n}</Text>
    </View>
  );
}

function AccountMenu() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { language } = useLanguage();
  const { height: winHeight, width: winWidth } = useWindowDimensions();
  const { isAuthenticated, currentUser, messages, notifications, offers, signOut } = useStore();
  const unreadMessages = messages.filter((m) => m.receiverId === currentUser.id && !m.read).length;
  // "Yeni mesaj" bildirimleri hariç: okunmamış mesajlar Mesajlar rozetinde zaten sayılıyor (çift sayım).
  const unreadNotifications = notifications.filter((n) => n.userId === currentUser.id && !n.read && n.type !== "message").length;
  // Tekliflerim rozeti: satıcı karşı-teklif verdi, SIRA BENDE (alıcı) → aksiyon gerekli.
  const pendingOffers = offers.filter((o) => o.buyerId === currentUser.id && o.status === "countered").length;
  const hasUnread = unreadMessages + unreadNotifications + pendingOffers > 0;

  async function handleSignOut() {
    setOpen(false);
    await signOut();
    router.replace("/");
  }

  // DÜZEN (2026-12-05): eski iki sütunlu, simge kutulu 30 satırlık menü ekrana sığmıyordu. Büyük pazar
  // yerlerindeki gibi: en sık açılan 4 hedef üstte KISAYOL KUTUSU (rozetli), altında 3 sütun ince satır,
  // yardım/yasal bağlantıları alt şeritte küçük metin. Hedefler aynı (uygulama yan menüsüyle eşit).
  const isStaff = currentUser.role === "admin" || currentUser.role === "moderator" || currentUser.role === "super_admin";
  const quick: AccountItem[] = [
    { icon: "message-text-outline", label: "Mesajlarım", href: "/messages", badge: unreadMessages },
    { icon: "bell-outline", label: "Bildirimlerim", href: "/notifications-tab" as Href, badge: unreadNotifications },
    { icon: "tag-outline", label: "Tekliflerim", href: "/offers" as Href, badge: pendingOffers },
    { icon: "heart-outline", label: "Favori İlanlarım", href: "/favorites" }
  ];
  const groups: { title: string; items: AccountItem[] }[] = [
    {
      title: "Satış & Kazanç",
      items: [
        { icon: "view-list-outline", label: "İlanlarım", href: "/seller" },
        { icon: "storefront-outline", label: "Mağazam", href: { pathname: "/store/[id]", params: { id: currentUser.id } } as unknown as Href },
        { icon: "handshake-outline", label: "Ortak Satışlarım", href: "/partner" },
        { icon: "cash-multiple", label: "Kazançlarım", href: "/earnings" },
        { icon: "link-variant", label: "Paylaşım Bağlantılarım", href: { pathname: "/partner", params: { tab: "links" } } as unknown as Href }
      ]
    },
    {
      title: "Favoriler & Takip",
      items: [
        { icon: "bookmark-outline", label: "Favori Aramalarım", href: "/mobile-tools?mode=saved-searches" as Href },
        { icon: "storefront-check-outline", label: "Favori Satıcılarım", href: "/following" as Href },
        { icon: "clock-outline", label: "Son Gezdiğim İlanlar", href: "/mobile-tools?mode=recent" as Href },
        { icon: "tag-arrow-down-outline", label: "Fiyat Takibi", href: "/mobile-tools?mode=price-watch" as Href },
        { icon: "compare", label: "İlan Karşılaştırma", href: "/mobile-tools?mode=compare" as Href }
      ]
    },
    {
      title: "Ayarlar",
      items: [
        { icon: "cog-outline", label: "Hesap Ayarları", href: "/account-settings" as Href },
        { icon: "account-edit-outline", label: "Profili Düzenle", href: "/profile-edit" },
        { icon: "shield-lock-outline", label: "Hesap Güvenliği", href: "/account-security" as Href },
        { icon: "bell-cog-outline", label: "Bildirim Ayarları", href: "/notification-settings" as Href },
        { icon: "shield-check-outline", label: "Güven Merkezi", href: "/trust" },
        { icon: "account-cancel-outline", label: "Engellenenler", href: "/engellenenler" as Href },
        // "Yönetim Paneli" yalnızca staff'a; önceden HERKESE görünüyordu.
        ...(isStaff ? [{ icon: "shield-crown-outline", label: "Yönetim Paneli", href: "/admin", color: colors.primary } as AccountItem] : [])
      ]
    }
  ];
  const help: AccountItem[] = [
    { icon: "headset", label: "Destek Taleplerim", href: "/support" as Href },
    { icon: "flag-outline", label: "Şikâyetlerim", href: "/reports" as Href },
    { icon: "file-document-outline", label: "Yasal & Destek", href: "/legal" }
  ];
  const menuWidth = Math.min(720, winWidth - 24);

  return (
    <View style={{ position: "relative", zIndex: open ? 1000 : 1 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Hesabım", language)} accessibilityState={{ expanded: open }} onPress={() => setOpen((o) => !o)} style={{ alignItems: "center", backgroundColor: open ? colors.primarySoft : colors.surface, borderColor: open ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 7, paddingHorizontal: 12, paddingVertical: 7 }}>
        <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 999, height: 26, justifyContent: "center", width: 26 }}>
          {isAuthenticated && hasProfilePhoto(currentUser.avatar) ? <UserAvatar uri={currentUser.avatar} size={26} /> : <MaterialCommunityIcons name="account" size={17} color={colors.primaryDark} />}
          {hasUnread && !open ? <View style={{ backgroundColor: colors.accent, borderColor: "#FFFFFF", borderRadius: 999, borderWidth: 1, height: 10, position: "absolute", right: -2, top: -2, width: 10 }} /> : null}
        </View>
        <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy("Hesabım", language)}</Text>
        <MaterialCommunityIcons name={open ? "chevron-up" : "chevron-down"} size={16} color={colors.muted} />
      </Pressable>
      {open ? (
        <>
          <Pressable accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden onPress={() => setOpen(false)} style={{ bottom: -3000, left: -3000, position: "absolute", right: -3000, top: -3000, zIndex: 900 }} />
          <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, maxHeight: winHeight - 70, overflow: "hidden", position: "absolute", right: 0, shadowColor: "#101828", shadowOffset: { width: 0, height: 16 }, shadowOpacity: 0.18, shadowRadius: 30, top: 50, width: menuWidth, zIndex: 1000 }}>
            <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {/* Başlık: kimlik + profil bağlantısı, altında kısayol kutuları */}
              <View style={{ backgroundColor: colors.surfaceAlt, borderBottomColor: colors.line, borderBottomWidth: 1, gap: 12, paddingHorizontal: 16, paddingVertical: 14 }}>
                <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
                  <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 999, height: 44, justifyContent: "center", overflow: "hidden", width: 44 }}>
                    <UserAvatar uri={currentUser.avatar} size={44} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 15, fontWeight: "900" }}>{isAuthenticated ? currentUser.name : translateCopy("Hesabım", language)}</Text>
                    <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, fontWeight: "600" }}>{isAuthenticated ? translateCopy("Hesabını yönet", language) : translateCopy("Giriş yapmadın", language)}</Text>
                  </View>
                  {isAuthenticated ? (
                    <PressLink href="/profile" onPress={() => setOpen(false)} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 4, paddingHorizontal: 12, paddingVertical: 7 }}>
                      <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Profilim", language)}</Text>
                      <MaterialCommunityIcons name="chevron-right" size={16} color={colors.primaryDark} />
                    </PressLink>
                  ) : null}
                </View>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  {quick.map((item) => (
                    <AccountMenuRow key={item.label} tile href={item.href} onPress={() => setOpen(false)}>
                      <View>
                        <MaterialCommunityIcons name={item.icon} size={22} color={colors.primaryDark} />
                        <MenuBadge n={item.badge} floating />
                      </View>
                      <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 12, fontWeight: "700" }}>{translateCopy(item.label, language)}</Text>
                    </AccountMenuRow>
                  ))}
                </View>
              </View>

              {/* Üç sütun, ince satırlar */}
              <View style={{ flexDirection: "row", paddingVertical: 8 }}>
                {groups.map((group, gi) => (
                  <View key={group.title} style={{ borderLeftColor: colors.line, borderLeftWidth: gi === 0 ? 0 : 1, flex: 1, minWidth: 0 }}>
                    <Text style={{ color: colors.subtle, fontSize: 10.5, fontWeight: "900", letterSpacing: 0.6, paddingBottom: 4, paddingHorizontal: 14, paddingTop: 4, textTransform: "uppercase" }}>
                      {translateCopy(group.title, language)}
                    </Text>
                    {group.items.map((item) => (
                      <AccountMenuRow key={item.label} href={item.href} onPress={() => setOpen(false)}>
                        <View style={{ alignItems: "center", flexDirection: "row", gap: 9 }}>
                          <MaterialCommunityIcons name={item.icon} size={17} color={item.color ?? colors.muted} />
                          <Text numberOfLines={1} style={{ color: item.color ?? colors.ink, flex: 1, fontSize: 13, fontWeight: "600" }}>{translateCopy(item.label, language)}</Text>
                          <MenuBadge n={item.badge} />
                        </View>
                      </AccountMenuRow>
                    ))}
                  </View>
                ))}
              </View>
            </ScrollView>

            {/* Alt şerit: yardım bağlantıları (küçük) + oturum aksiyonu */}
            <View style={{ alignItems: "center", borderTopColor: colors.line, borderTopWidth: 1, flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 12, paddingVertical: 10 }}>
              <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 2, minWidth: 0 }}>
                {help.map((item) => (
                  <AccountMenuRow key={item.label} href={item.href} onPress={() => setOpen(false)}>
                    <View style={{ alignItems: "center", flexDirection: "row", gap: 5 }}>
                      <MaterialCommunityIcons name={item.icon} size={14} color={colors.muted} />
                      <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>{translateCopy(item.label, language)}</Text>
                    </View>
                  </AccountMenuRow>
                ))}
              </View>
              {isAuthenticated ? (
                <Pressable onPress={() => void handleSignOut()} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.accentSoft : colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, paddingHorizontal: 14, paddingVertical: 8 })}>
                  <MaterialCommunityIcons name="logout" size={16} color={colors.accent} />
                  <Text style={{ color: colors.accent, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Çıkış Yap", language)}</Text>
                </Pressable>
              ) : (
                <Link href="/auth" asChild>
                  <Pressable onPress={() => setOpen(false)} style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 999, flexDirection: "row", gap: 6, paddingHorizontal: 16, paddingVertical: 9 }}>
                    <MaterialCommunityIcons name="login" size={16} color="#FFFFFF" />
                    <Text style={{ color: "#FFFFFF", fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Giriş / Kayıt ol", language)}</Text>
                  </Pressable>
                </Link>
              )}
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}
