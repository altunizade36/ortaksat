import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, Text, TextInput, View } from "react-native";

import { colors } from "@/components/colors";
import { MaterialCommunityIcons } from "@/components/icons";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { displayListingTitle } from "@/lib/listing-title";
import { showToast } from "@/lib/toast";
import type { Listing } from "@/lib/types";
import { useStore } from "@/lib/use-store";

// Öneri emojili koleksiyon şablonları (yeni koleksiyon oluştururken tek dokunuş).
const COLLECTION_SUGGESTIONS = ["🚗 Araçlar", "🏠 Emlak", "📱 Elektronik", "🐎 Hayvanlar", "🛋️ Ev & Yaşam", "🎯 Fırsatlar"];

/** Kullanıcının favori koleksiyon adları (boş hariç, ilk görülme sırasıyla). */
export function useFavoriteCollections() {
  const { currentUser, favorites } = useStore();
  const mine = favorites.filter((f) => f.userId === currentUser.id);
  const byListing = new Map(mine.map((f) => [f.listingId, f.collection]));
  const names = Array.from(new Set(mine.map((f) => f.collection).filter((c): c is string => Boolean(c))));
  const counts = new Map<string, number>();
  mine.forEach((f) => { if (f.collection) counts.set(f.collection, (counts.get(f.collection) ?? 0) + 1); });
  return { names, counts, collectionOf: (listingId: string) => byListing.get(listingId) };
}

/**
 * Koleksiyona ekle / taşı penceresi — tek ilan (kart klasör düğmesi) veya toplu seçim için.
 * Web + web-mobil + uygulama ortak. Klavye açıkken gönder düğmesi görünür kalsın diye
 * pencere kendi KeyboardAvoidingView'ını taşır (Modal ebeveynin KAV'ını miras almaz).
 */
export function FavoriteCollectionModal({ targets, onClose }: { targets: Listing[]; onClose: () => void }) {
  const { language } = useLanguage();
  const { setFavoriteCollection } = useStore();
  const { names, collectionOf } = useFavoriteCollections();
  const [newCol, setNewCol] = useState("");
  const visible = targets.length > 0;
  useEffect(() => { if (visible) setNewCol(""); }, [visible]);
  const single = targets.length === 1 ? targets[0] : undefined;
  const current = single ? collectionOf(single.id) : undefined;
  const anyInCollection = targets.some((t) => Boolean(collectionOf(t.id)));
  const assign = (name: string | null) => {
    targets.forEach((t) => setFavoriteCollection(t.id, name));
    if (targets.length > 1) showToast(name ? `${targets.length} ${translateCopy("ilan koleksiyona taşındı", language)}: ${name}` : `${targets.length} ${translateCopy("ilan koleksiyondan çıkarıldı", language)}`);
    onClose();
  };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <Pressable onPress={onClose} style={{ alignItems: "center", backgroundColor: "rgba(16,24,40,0.5)", flex: 1, justifyContent: "center", padding: 20 }}>
          <Pressable onPress={() => { /* iç dokunuş arka planı kapatmasın */ }} style={{ backgroundColor: colors.surface, borderRadius: 18, gap: 12, maxWidth: 380, padding: 18, width: "100%" }}>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 9 }}>
              <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 10, height: 36, justifyContent: "center", width: 36 }}>
                <MaterialCommunityIcons name="folder-plus-outline" size={19} color={colors.primaryDark} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: colors.ink, fontSize: 15.5, fontWeight: "900" }}>{translateCopy(targets.length > 1 ? "Koleksiyona taşı" : "Koleksiyona ekle", language)}</Text>
                <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>{single ? displayListingTitle(single.title) : `${targets.length} ${translateCopy("ilan seçildi", language)}`}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Kapat", language)} onPress={onClose} hitSlop={8}>
                <MaterialCommunityIcons name="close" size={20} color={colors.muted} />
              </Pressable>
            </View>
            {names.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "800" }}>{translateCopy("Mevcut koleksiyonlar", language)}</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {names.map((c) => {
                    const on = current === c;
                    return (
                      <Pressable key={c} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => assign(c)} style={{ alignItems: "center", backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 11, paddingVertical: 7 }}>
                        {on ? <MaterialCommunityIcons name="check" size={13} color="#FFFFFF" /> : null}
                        <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12.5, fontWeight: "800" }}>{c}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
            <View style={{ gap: 6 }}>
              <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "800" }}>{translateCopy("Yeni koleksiyon", language)}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {COLLECTION_SUGGESTIONS.filter((s) => !names.includes(s)).map((s) => (
                  <Pressable key={s} onPress={() => setNewCol(s)} style={{ backgroundColor: newCol === s ? colors.primarySoft : colors.surfaceAlt, borderColor: newCol === s ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 6 }}>
                    <Text style={{ color: colors.ink, fontSize: 12, fontWeight: "700" }}>{s}</Text>
                  </Pressable>
                ))}
              </View>
              <TextInput value={newCol} onChangeText={setNewCol} placeholder={translateCopy("ör. 🚗 Satılacak Araçlar", language)} placeholderTextColor={colors.subtle} maxLength={40} returnKeyType="done" onSubmitEditing={() => { if (newCol.trim()) assign(newCol.trim()); }} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 11, borderWidth: 1, color: colors.ink, fontSize: 16, minHeight: 46, paddingHorizontal: 12 }} />
            </View>
            <Pressable disabled={!newCol.trim()} accessibilityRole="button" accessibilityState={{ disabled: !newCol.trim() }} onPress={() => { if (newCol.trim()) assign(newCol.trim()); }} style={{ alignItems: "center", backgroundColor: newCol.trim() ? colors.primary : colors.line, borderRadius: 11, flexDirection: "row", gap: 7, justifyContent: "center", paddingVertical: 12 }}>
              <MaterialCommunityIcons name="folder-plus" size={17} color="#FFFFFF" />
              <Text style={{ color: "#FFFFFF", fontSize: 13.5, fontWeight: "900" }}>{translateCopy("Oluştur ve ekle", language)}</Text>
            </Pressable>
            {anyInCollection ? (
              <Pressable accessibilityRole="button" onPress={() => assign(null)} style={{ alignItems: "center", paddingVertical: 4 }}>
                <Text style={{ color: colors.accent, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Koleksiyondan çıkar", language)}</Text>
              </Pressable>
            ) : null}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Koleksiyonu yeniden adlandır / sil (favoriler silinmez, yalnız klasör kalkar).
 * Koleksiyon yalnız favori satırlarındaki bir etikettir → işlem, o etiketi taşıyan her favoride yapılır.
 */
export function CollectionManageModal({ name, listingIds, onClose, onRenamed }: { name: string | null; listingIds: string[]; onClose: () => void; onRenamed: (next: string | null) => void }) {
  const { language } = useLanguage();
  const { setFavoriteCollection } = useStore();
  const [value, setValue] = useState(name ?? "");
  useEffect(() => { setValue(name ?? ""); }, [name]);
  const apply = (next: string | null) => {
    listingIds.forEach((id) => setFavoriteCollection(id, next));
    showToast(translateCopy(next ? "Koleksiyon yeniden adlandırıldı" : "Koleksiyon silindi; ilanlar favorilerinde kaldı", language));
    onRenamed(next);
    onClose();
  };
  const trimmed = value.trim();
  return (
    <Modal visible={name !== null} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <Pressable onPress={onClose} style={{ alignItems: "center", backgroundColor: "rgba(16,24,40,0.5)", flex: 1, justifyContent: "center", padding: 20 }}>
          <Pressable onPress={() => {}} style={{ backgroundColor: colors.surface, borderRadius: 18, gap: 12, maxWidth: 380, padding: 18, width: "100%" }}>
            <Text style={{ color: colors.ink, fontSize: 15.5, fontWeight: "900" }}>{translateCopy("Koleksiyonu düzenle", language)}</Text>
            <Text style={{ color: colors.muted, fontSize: 12.5, lineHeight: 18 }}>{listingIds.length} {translateCopy("ilan bu koleksiyonda. Silersen ilanlar favorilerinde kalır, yalnız klasör kalkar.", language)}</Text>
            <TextInput value={value} onChangeText={setValue} maxLength={40} placeholder={translateCopy("Koleksiyon adı", language)} placeholderTextColor={colors.subtle} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 11, borderWidth: 1, color: colors.ink, fontSize: 16, minHeight: 46, paddingHorizontal: 12 }} />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Pressable accessibilityRole="button" onPress={() => apply(null)} style={{ alignItems: "center", borderColor: colors.accent, borderRadius: 11, borderWidth: 1, flex: 1, justifyContent: "center", paddingVertical: 11 }}>
                <Text style={{ color: colors.accent, fontSize: 13, fontWeight: "900" }}>{translateCopy("Koleksiyonu sil", language)}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={!trimmed || trimmed === name} onPress={() => apply(trimmed)} style={{ alignItems: "center", backgroundColor: trimmed && trimmed !== name ? colors.primary : colors.line, borderRadius: 11, flex: 1, justifyContent: "center", paddingVertical: 11 }}>
                <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "900" }}>{translateCopy("Kaydet", language)}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
