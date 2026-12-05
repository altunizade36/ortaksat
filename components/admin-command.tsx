import { MaterialCommunityIcons } from "@/components/icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Modal, Platform, Pressable, ScrollView, Text, TextInput, View, type TextInputInstance } from "react-native";

import { colors } from "@/components/colors";

/**
 * YÖNETİM HIZLI GEÇİŞ (Ctrl/⌘+K): bölüm, üye ve ilan arasında klavyeyle anında geçiş.
 * Sonuçlar çağıranın VERDİĞİ gerçek kayıtlardır (bu bileşen veri üretmez).
 */
export type CommandItem = { key: string; group: string; label: string; sub?: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; onSelect: () => void };

export function CommandPalette({ open, onClose, search }: { open: boolean; onClose: () => void; search: (q: string) => CommandItem[] }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<TextInputInstance>(null);
  const pop = useRef(new Animated.Value(0)).current;
  const items = useMemo(() => (open ? search(q.trim()) : []), [open, q, search]);

  useEffect(() => {
    if (!open) return;
    setQ(""); setActive(0);
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, friction: 8, tension: 120, useNativeDriver: Platform.OS !== "web" }).start();
    const t = setTimeout(() => inputRef.current?.focus(), 60);
    return () => clearTimeout(t);
  }, [open, pop]);
  useEffect(() => { setActive(0); }, [q]);

  const choose = (i: number) => {
    const it = items[i];
    if (!it) return;
    onClose();
    setTimeout(it.onSelect, 0);
  };

  let lastGroup = "";
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ alignItems: "center", backgroundColor: "rgba(15,23,42,0.42)", flex: 1, paddingHorizontal: 14, paddingTop: Platform.OS === "web" ? 90 : 60 }}>
        <Animated.View style={{ maxWidth: 620, opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) }, { translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }], width: "100%" }}>
          <Pressable onPress={() => {}} style={{ backgroundColor: colors.surface, borderRadius: 16, overflow: "hidden", shadowColor: "#0B1F4D", shadowOffset: { width: 0, height: 24 }, shadowOpacity: 0.22, shadowRadius: 48 }}>
            <View style={{ alignItems: "center", borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: "row", gap: 10, paddingHorizontal: 16 }}>
              <MaterialCommunityIcons name="magnify" size={20} color={colors.muted} />
              <TextInput
                ref={inputRef}
                value={q}
                onChangeText={setQ}
                placeholder="Bölüm, üye ya da ilan ara…"
                placeholderTextColor={colors.subtle}
                onSubmitEditing={() => choose(active)}
                onKeyPress={(e) => {
                  const k = e.nativeEvent.key;
                  if (k === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
                  if (k === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
                  if (k === "Escape") onClose();
                }}
                style={{ color: colors.ink, flex: 1, fontSize: 16, minHeight: 54, ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null) }}
              />
              {Platform.OS === "web" ? <Text style={{ backgroundColor: colors.surfaceAlt, borderRadius: 6, color: colors.muted, fontSize: 11, fontWeight: "800", overflow: "hidden", paddingHorizontal: 6, paddingVertical: 3 }}>Esc</Text> : null}
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 420 }} contentContainerStyle={{ paddingVertical: 6 }}>
              {items.length === 0 ? (
                <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600", paddingHorizontal: 18, paddingVertical: 22, textAlign: "center" }}>Sonuç yok</Text>
              ) : items.map((it, i) => {
                const head = it.group !== lastGroup ? it.group : null;
                lastGroup = it.group;
                const on = i === active;
                return (
                  <View key={it.key}>
                    {head ? <Text style={{ color: colors.subtle, fontSize: 10.5, fontWeight: "900", letterSpacing: 0.6, paddingBottom: 4, paddingHorizontal: 18, paddingTop: 10, textTransform: "uppercase" }}>{head}</Text> : null}
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => choose(i)}
                      {...({ onMouseEnter: () => setActive(i) } as object)}
                      style={{ alignItems: "center", backgroundColor: on ? colors.primarySoft : "transparent", borderRadius: 10, flexDirection: "row", gap: 12, marginHorizontal: 6, paddingHorizontal: 12, paddingVertical: 9 }}
                    >
                      <MaterialCommunityIcons name={it.icon} size={18} color={on ? colors.primary : "#5B6B82"} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13.5, fontWeight: "800" }}>{it.label}</Text>
                        {it.sub ? <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600" }}>{it.sub}</Text> : null}
                      </View>
                      {on ? <MaterialCommunityIcons name="keyboard-return" size={15} color={colors.primary} /> : null}
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
            {Platform.OS === "web" ? (
              <View style={{ borderTopColor: colors.line, borderTopWidth: 1, flexDirection: "row", gap: 14, paddingHorizontal: 16, paddingVertical: 9 }}>
                <Text style={{ color: colors.subtle, fontSize: 11, fontWeight: "700" }}>↑↓ seç</Text>
                <Text style={{ color: colors.subtle, fontSize: 11, fontWeight: "700" }}>Enter aç</Text>
                <Text style={{ color: colors.subtle, fontSize: 11, fontWeight: "700" }}>Ctrl+K her yerden açar</Text>
              </View>
            ) : null}
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

/** Web: Ctrl/⌘+K kısayolu. */
export function useCommandShortcut(onOpen: () => void) {
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) { e.preventDefault(); onOpen(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onOpen]);
}
