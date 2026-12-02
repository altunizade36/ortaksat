import { useMemo, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors } from "@/components/colors";
import { MaterialCommunityIcons } from "@/components/icons";
import { EMOJI_CATEGORIES, firstEmoji, getRecentEmojis, pushRecentEmoji, splitEmojis } from "@/lib/emoji";
import { translateCopy, useLanguage } from "@/lib/i18n";

/**
 * Tam emoji seçici — tepkiler ve (bilgisayarda) yazı kutusu için.
 *  - "Klavyeden emoji yaz": telefonda emoji klavyesindeki HER emoji (ten rengi, bayrak, aile dahil) seçilir.
 *  - Son kullanılanlar + 9 kategori (~1200 emoji). Yalnız seçili kategori çizilir (hafif).
 * Sunucu da aynı kuralı uygular: harf/boşluk içeren "tepki" reddedilir (tepkiyle yazı yazılamaz).
 */
/** Windows bayrak emojisi çizemez (iki harf görünür) → orada seçiciden bayrakları gizle. */
const NO_FLAGS = Platform.OS === "web" && typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent || "");
const isFlag = (e: string) => { const c = e.codePointAt(0) ?? 0; return c >= 0x1f1e6 && c <= 0x1f1ff; };

const TAB_ICON: Record<string, string> = { recent: "🕘", smileys: "😀", gestures: "👍", hearts: "❤️", nature: "🐶", food: "🍔", activity: "⚽", travel: "🚗", objects: "💡", symbols: "🔣" };

export function EmojiPickerPanel({ onPick, selected, height = 250 }: { onPick: (emoji: string) => void; selected?: string; height?: number }) {
  const { language } = useLanguage();
  const recent = getRecentEmojis();
  const [tab, setTab] = useState(recent.length ? "recent" : "smileys");
  const [typed, setTyped] = useState("");
  const [typedError, setTypedError] = useState(false);
  const tabs = useMemo(() => [...(recent.length ? [{ key: "recent", label: "Son kullanılanlar" }] : []), ...EMOJI_CATEGORIES.map((c) => ({ key: c.key, label: c.label }))], [recent.length]);
  const list = useMemo(() => (tab === "recent" ? recent : splitEmojis(EMOJI_CATEGORIES.find((c) => c.key === tab)?.emojis ?? "")).filter((e) => !NO_FLAGS || !isFlag(e)), [tab, recent]);
  const pick = (e: string) => { pushRecentEmoji(e); onPick(e); };
  const onType = (text: string) => {
    if (!text) { setTyped(""); setTypedError(false); return; }
    const e = firstEmoji(text);
    if (e) { setTyped(""); setTypedError(false); pick(e); return; }
    setTyped(text);
    setTypedError(true);
  };
  return (
    <View testID="emoji-picker" style={{ gap: 8 }}>
      <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: typedError ? colors.accent : colors.line, borderRadius: 12, borderWidth: 1, flexDirection: "row", gap: 8, paddingHorizontal: 12 }}>
        <MaterialCommunityIcons name="keyboard-outline" size={18} color={colors.muted} />
        <TextInput
          testID="emoji-type-input"
          value={typed}
          onChangeText={onType}
          placeholder={translateCopy("Klavyeden herhangi bir emoji yaz", language)}
          placeholderTextColor={colors.muted}
          accessibilityLabel={translateCopy("Klavyeden emoji yaz", language)}
          autoCorrect={false}
          style={{ color: colors.ink, flex: 1, fontSize: 16, minHeight: 42, minWidth: 0, paddingVertical: 8 }}
        />
      </View>
      {typedError ? <Text style={{ color: colors.accent, fontSize: 12, fontWeight: "700" }}>{translateCopy("Yalnız emoji seçilebilir; harf ve yazı tepki olamaz.", language)}</Text> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 4 }} keyboardShouldPersistTaps="handled">
        {tabs.map((t) => {
          const on = t.key === tab;
          return (
            <Pressable key={t.key} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={translateCopy(t.label, language)} onPress={() => setTab(t.key)} style={{ alignItems: "center", backgroundColor: on ? colors.primarySoft : "transparent", borderBottomColor: on ? colors.primary : "transparent", borderBottomWidth: 2, borderRadius: 8, height: 36, justifyContent: "center", width: 40 }}>
              <Text style={{ fontSize: 19 }}>{TAB_ICON[t.key]}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "800" }}>{translateCopy(tabs.find((t) => t.key === tab)?.label ?? "", language)}</Text>
      <ScrollView style={{ height }} contentContainerStyle={{ flexDirection: "row", flexWrap: "wrap" }} keyboardShouldPersistTaps="handled">
        {list.map((e) => (
          <Pressable key={e} accessibilityRole="button" accessibilityLabel={`${translateCopy("Emoji", language)} ${e}`} accessibilityState={{ selected: selected === e }} onPress={() => pick(e)} style={({ pressed }) => ({ alignItems: "center", backgroundColor: selected === e ? colors.primarySoft : pressed ? colors.surfaceAlt : "transparent", borderRadius: 10, height: 44, justifyContent: "center", width: 44 })}>
            <Text style={{ fontSize: 25 }}>{e}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

/** Alttan açılan (bilgisayarda ortada) emoji penceresi. closeOnPick=false: yazı kutusuna art arda emoji eklemek için açık kalır. */
export function EmojiPickerSheet({ visible, title, selected, closeOnPick = true, onClose, onPick }: { visible: boolean; title?: string; selected?: string; closeOnPick?: boolean; onClose: () => void; onPick: (emoji: string) => void }) {
  const { language } = useLanguage();
  const insets = useSafeAreaInsets();
  const centered = Platform.OS === "web" && typeof window !== "undefined" && window.innerWidth >= 900;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel={translateCopy("Kapat", language)} onPress={onClose} style={{ alignItems: "center", backgroundColor: "rgba(10,17,25,0.45)", flex: 1, justifyContent: centered ? "center" : "flex-end", padding: centered ? 20 : 0 }}>
        <Pressable onPress={() => undefined} style={{ backgroundColor: colors.surface, borderRadius: centered ? 18 : 0, borderTopLeftRadius: 18, borderTopRightRadius: 18, gap: 8, maxWidth: centered ? 440 : 560, paddingBottom: Math.max(14, insets.bottom), paddingHorizontal: 14, paddingTop: 12, width: "100%" }}>
          <View style={{ alignItems: "center", flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ color: colors.ink, fontSize: 15, fontWeight: "800" }}>{title ?? translateCopy("Emoji seç", language)}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Kapat", language)} hitSlop={10} onPress={onClose} style={{ alignItems: "center", height: 32, justifyContent: "center", width: 32 }}>
              <MaterialCommunityIcons name="close" size={20} color={colors.muted} />
            </Pressable>
          </View>
          <EmojiPickerPanel selected={selected} onPick={(e) => { onPick(e); if (closeOnPick) onClose(); }} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}
