import { WebAccountMenu } from "@/components/web-account-menu";
import { CompactFooter } from "@/components/compact-footer";
import { MaterialCommunityIcons } from "@/components/icons";
import Constants from "expo-constants";
import { Link, type Href } from "expo-router";
import { useMemo, useState } from "react";
import { Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const APP_VERSION = Constants.expoConfig?.version ?? "1.0.0";

import { colors } from "@/components/colors";
import { PressLink } from "@/components/ui";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { WebContainer } from "@/components/web-container";
import { getCategoryIcon } from "@/lib/categories";
import { useIsWideWeb, useMounted } from "@/lib/layout";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { searchKey } from "@/lib/locale";
import { type CategoryNode } from "@/lib/category-tree";
import { useStore } from "@/lib/use-store";
import { isMobileApp } from "@/lib/mobile-app";

type MenuGroup = {
  title: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  tone?: "partner";
  children: Array<{ label: string; href?: Href }>;
};

// Ortak satış merkezi = uygulama-içi navigasyon (kategori değil), her zaman en üstte.
const partnerGroup: MenuGroup = {
  title: "Ortak Satış Merkezi",
  icon: "handshake-outline",
  tone: "partner",
  // Her ortak-satış etiketi AYRI, gerçek bir hedefe gider (eskiden 4'ü aynı /partner'a
  // düşüyordu; "Teklif gönder"/"Davet et kazan" var olmayan özellik vaat ediyordu).
  children: [
    { label: "Ortak satış ilanları", href: "/(tabs)/explore" },
    { label: "İlan haritası (illere göre)", href: "/harita" as unknown as Href },
    { label: "Fırsatları keşfet", href: { pathname: "/(tabs)/partner", params: { tab: "all" } } as unknown as Href },
    { label: "Ortaklık taleplerim", href: { pathname: "/(tabs)/partner", params: { tab: "pending" } } as unknown as Href },
    { label: "Aktif ortaklıklarım", href: { pathname: "/(tabs)/partner", params: { tab: "active" } } as unknown as Href },
    { label: "Paylaşım bağlantılarım", href: { pathname: "/(tabs)/partner", params: { tab: "links" } } as unknown as Href },
    { label: "Kazançlarım", href: "/earnings" },
    { label: "Satış takibi", href: "/(tabs)/seller" },
    { label: "Arkadaşını davet et", href: "/davet" as unknown as Href },
    { label: "Ortak satış eğitimleri", href: "/nasil-calisir" }
  ]
};

const landing = (slug: string): Href => ({ pathname: "/kategori/[slug]", params: { slug } }) as unknown as Href;

// menu = uygulama-içi navigasyon (SEO-kritik değil): mount-gate ile #418 önlenir.
// Kategori/blog SEO gereği gate'lenmez; menu içeriği zaten /kategori sayfalarında baked.
export default function MenuScreen() {
  const wide = useIsWideWeb();
  const mounted = useMounted();
  if (!mounted) return <ScreenSkeleton />;
  if (Platform.OS === "web" && !wide && !isMobileApp) return <ScrollView contentContainerStyle={{ flexGrow: 1, backgroundColor: colors.surface }}><WebAccountMenu /><CompactFooter /></ScrollView>;
  return <MenuScreenInner />;
}

function MenuScreenInner() {
  const { language } = useLanguage();
  const { categoryTree } = useStore();
  const [open, setOpen] = useState<string>("Ortak Satış Merkezi");
  const [query, setQuery] = useState("");
  const tokens = searchKey(query).split(" ").filter(Boolean);
  // Native'de bu sekmenin üst başlığı (mobil-web header'ı) gizlidir → üst güvenli alanı ekran kendisi bırakır.
  const insets = useSafeAreaInsets();

  // Menü kategorileri artık gerçek kategori ağacından türer; her satır
  // /kategori/[slug] landing sayfasına bağlanır (mobilde tüm ağaç gezilebilir + SEO).
  const groups: MenuGroup[] = useMemo(() => {
    const catGroups: MenuGroup[] = categoryTree.map((top: CategoryNode) => ({
      title: top.label,
      icon: getCategoryIcon(top.label),
      children: [
        { label: `Tüm ${top.label} ilanları`, href: landing(top.slug) },
        ...(top.children ?? []).map((c: CategoryNode) => ({ label: c.label, href: landing(c.slug) }))
      ]
    }));
    return [partnerGroup, ...(isMobileApp ? [{ title: "Hesap ve Yardım", icon: "account-cog-outline" as const, children: [{ label: "Hesap Ayarları", href: "/account-settings" as Href }, { label: "Hesap Güvenliği", href: "/account-security" as Href }, { label: "Bildirim Ayarları", href: "/notification-settings" as Href }, { label: "Kurumsal Hesap Bilgileri", href: "/kurumsal-bilgiler" as Href }, { label: "Yardım Merkezi", href: "/sss" as Href }, { label: "Destek Taleplerim", href: "/support" as Href }, { label: "Şikâyetlerim", href: "/reports" as Href }, { label: "Sözleşmeler ve Gizlilik", href: "/legal" as Href }, { label: "İletişim", href: "/iletisim" as Href }, { label: "Hakkımızda", href: "/hakkimizda" as Href }] }] : []), ...catGroups];
  }, [categoryTree]);

  const visibleGroups = useMemo(() => {
    if (tokens.length === 0) return groups;
    return groups
      .map((group) => {
        const groupText = `${group.title} ${translateCopy(group.title, language)}`;
        const groupMatch = tokens.every((token) => searchKey(groupText).includes(token));
        const children = group.children.filter((child) => tokens.every((token) => searchKey(`${group.title} ${child.label} ${translateCopy(group.title, language)} ${translateCopy(child.label, language)}`).includes(token)));
        return groupMatch ? group : { ...group, children };
      })
      .filter((group) => group.children.length > 0 || tokens.every((token) => searchKey(`${group.title} ${translateCopy(group.title, language)}`).includes(token)));
  }, [groups, language, tokens]);

  return (
    <ScrollView contentInsetAdjustmentBehavior={isMobileApp ? "never" : "automatic"} contentContainerStyle={{ flexGrow: 1, backgroundColor: colors.surface, gap: 8, padding: 12, paddingBottom: 0, paddingTop: isMobileApp ? insets.top + 12 : 12 }}>
      <WebContainer max={1280} padding={0} style={{ gap: 8 }}>
      <View style={{ gap: 8, marginBottom: 4 }}>
        <Text selectable style={{ color: colors.ink, fontSize: 20, fontWeight: "900" }}>
          {translateCopy("Kategoriler ve Ortak Satış", language)}
        </Text>
        <Text selectable style={{ color: colors.muted, fontSize: 13, fontWeight: "700", lineHeight: 18 }}>
          {translateCopy("Ürün bul, ortak satış merkeziyle kazanç ve başvurularına hızlı ulaş.", language)}
        </Text>
        <View
          style={{
            alignItems: "center",
            backgroundColor: colors.surface,
            borderColor: colors.line,
            borderRadius: 18,
            borderWidth: 1,
            flexDirection: "row",
            gap: 8,
            minHeight: 50,
            paddingHorizontal: 12
          }}
        >
          <MaterialCommunityIcons name="magnify" size={22} color={colors.primary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={translateCopy("Kategori, ürün veya ortak satış ara", language)}
            placeholderTextColor={colors.muted}
            returnKeyType="search"
            style={{ color: colors.ink, flex: 1, fontSize: 16, fontWeight: "700", minHeight: 48, minWidth: 0 }}
          />
          {query ? (
            <Pressable onPress={() => setQuery("")} hitSlop={10} accessibilityRole="button" accessibilityLabel={translateCopy("Aramayı temizle", language)}>
              <MaterialCommunityIcons name="close-circle" size={20} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {visibleGroups.length === 0 ? (
        <View style={{ alignItems: "center", gap: 8, padding: 28 }}>
          <MaterialCommunityIcons name="text-search" size={34} color={colors.primary} />
          <Text selectable style={{ color: colors.ink, fontSize: 17, fontWeight: "900", textAlign: "center" }}>
            {translateCopy("Sonuç bulunamadı", language)}
          </Text>
          <Text selectable style={{ color: colors.muted, fontSize: 13, fontWeight: "700", lineHeight: 19, textAlign: "center" }}>
            {translateCopy("Farklı bir kategori veya ürün adıyla tekrar ara.", language)}
          </Text>
        </View>
      ) : null}

      {visibleGroups.map((group) => (
        <AccordionCard key={group.title} expanded={open === group.title} group={group} language={language} onPress={() => setOpen(open === group.title ? "" : group.title)} />
      ))}

      {/* Uygulama sürümü — destek/güncelleme için. */}
      <View style={{ alignItems: "center", gap: 3, paddingBottom: 10, paddingTop: 14 }}>
        <Text style={{ color: colors.subtle, fontSize: 12, fontWeight: "800" }}>OrtakSat v{APP_VERSION}</Text>
        <Text style={{ color: colors.subtle, fontSize: 11, fontWeight: "600" }}>© 2026 OrtakSat · {translateCopy("Aracı platform", language)}</Text>
      </View>
      </WebContainer>
      <CompactFooter />
    </ScrollView>
  );
}

function AccordionCard({ expanded, group, language, onPress }: { expanded: boolean; group: MenuGroup; language: "tr" | "en"; onPress: () => void }) {
  const isPartner = group.tone === "partner";

  return (
    <View style={{ backgroundColor: colors.surface, borderColor: expanded ? colors.primary : colors.line, borderRadius: 14, borderWidth: expanded ? 1.5 : 1, overflow: "hidden" }}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={translateCopy(group.title, language)}
        accessibilityState={{ expanded }}
        style={({ pressed }) => ({
          alignItems: "center",
          backgroundColor: isPartner ? colors.primarySoft : colors.surface,
          flexDirection: "row",
          gap: 12,
          minHeight: 52,
          opacity: pressed ? 0.72 : 1,
          paddingHorizontal: 10,
          paddingVertical: 7
        })}
      >
        <View style={{ alignItems: "center", backgroundColor: isPartner ? colors.surface : colors.surfaceAlt, borderRadius: 11, height: 38, justifyContent: "center", width: 38 }}>
          <MaterialCommunityIcons name={group.icon} size={23} color={isPartner ? colors.primary : colors.primaryDark} />
        </View>
        <Text selectable numberOfLines={1} style={{ color: colors.ink, flex: 1, fontSize: 14, fontWeight: "800" }}>
          {translateCopy(group.title, language)}
        </Text>
        <MaterialCommunityIcons name={expanded ? "chevron-up" : "chevron-down"} size={23} color={colors.primaryDark} />
      </Pressable>
      {expanded ? (
        <View style={{ borderTopColor: colors.line, borderTopWidth: 1, paddingBottom: 6, paddingHorizontal: 10, paddingTop: 2 }}>
          {group.children.map((child) => (
            <SubItem key={child.label} item={child} language={language} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function SubItem({ item, language }: { item: { label: string; href?: Href }; language: "tr" | "en" }) {
  // KRİTİK: Link asChild + fonksiyon-style Pressable → web anchor'da flexDirection:"row" DÜŞER,
  // chevron etiketin ÜSTÜNE yığılırdı (bkz [[rnweb-aschild-funcstyle-trap]]). PressLink statik
  // stil + useState ile bunu çözer. Chevron SAĞA alındı (nav satırı standardı: "git →").
  const content = (
    <>
      <Text selectable numberOfLines={1} style={{ color: colors.ink, flex: 1, fontSize: 13, fontWeight: "700" }}>
        {translateCopy(item.label, language)}
      </Text>
      <MaterialCommunityIcons name="chevron-right" size={18} color={colors.primary} />
    </>
  );
  const rowStyle = { alignItems: "center", flexDirection: "row", gap: 8, minHeight: 40 } as const;

  if (!item.href) return <View style={rowStyle}>{content}</View>;

  return (
    <PressLink href={item.href} accessibilityLabel={translateCopy(item.label, language)} pressedOpacity={0.7} style={rowStyle}>
      {content}
    </PressLink>
  );
}
