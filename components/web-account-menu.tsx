import { AppStoreMenuRow } from "@/components/app-store-link";
import { useState } from "react";
import { Link, type Href } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { MaterialCommunityIcons as Icon } from "@/components/icons";
import { colors } from "@/components/colors";
import { useStore } from "@/lib/use-store";
import { translateCopy, useLanguage } from "@/lib/i18n";

import { headingLevel } from "@/lib/heading";
type Item = { label: string; href: Href; icon: keyof typeof Icon.glyphMap };
const discover: Item[] = [
  { label: "İlanları keşfet", href: "/explore", icon: "magnify" },
  { label: "Ortak satış fırsatları", href: "/partner", icon: "handshake-outline" },
  { label: "Tüm kategoriler", href: "/kategoriler", icon: "view-grid-outline" },
  { label: "İlan haritası", href: "/harita" as Href, icon: "map-marker-radius-outline" },
  { label: "Nasıl çalışır?", href: "/nasil-calisir", icon: "help-circle-outline" },
];
// Uygulamadaki yan menüyle (components/mobile/drawer.tsx) aynı hedefler — web-mobilde eksik kalmasın.
const account: Item[] = [
  { label: "İlanlarım", href: "/seller", icon: "format-list-bulleted" },
  { label: "Mağazam", href: "/store/me" as Href, icon: "storefront-outline" },
  { label: "Mesajlarım", href: "/messages", icon: "message-outline" },
  { label: "Bildirimlerim", href: "/notifications", icon: "bell-outline" },
  { label: "Tekliflerim", href: "/offers", icon: "tag-outline" },
  { label: "Ortaklıklarım", href: { pathname: "/partner", params: { tab: "active" } } as Href, icon: "account-group-outline" },
  { label: "Kazançlarım", href: "/earnings", icon: "cash-multiple" },
];
const favoritesGroup: Item[] = [
  { label: "Favori ilanlarım", href: "/favorites", icon: "heart-outline" },
  { label: "Favori aramalarım", href: "/mobile-tools?mode=saved-searches" as Href, icon: "bookmark-outline" },
  { label: "Favori satıcılarım", href: "/following", icon: "storefront-check-outline" },
  { label: "Son gezdiğim ilanlar", href: "/mobile-tools?mode=recent" as Href, icon: "clock-outline" },
  { label: "Fiyat takibi", href: "/mobile-tools?mode=price-watch" as Href, icon: "tag-arrow-down-outline" },
  { label: "İlan karşılaştırma", href: "/mobile-tools?mode=compare" as Href, icon: "compare" },
  { label: "Arama geçmişim", href: "/mobile-tools?mode=searches" as Href, icon: "history" },
];
const help: Item[] = [
  { label: "Yardım merkezi", href: "/sss", icon: "lifebuoy" },
  { label: "Destek taleplerim", href: "/support", icon: "headset" },
  { label: "Şikâyetlerim", href: "/reports", icon: "flag-outline" },
  { label: "Güvenli alışveriş rehberi", href: "/guvenli-alisveris" as Href, icon: "shield-check-outline" },
  { label: "İletişim", href: "/iletisim", icon: "email-outline" },
  { label: "Hakkımızda", href: "/hakkimizda", icon: "information-outline" },
  { label: "Sözleşmeler ve gizlilik", href: "/legal", icon: "file-document-outline" },
  { label: "Gizlilik ve KVKK", href: "/kvkk", icon: "shield-outline" },
];
const more: Item[] = [
  { label: "Profilim", href: "/profile", icon: "account-outline" },
  { label: "Profili düzenle", href: "/profile-edit", icon: "account-edit-outline" },
  { label: "Hesap ayarları", href: "/account-settings", icon: "cog-outline" },
  { label: "Hesap güvenliği", href: "/account-security", icon: "shield-lock-outline" },
  { label: "Bildirim ayarları", href: "/notification-settings" as Href, icon: "bell-cog-outline" },
  { label: "Engellediğim kullanıcılar", href: "/engellenenler" as Href, icon: "account-cancel-outline" },
  { label: "Güven merkezi", href: "/trust", icon: "shield-check" },
  { label: "Kurumsal hesap bilgileri", href: "/kurumsal-bilgiler" as Href, icon: "domain" },
  { label: "Hesap silme", href: "/hesap-silme" as Href, icon: "account-remove-outline" },
];

/** Shared mobile-browser navigation: category browsing has its own destination. */
export function WebAccountMenu({ onNavigate }: { onNavigate?: () => void }) {
  const { isAuthenticated, currentUser } = useStore();
  // "/store/me" yer tutucusu → kullanıcının kendi mağazası.
  const resolve = (href: Href): Href => (href === "/store/me" ? ({ pathname: "/store/[id]", params: { id: currentUser.id } } as unknown as Href) : href);
  const { language } = useLanguage();
  const [helpOpen, setHelpOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const tr = (text: string) => translateCopy(text, language);
  function item(item: Item) {
    return <Link key={item.label} href={resolve(item.href)} asChild><Pressable onPress={onNavigate} accessibilityRole="link" accessibilityLabel={tr(item.label)} style={{ minHeight: 49, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 1, borderBottomColor: colors.line, paddingHorizontal: 12, paddingVertical: 10 }}>
      <Icon name={item.icon} size={21} color={colors.primaryDark}/>
      <Text style={{ flex: 1, minWidth: 0, color: colors.ink, fontSize: 14, fontWeight: "600" }}>{tr(item.label)}</Text>
      <Icon name="chevron-right" size={18} color={colors.muted}/>
    </Pressable></Link>;
  }
  return <View testID="web-account-menu" style={{ padding: 16, gap: 18, width: "100%", maxWidth: 640, alignSelf: "center" }}>
    <View style={{ backgroundColor: colors.primarySoft, borderRadius: 16, padding: 16, gap: 10 }}>
      <Text accessibilityRole="header" {...headingLevel(2)} numberOfLines={2} style={{ fontSize: 20, fontWeight: "800", color: colors.ink }}>{isAuthenticated ? currentUser.name : tr("OrtakSat’a hoş geldin")}</Text>
      <Text style={{ fontSize: 13, lineHeight: 20, color: colors.muted }}>{tr("İlan ver, satış ortağı bul veya alıcı yönlendirerek komisyon kazan.")}</Text>
      {!isAuthenticated ? <View style={{ flexDirection: "row", gap: 8 }}>{[{ label: "Giriş yap", href: "/auth" }, { label: "Kayıt ol", href: "/auth?mode=register" }].map((entry, index) => <Link key={entry.label} href={entry.href as Href} asChild><Pressable onPress={onNavigate} style={{ flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: colors.primary, backgroundColor: index ? colors.surface : colors.primary }}><Text style={{ color: index ? colors.primaryDark : "#FFFFFF", fontWeight: "700", fontSize: 14 }}>{tr(entry.label)}</Text></Pressable></Link>)}</View> : null}
      <AppStoreMenuRow />
    </View>
    <View><Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700", marginBottom: 7 }}>{tr("KEŞFET VE KAZAN")}</Text>{discover.map(item)}</View>
    {isAuthenticated ? <View><Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700", marginBottom: 7 }}>{tr("HESABIM")}</Text>{account.map(item)}{["admin", "super_admin", "moderator"].includes(currentUser.role ?? "") ? item({ label: "Yönetim paneli", href: "/admin", icon: "shield-crown-outline" }) : null}</View> : null}
    {isAuthenticated ? <View><Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700", marginBottom: 7 }}>{tr("FAVORİLER VE TAKİP")}</Text>{favoritesGroup.map(item)}</View> : null}
    {isAuthenticated ? <View><Pressable accessibilityRole="button" accessibilityLabel={tr("Ayarlar ve hesap")} accessibilityState={{ expanded: moreOpen }} onPress={() => setMoreOpen(value => !value)} style={{ minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Text style={{ color: colors.ink, fontSize: 14, fontWeight: "700" }}>{tr("Ayarlar ve hesap")}</Text><Icon name={moreOpen ? "chevron-up" : "chevron-down"} size={20} color={colors.muted}/></Pressable>{moreOpen ? more.map(item) : null}</View> : null}
    <View><Pressable accessibilityRole="button" accessibilityLabel={tr("Yardım ve bilgi")} accessibilityState={{ expanded: helpOpen }} onPress={() => setHelpOpen(value => !value)} style={{ minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Text style={{ color: colors.ink, fontSize: 14, fontWeight: "700" }}>{tr("Yardım ve bilgi")}</Text><Icon name={helpOpen ? "chevron-up" : "chevron-down"} size={20} color={colors.muted}/></Pressable>{helpOpen ? help.map(item) : null}</View>
  </View>;
}
