import { useRef, useState } from "react";
import { Modal, Platform, Pressable, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors } from "@/components/colors";
import { MaterialCommunityIcons } from "@/components/icons";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { showToast } from "@/lib/toast";
import type { Message } from "@/lib/types";

/**
 * Sohbetlerin ortak mesaj parçaları — ÜÇ arayüz de kullanır (app/chat/[id].tsx telefon web,
 * app/(tabs)/messages.tsx masaüstü, components/mobile/messages.tsx uygulama). Davranışı burada değiştir.
 *  - Yanıtla (alıntı baloncuğu + yazı kutusu üstü şerit)
 *  - Kopyala
 *  - Geri al (yalnız kendi mesajın, 15 dk; sunucu da aynı sınırı uygular: unsend_message)
 */
export const UNSEND_WINDOW_MS = 15 * 60 * 1000;

/** createdAt yerel "YYYY-MM-DD HH:MM:SS" (msgStamp) — doğrudan parçalanır (ISO değil). */
function stampMs(createdAt: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(createdAt);
  if (!m) return NaN;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)).getTime();
}

export function canUnsend(message: Message, meId: string) {
  if (message.senderId !== meId || message.deletedAt) return false;
  if (message.status === "failed") return true;
  const t = stampMs(message.createdAt);
  return Number.isFinite(t) && Date.now() - t < UNSEND_WINDOW_MS;
}

/** Alıntıda / listede gösterilecek kısa metin. */
export function messageSnippet(message: Message | undefined, language: "tr" | "en") {
  if (!message) return translateCopy("Mesaj bulunamadı", language);
  if (message.deletedAt) return translateCopy("Bu mesaj geri alındı", language);
  if (message.body?.trim()) return message.body.trim().replace(/\s+/g, " ");
  if (message.attachmentType === "file") return `📎 ${message.attachmentName ?? translateCopy("Dosya", language)}`;
  if (message.attachmentUrl) return `📷 ${translateCopy("Fotoğraf", language)}`;
  return "";
}

export async function copyMessage(message: Message, language: "tr" | "en") {
  const text = message.body?.trim() || message.attachmentUrl || "";
  if (!text) return;
  try {
    await Clipboard.setStringAsync(text);
    showToast(translateCopy("Mesaj kopyalandı", language));
  } catch {
    showToast(translateCopy("Kopyalanamadı", language));
  }
}

/** Baloncuk içindeki yanıt alıntısı. */
export function ReplyQuote({ replied, mine, authorName, onPress }: { replied: Message | undefined; mine: boolean; authorName: string; onPress?: () => void }) {
  const { language } = useLanguage();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${translateCopy("Yanıtlanan mesaj", language)}: ${messageSnippet(replied, language)}`}
      onPress={onPress}
      disabled={!onPress}
      style={{ backgroundColor: mine ? "rgba(255,255,255,0.16)" : colors.surfaceAlt, borderLeftColor: mine ? "#FFFFFF" : colors.primary, borderLeftWidth: 3, borderRadius: 8, marginBottom: 5, paddingHorizontal: 8, paddingVertical: 5 }}
    >
      <Text numberOfLines={1} style={{ color: mine ? "#FFFFFF" : colors.primaryDark, fontSize: 11.5, fontWeight: "800" }}>{authorName}</Text>
      <Text numberOfLines={2} style={{ color: mine ? "#E3ECF9" : colors.muted, fontSize: 12, fontStyle: replied?.deletedAt ? "italic" : "normal", lineHeight: 16 }}>{messageSnippet(replied, language)}</Text>
    </Pressable>
  );
}

/** Geri alınmış mesajın baloncuk gövdesi. */
export function UnsentBody({ mine }: { mine: boolean }) {
  const { language } = useLanguage();
  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 5 }}>
      <MaterialCommunityIcons name="cancel" size={14} color={mine ? "#DCE7F7" : colors.muted} />
      <Text style={{ color: mine ? "#DCE7F7" : colors.muted, fontSize: 13, fontStyle: "italic" }}>
        {translateCopy(mine ? "Bu mesajı geri aldın" : "Bu mesaj geri alındı", language)}
      </Text>
    </View>
  );
}

/** Yazı kutusunun üstünde "… yanıtlanıyor" şeridi. */
export function ReplyComposerBar({ replied, authorName, onCancel }: { replied: Message; authorName: string; onCancel: () => void }) {
  const { language } = useLanguage();
  return (
    <View testID="reply-bar" style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderLeftColor: colors.primary, borderLeftWidth: 3, borderRadius: 10, flexDirection: "row", gap: 8, paddingHorizontal: 10, paddingVertical: 7 }}>
      <MaterialCommunityIcons name="reply" size={18} color={colors.primaryDark} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "800" }}>{`${translateCopy("Yanıtlanıyor", language)} · ${authorName}`}</Text>
        <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 12.5 }}>{messageSnippet(replied, language)}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Yanıtı iptal et", language)} hitSlop={10} onPress={onCancel} style={{ alignItems: "center", height: 32, justifyContent: "center", width: 32 }}>
        <MaterialCommunityIcons name="close" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

type ActionProps = {
  message: Message | null;
  meId: string;
  onClose: () => void;
  onReply: (message: Message) => void;
  onUnsend: (message: Message) => void;
};

/**
 * Dokunmatik ekranlarda mesaja UZUN BASINCA açılan alttan sayfa. "Geri al" onayı aynı sayfada
 * ikinci adımdır (iOS'ta kapanan Modal'ın üstüne Alert açmak yutuluyordu — ayrı pencere yok).
 */
export function MessageActionSheet({ message, meId, onClose, onReply, onUnsend }: ActionProps) {
  const { language } = useLanguage();
  const insets = useSafeAreaInsets();
  const [confirm, setConfirm] = useState(false);
  const close = () => { setConfirm(false); onClose(); };
  const unsendable = message ? canUnsend(message, meId) : false;
  const copyable = Boolean(message && !message.deletedAt && (message.body?.trim() || message.attachmentUrl));
  const rows: Array<{ key: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; danger?: boolean; run: () => void }> = [];
  if (message && !message.deletedAt && message.status !== "failed") rows.push({ key: "reply", icon: "reply", label: translateCopy("Yanıtla", language), run: () => { onReply(message); close(); } });
  if (message && copyable) rows.push({ key: "copy", icon: "content-copy", label: translateCopy("Kopyala", language), run: () => { void copyMessage(message, language); close(); } });
  if (message && unsendable) rows.push({ key: "unsend", icon: "undo-variant", label: translateCopy(confirm ? "Evet, herkesten geri al" : "Geri al", language), danger: true, run: () => { if (!confirm) { setConfirm(true); return; } onUnsend(message); close(); } });
  return (
    <Modal visible={Boolean(message)} transparent animationType="fade" onRequestClose={close}>
      <Pressable accessibilityLabel={translateCopy("Kapat", language)} onPress={close} style={{ backgroundColor: "rgba(10,17,25,0.45)", flex: 1, justifyContent: "flex-end" }}>
        <Pressable onPress={() => undefined} style={{ alignSelf: "center", backgroundColor: colors.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, maxWidth: 560, paddingBottom: Math.max(14, insets.bottom), paddingTop: 8, width: "100%" }}>
          <View style={{ alignSelf: "center", backgroundColor: colors.line, borderRadius: 3, height: 5, marginBottom: 8, width: 40 }} />
          {message ? (
            <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 12.5, paddingHorizontal: 18, paddingBottom: 6 }}>{messageSnippet(message, language)}</Text>
          ) : null}
          {confirm ? (
            <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "700", lineHeight: 17, paddingBottom: 4, paddingHorizontal: 18 }}>{translateCopy("Mesaj iki taraftan da kalkar; yerinde “geri alındı” yazar.", language)}</Text>
          ) : null}
          {rows.length === 0 ? (
            <Text style={{ color: colors.muted, fontSize: 13, padding: 18 }}>{translateCopy("Bu mesaj için işlem yok.", language)}</Text>
          ) : rows.map((row) => (
            <Pressable key={row.key} accessibilityRole="button" accessibilityLabel={row.label} onPress={row.run} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.surfaceAlt : "transparent", flexDirection: "row", gap: 14, minHeight: 52, paddingHorizontal: 18 })}>
              <MaterialCommunityIcons name={row.icon} size={21} color={row.danger ? colors.accent : colors.primaryDark} />
              <Text style={{ color: row.danger ? colors.accent : colors.ink, fontSize: 15, fontWeight: "700" }}>{row.label}</Text>
            </Pressable>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/**
 * Masaüstü: baloncuğun üstüne gelince yanında beliren küçük eylem düğmeleri (yanıtla · kopyala · geri al).
 * Dokunmatik ekranda gösterilmez; orada uzun basma sayfası var.
 */
export function HoverMessageActions({ message, meId, visible, onReply, onUnsend }: { message: Message; meId: string; visible: boolean; onReply: (m: Message) => void; onUnsend: (m: Message) => void }) {
  const { language } = useLanguage();
  const [confirm, setConfirm] = useState(false);
  if (Platform.OS !== "web" || message.deletedAt) return null;
  const btn = (icon: keyof typeof MaterialCommunityIcons.glyphMap, label: string, run: () => void, danger = false) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={run} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderColor: danger && confirm ? colors.accent : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 4, height: 28, justifyContent: "center", minWidth: 28, paddingHorizontal: danger && confirm ? 9 : 0 })}>
      <MaterialCommunityIcons name={icon} size={15} color={danger ? colors.accent : colors.muted} />
      {danger && confirm ? <Text style={{ color: colors.accent, fontSize: 11, fontWeight: "800" }}>{translateCopy("Geri al?", language)}</Text> : null}
    </Pressable>
  );
  return (
    <View testID="hover-actions" style={{ alignSelf: "center", flexDirection: "row", gap: 4, opacity: visible ? 1 : 0, pointerEvents: visible ? "auto" : "none" }}>
      {message.status !== "failed" ? btn("reply", translateCopy("Yanıtla", language), () => onReply(message)) : null}
      {message.body?.trim() ? btn("content-copy", translateCopy("Kopyala", language), () => void copyMessage(message, language)) : null}
      {canUnsend(message, meId) ? btn("undo-variant", translateCopy("Geri al", language), () => { if (!confirm) { setConfirm(true); setTimeout(() => setConfirm(false), 4000); return; } setConfirm(false); onUnsend(message); }, true) : null}
    </View>
  );
}

/**
 * Gelen kutusunda sohbet satırına UZUN BASINCA: sabitle · okundu say · sessize al · arşivle.
 * Tercihler sunucuda (conversation_prefs) — web, telefon web'i ve uygulama aynısını görür.
 */
export function ConversationActionSheet({ title, pinned, muted, archived, hasUnread, onClose, onPin, onMute, onArchive, onMarkRead }: {
  title: string | null;
  pinned: boolean;
  muted: boolean;
  archived: boolean;
  hasUnread: boolean;
  onClose: () => void;
  onPin: () => void;
  onMute: () => void;
  onArchive: () => void;
  onMarkRead: () => void;
}) {
  const { language } = useLanguage();
  const insets = useSafeAreaInsets();
  const rows: Array<{ key: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; run: () => void }> = [
    { key: "pin", icon: pinned ? "pin-off-outline" : "pin-outline", label: translateCopy(pinned ? "Sabitlemeyi kaldır" : "Sohbeti sabitle", language), run: onPin },
    ...(hasUnread ? [{ key: "read", icon: "email-open-outline" as const, label: translateCopy("Okundu olarak işaretle", language), run: onMarkRead }] : []),
    { key: "mute", icon: muted ? "bell-ring-outline" : "bell-off-outline", label: translateCopy(muted ? "Sesi aç" : "Sessize al", language), run: onMute },
    { key: "archive", icon: archived ? "inbox-arrow-down-outline" : "archive-outline", label: translateCopy(archived ? "Arşivden çıkar" : "Sohbeti arşivle", language), run: onArchive }
  ];
  return (
    <Modal visible={title !== null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel={translateCopy("Kapat", language)} onPress={onClose} style={{ backgroundColor: "rgba(10,17,25,0.45)", flex: 1, justifyContent: "flex-end" }}>
        <Pressable onPress={() => undefined} style={{ alignSelf: "center", backgroundColor: colors.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, maxWidth: 560, paddingBottom: Math.max(14, insets.bottom), paddingTop: 8, width: "100%" }}>
          <View style={{ alignSelf: "center", backgroundColor: colors.line, borderRadius: 3, height: 5, marginBottom: 8, width: 40 }} />
          <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 14, fontWeight: "800", paddingBottom: 6, paddingHorizontal: 18 }}>{title}</Text>
          {rows.map((row) => (
            <Pressable key={row.key} accessibilityRole="button" accessibilityLabel={row.label} onPress={() => { row.run(); onClose(); }} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.surfaceAlt : "transparent", flexDirection: "row", gap: 14, minHeight: 52, paddingHorizontal: 18 })}>
              <MaterialCommunityIcons name={row.icon} size={21} color={colors.primaryDark} />
              <Text style={{ color: colors.ink, fontSize: 15, fontWeight: "700" }}>{row.label}</Text>
            </Pressable>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** Gelen kutusu satırında ad yanındaki küçük durum simgeleri (sabit · sessiz). */
export function ConversationFlags({ pinned, muted }: { pinned: boolean; muted: boolean }) {
  const { language } = useLanguage();
  if (!pinned && !muted) return null;
  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 3 }}>
      {muted ? <MaterialCommunityIcons name="bell-off-outline" size={13} color={colors.muted} accessibilityLabel={translateCopy("Sessizde", language)} /> : null}
      {pinned ? <MaterialCommunityIcons name="pin" size={13} color={colors.primaryDark} accessibilityLabel={translateCopy("Sabitlendi", language)} /> : null}
    </View>
  );
}

/** Sabitlenenler üstte (kendi aralarında mevcut sıra korunur). */
export function pinnedFirst<T extends { id: string }>(items: T[], pinned: Record<string, boolean>): T[] {
  return [...items.filter((c) => pinned[c.id]), ...items.filter((c) => !pinned[c.id])];
}

/** Ek kaynağı seçimi: galeri (çoklu) · kamera · PDF belge. */
export function AttachSheet({ visible, showCamera = true, onClose, onPick }: { visible: boolean; showCamera?: boolean; onClose: () => void; onPick: (source: "library" | "camera" | "document") => void }) {
  const { language } = useLanguage();
  const insets = useSafeAreaInsets();
  const rows: Array<{ key: "library" | "camera" | "document"; icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; sub: string }> = [
    { key: "library", icon: "image-multiple-outline", label: translateCopy("Galeriden fotoğraf", language), sub: translateCopy("En çok 5 fotoğraf seçebilirsin", language) },
    ...(showCamera ? [{ key: "camera" as const, icon: "camera-outline" as const, label: translateCopy("Fotoğraf çek", language), sub: translateCopy("Ürünün şu anki hâlini gönder", language) }] : []),
    { key: "document", icon: "file-pdf-box", label: translateCopy("Belge (PDF)", language), sub: translateCopy("Fatura, garanti belgesi… en fazla 10 MB", language) }
  ];
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel={translateCopy("Kapat", language)} onPress={onClose} style={{ backgroundColor: "rgba(10,17,25,0.45)", flex: 1, justifyContent: "flex-end" }}>
        <Pressable onPress={() => undefined} style={{ alignSelf: "center", backgroundColor: colors.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, maxWidth: 560, paddingBottom: Math.max(14, insets.bottom), paddingTop: 8, width: "100%" }}>
          <View style={{ alignSelf: "center", backgroundColor: colors.line, borderRadius: 3, height: 5, marginBottom: 8, width: 40 }} />
          <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "800", paddingBottom: 4, paddingHorizontal: 18 }}>{translateCopy("Ek gönder", language)}</Text>
          {rows.map((row) => (
            <Pressable key={row.key} testID={`attach-${row.key}`} accessibilityRole="button" accessibilityLabel={row.label} onPress={() => { onClose(); setTimeout(() => onPick(row.key), Platform.OS === "ios" ? 450 : 60); }} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.surfaceAlt : "transparent", flexDirection: "row", gap: 14, minHeight: 58, paddingHorizontal: 18 })}>
              <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 12, height: 40, justifyContent: "center", width: 40 }}>
                <MaterialCommunityIcons name={row.icon} size={22} color={colors.primaryDark} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: colors.ink, fontSize: 15, fontWeight: "700" }}>{row.label}</Text>
                <Text style={{ color: colors.muted, fontSize: 12 }}>{row.sub}</Text>
              </View>
            </Pressable>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** "Okunmamış mesajlar" ayracı — sohbet açıldığında ilk okunmamış mesajın üstünde. */
export function UnreadDivider() {
  const { language } = useLanguage();
  return (
    <View testID="unread-divider" style={{ alignItems: "center", flexDirection: "row", gap: 8, marginVertical: 8 }}>
      <View style={{ backgroundColor: colors.primary, flex: 1, height: 1, opacity: 0.4 }} />
      <Text style={{ color: colors.primaryDark, fontSize: 11.5, fontWeight: "800" }}>{translateCopy("Okunmamış mesajlar", language)}</Text>
      <View style={{ backgroundColor: colors.primary, flex: 1, height: 1, opacity: 0.4 }} />
    </View>
  );
}

/**
 * Sohbet açıldığı andaki ilk okunmamış mesajın kimliği. Okundu işaretlenince kaybolmasın diye sohbet başına
 * BİR KEZ yakalanır (sohbet değişince sıfırlanır).
 */
export function useUnreadMarker(conversationId: string | undefined, messages: Message[], meId: string): string | undefined {
  const ref = useRef<{ cid?: string; id?: string; done: boolean }>({ done: false });
  if (ref.current.cid !== conversationId) ref.current = { cid: conversationId, done: false };
  if (!ref.current.done && messages.length) {
    ref.current.done = true;
    ref.current.id = messages.find((m) => m.receiverId === meId && !m.read)?.id;
  }
  return ref.current.id;
}
