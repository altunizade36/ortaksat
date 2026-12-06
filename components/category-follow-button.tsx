import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { colors } from "@/components/colors";
import { MaterialCommunityIcons } from "@/components/icons";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useSavedSearches } from "@/lib/saved-searches";
import { useStore } from "@/lib/use-store";

/**
 * Kategoriyi takip et: yalnız kategori filtresi olan bir kayıtlı arama açar/kapatır. Sunucu (notify_saved_search_new_listing)
 * bu kategoriye yeni ilan yayınlanınca bildirim gönderir — kayıtlı aramanın aynı altyapısı, ayrı tablo yok.
 * `path` düğüm adresleri (kökten yaprağa); sunucu son öğeyi ilanın attributes._path'inde arar.
 * Takip durumu yalnız mount'tan sonra gösterilir: kayıtlar tarayıcı deposundan gelir, statik HTML'de yoktur (#418).
 */
export function CategoryFollowButton({ path, label }: { path: string[]; label: string }) {
  const { language } = useLanguage();
  const { isAuthenticated } = useStore();
  const saved = useSavedSearches();
  const [mounted, setMounted] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { setMounted(true); return () => { if (timer.current) clearTimeout(timer.current); }; }, []);

  const cat = path.join(">");
  const existing = mounted ? saved.items.find((s) => !s.q && s.f?.cat === cat && Object.keys(s.f).length === 1) : undefined;
  const following = !!existing;

  const flash = (text: string) => {
    setNote(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(null), 6000);
  };
  const toggle = () => {
    if (existing) {
      saved.remove(existing.id);
      flash(translateCopy("Takip bırakıldı.", language));
      return;
    }
    saved.add("", { cat });
    flash(isAuthenticated
      ? translateCopy("Takip ediliyor. Bu kategoride yeni ilan çıkınca bildirim göndereceğiz.", language)
      : translateCopy("Bu cihazda kaydedildi. Bildirim almak için giriş yap.", language));
  };

  return (
    <View style={{ alignItems: "flex-start", gap: 4 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: following }}
        accessibilityLabel={following ? `${translateCopy(label, language)}: ${translateCopy("takibi bırak", language)}` : `${translateCopy(label, language)}: ${translateCopy("yeni ilanları takip et", language)}`}
        onPress={toggle}
        style={({ pressed }) => ({
          alignItems: "center",
          backgroundColor: following ? colors.primarySoft : colors.surface,
          borderColor: following ? colors.primary : colors.line,
          borderRadius: 999,
          borderWidth: 1,
          flexDirection: "row",
          gap: 6,
          minHeight: 36,
          opacity: pressed ? 0.75 : 1,
          paddingHorizontal: 13
        })}
      >
        <MaterialCommunityIcons name={following ? "bell-check-outline" : "bell-plus-outline"} size={16} color={colors.primaryDark} />
        <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>
          {translateCopy(following ? "Takip ediliyor" : "Yeni ilanları takip et", language)}
        </Text>
      </Pressable>
      {note ? <Text accessibilityRole="alert" style={{ color: colors.muted, fontSize: 12, fontWeight: "600" }}>{note}</Text> : null}
    </View>
  );
}
