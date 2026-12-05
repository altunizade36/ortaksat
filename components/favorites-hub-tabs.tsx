import { useRouter } from "expo-router";
import { Pressable, Text, View, useWindowDimensions } from "react-native";

import { colors } from "@/components/colors";
import { MaterialCommunityIcons } from "@/components/icons";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useSavedSearches } from "@/lib/saved-searches";
import { useStore } from "@/lib/use-store";

// Favoriler merkezi (Sahibinden "Favorilerim" düzeni): Favori İlanlar · Favori Aramalar · Favori Satıcılar.
// Üç ekran ayrı rotalarda yaşar (/favorites, /mobile-tools?mode=saved-searches, /following); bu şerit
// üçünün de en üstünde aynı sırayla durur, sayılar gerçek veriden gelir.
export type FavoritesHubKey = "listings" | "searches" | "sellers";

const ROUTES: Record<FavoritesHubKey, string> = {
  listings: "/favorites",
  searches: "/mobile-tools?mode=saved-searches",
  sellers: "/following"
};

export function FavoritesHubTabs({ active }: { active: FavoritesHubKey }) {
  const router = useRouter();
  const { language } = useLanguage();
  const { currentUser, favorites, followedSellerIds, isAuthenticated } = useStore();
  const saved = useSavedSearches();
  const narrow = useWindowDimensions().width < 520;
  if (!isAuthenticated) return null;
  const tabs: Array<{ key: FavoritesHubKey; label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; count: number }> = [
    { key: "listings", label: narrow ? "İlanlar" : "Favori İlanlar", icon: "heart-outline", count: favorites.filter((f) => f.userId === currentUser.id).length },
    { key: "searches", label: narrow ? "Aramalar" : "Favori Aramalar", icon: "bookmark-outline", count: saved.items.length },
    { key: "sellers", label: narrow ? "Satıcılar" : "Favori Satıcılar", icon: "storefront-outline", count: followedSellerIds.length }
  ];
  return (
    <View accessibilityRole="tablist" testID="favorites-hub-tabs" style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 12, borderWidth: 1, flexDirection: "row", gap: 4, padding: 4 }}>
      {tabs.map((tab) => {
        const on = tab.key === active;
        return (
          <Pressable
            key={tab.key}
            testID={`favorites-hub-${tab.key}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            aria-selected={on}
            accessibilityLabel={`${translateCopy(tab.label, language)} (${tab.count})`}
            onPress={() => { if (!on) router.replace(ROUTES[tab.key] as never); }}
            style={({ pressed }) => ({ alignItems: "center", backgroundColor: on ? colors.surface : "transparent", borderColor: on ? colors.line : "transparent", borderRadius: 9, borderWidth: 1, flex: 1, flexDirection: "row", gap: 6, justifyContent: "center", minHeight: 40, minWidth: 0, opacity: pressed ? 0.75 : 1, paddingHorizontal: 6, paddingVertical: 7 })}
          >
            <MaterialCommunityIcons name={tab.icon} size={16} color={on ? colors.primary : colors.muted} />
            <Text numberOfLines={1} style={{ color: on ? colors.primaryDark : colors.muted, flexShrink: 1, fontSize: 12.5, fontWeight: on ? "900" : "700" }}>{translateCopy(tab.label, language)}</Text>
            <Text style={{ color: on ? colors.primaryDark : colors.subtle, fontSize: 11.5, fontWeight: "800" }}>{tab.count}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
