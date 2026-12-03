import { useCallback, useRef, useState } from "react";
import { Modal, Platform, Pressable, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors } from "@/components/colors";
import { MaterialCommunityIcons } from "@/components/icons";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { showToast } from "@/lib/toast";
import type { Message } from "@/lib/types";
import { EmojiPickerPanel, EmojiPickerSheet } from "@/components/emoji-picker";
import { pushRecentEmoji } from "@/lib/emoji";
import { REACTION_EMOJIS, type Reaction } from "@/lib/use-message-reactions";

/** Hızlı tepki satırı: 6 sabit + seçilmiş özel emoji varsa sonuncunun yerine o (WhatsApp gibi). */
function quickReactions(myReaction?: string): string[] {
  const base: string[] = [...REACTION_EMOJIS];
  return myReaction && !base.includes(myReaction) ? [...base.slice(0, 5), myReaction] : base;
}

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
  onEdit?: (message: Message) => void;
  onReact?: (message: Message, emoji: string) => void;
  myReaction?: string;
};

/** Düzenlenebilir mi: kendi, geri alınmamış, metinli, 15 dk içinde, sunucuya ulaşmış. */
export function canEdit(message: Message, meId: string) {
  return canUnsend(message, meId) && message.status !== "failed" && Boolean(message.body?.trim());
}

/**
 * Dokunmatik ekranlarda mesaja UZUN BASINCA açılan alttan sayfa. "Geri al" onayı aynı sayfada
 * ikinci adımdır (iOS'ta kapanan Modal'ın üstüne Alert açmak yutuluyordu — ayrı pencere yok).
 */
export function MessageActionSheet({ message, meId, onClose, onReply, onUnsend, onEdit, onReact, myReaction }: ActionProps) {
  const { language } = useLanguage();
  const insets = useSafeAreaInsets();
  const [confirm, setConfirm] = useState(false);
  const [more, setMore] = useState(false);
  const close = () => { setConfirm(false); setMore(false); onClose(); };
  const unsendable = message ? canUnsend(message, meId) : false;
  const copyable = Boolean(message && !message.deletedAt && (message.body?.trim() || message.attachmentUrl));
  const rows: Array<{ key: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; danger?: boolean; run: () => void }> = [];
  if (message && !message.deletedAt && message.status !== "failed") rows.push({ key: "reply", icon: "reply", label: translateCopy("Yanıtla", language), run: () => { onReply(message); close(); } });
  if (message && onEdit && canEdit(message, meId)) rows.push({ key: "edit", icon: "pencil-outline", label: translateCopy("Düzenle", language), run: () => { onEdit(message); close(); } });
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
          {message && onReact && !message.deletedAt && message.status !== "failed" && more ? (
            <View style={{ paddingHorizontal: 14 }}>
              <EmojiPickerPanel selected={myReaction} height={280} onPick={(e) => { onReact(message, e); close(); }} />
            </View>
          ) : null}
          {message && onReact && !message.deletedAt && message.status !== "failed" && !more ? (
            <View testID="reaction-picker" style={{ flexDirection: "row", justifyContent: "space-around", paddingBottom: 6, paddingHorizontal: 8 }}>
              {quickReactions(myReaction).map((e) => (
                <Pressable key={e} accessibilityRole="button" accessibilityLabel={`${translateCopy("Tepki ver", language)} ${e}`} accessibilityState={{ selected: myReaction === e }} onPress={() => { pushRecentEmoji(e); onReact(message, e); close(); }} style={({ pressed }) => ({ alignItems: "center", backgroundColor: myReaction === e ? colors.primarySoft : pressed ? colors.surfaceAlt : "transparent", borderRadius: 999, height: 44, justifyContent: "center", width: 44 })}>
                  <Text style={{ fontSize: 25 }}>{e}</Text>
                </Pressable>
              ))}
              <Pressable testID="reaction-more" accessibilityRole="button" accessibilityLabel={translateCopy("Tüm emojiler", language)} onPress={() => setMore(true)} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.line : colors.surfaceAlt, borderRadius: 999, height: 44, justifyContent: "center", width: 44 })}>
                <MaterialCommunityIcons name="plus" size={22} color={colors.primaryDark} />
              </Pressable>
            </View>
          ) : null}
          {confirm ? (
            <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "700", lineHeight: 17, paddingBottom: 4, paddingHorizontal: 18 }}>{translateCopy("Mesaj iki taraftan da kalkar; yerinde “geri alındı” yazar.", language)}</Text>
          ) : null}
          {more || !message ? null : rows.length === 0 ? (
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
export function HoverMessageActions({ message, meId, visible, onReply, onUnsend, onEdit, onReact, myReaction }: { message: Message; meId: string; visible: boolean; onReply: (m: Message) => void; onUnsend: (m: Message) => void; onEdit?: (m: Message) => void; onReact?: (m: Message, emoji: string) => void; myReaction?: string }) {
  const { language } = useLanguage();
  const [confirm, setConfirm] = useState(false);
  const [picker, setPicker] = useState(false);
  const [full, setFull] = useState(false);
  if (Platform.OS !== "web" || message.deletedAt) return null;
  const btn = (icon: keyof typeof MaterialCommunityIcons.glyphMap, label: string, run: () => void, danger = false) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={run} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderColor: danger && confirm ? colors.accent : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 4, height: 28, justifyContent: "center", minWidth: 28, paddingHorizontal: danger && confirm ? 9 : 0 })}>
      <MaterialCommunityIcons name={icon} size={15} color={danger ? colors.accent : colors.muted} />
      {danger && confirm ? <Text style={{ color: colors.accent, fontSize: 11, fontWeight: "800" }}>{translateCopy("Geri al?", language)}</Text> : null}
    </Pressable>
  );
  return (
    <View testID="hover-actions" style={{ alignItems: "center", alignSelf: "center", flexDirection: "row", gap: 4, opacity: visible || picker || full ? 1 : 0, pointerEvents: visible || picker || full ? "auto" : "none" }}>
      {picker && onReact ? (
        <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 2, paddingHorizontal: 4 }}>
          {quickReactions(myReaction).map((e) => (
            <Pressable key={e} accessibilityRole="button" accessibilityLabel={`${translateCopy("Tepki ver", language)} ${e}`} onPress={() => { setPicker(false); pushRecentEmoji(e); onReact(message, e); }} style={({ pressed }) => ({ alignItems: "center", backgroundColor: myReaction === e ? colors.primarySoft : pressed ? colors.surfaceAlt : "transparent", borderRadius: 999, height: 30, justifyContent: "center", width: 30 })}>
              <Text style={{ fontSize: 17 }}>{e}</Text>
            </Pressable>
          ))}
          <Pressable testID="reaction-more" accessibilityRole="button" accessibilityLabel={translateCopy("Tüm emojiler", language)} onPress={() => { setPicker(false); setFull(true); }} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.line : colors.surfaceAlt, borderRadius: 999, height: 30, justifyContent: "center", width: 30 })}>
            <MaterialCommunityIcons name="plus" size={17} color={colors.primaryDark} />
          </Pressable>
        </View>
      ) : null}
      {onReact && full ? <EmojiPickerSheet visible title={translateCopy("Tepki ver", language)} selected={myReaction} onClose={() => setFull(false)} onPick={(e) => onReact(message, e)} /> : null}
      {onReact && message.status !== "failed" ? btn("emoticon-happy-outline", translateCopy("Tepki ver", language), () => setPicker((v) => !v)) : null}
      {message.status !== "failed" ? btn("reply", translateCopy("Yanıtla", language), () => onReply(message)) : null}
      {onEdit && canEdit(message, meId) ? btn("pencil-outline", translateCopy("Düzenle", language), () => onEdit(message)) : null}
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

/** Baloncuk altındaki tepki çipleri (emoji + sayı); dokununca kendi tepkini ekler/kaldırır. */
export function ReactionChips({ reactions, meId, mine, onToggle }: { reactions: Reaction[] | undefined; meId: string; mine: boolean; onToggle: (emoji: string) => void }) {
  const { language } = useLanguage();
  if (!reactions?.length) return null;
  const counts = new Map<string, { n: number; me: boolean }>();
  for (const r of reactions) {
    const c = counts.get(r.emoji) ?? { n: 0, me: false };
    counts.set(r.emoji, { n: c.n + 1, me: c.me || r.userId === meId });
  }
  return (
    <View testID="reaction-chips" style={{ alignSelf: mine ? "flex-end" : "flex-start", flexDirection: "row", gap: 4, marginTop: -6, paddingHorizontal: 6 }}>
      {Array.from(counts.entries()).map(([emoji, c]) => (
        <Pressable key={emoji} accessibilityRole="button" accessibilityLabel={`${emoji} ${c.n}${c.me ? ` · ${translateCopy("kaldırmak için dokun", language)}` : ""}`} onPress={() => onToggle(emoji)} style={{ alignItems: "center", backgroundColor: c.me ? colors.primarySoft : colors.surface, borderColor: c.me ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 3, height: 24, paddingHorizontal: 7 }}>
          <Text style={{ fontSize: 13 }}>{emoji}</Text>
          {c.n > 1 ? <Text style={{ color: colors.ink, fontSize: 11, fontWeight: "800" }}>{c.n}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

/** Yazı kutusu üstünde "Mesaj düzenleniyor" şeridi. */
export function EditComposerBar({ original, onCancel }: { original: Message; onCancel: () => void }) {
  const { language } = useLanguage();
  return (
    <View testID="edit-bar" style={{ alignItems: "center", backgroundColor: colors.goldSoft ?? colors.surfaceAlt, borderLeftColor: colors.primary, borderLeftWidth: 3, borderRadius: 10, flexDirection: "row", gap: 8, paddingHorizontal: 10, paddingVertical: 7 }}>
      <MaterialCommunityIcons name="pencil-outline" size={18} color={colors.primaryDark} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "800" }}>{translateCopy("Mesaj düzenleniyor", language)}</Text>
        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12.5 }}>{messageSnippet(original, language)}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Düzenlemeyi iptal et", language)} hitSlop={10} onPress={onCancel} style={{ alignItems: "center", height: 32, justifyContent: "center", width: 32 }}>
        <MaterialCommunityIcons name="close" size={18} color={colors.muted} />
      </Pressable>
    </View>
  );
}

/** Saat yanında "düzenlendi" etiketi. */
export function EditedTag({ mine }: { mine: boolean }) {
  const { language } = useLanguage();
  return <Text style={{ color: mine ? "#DCE7F7" : colors.muted, fontSize: 10, fontStyle: "italic" }}>{translateCopy("düzenlendi", language)}</Text>;
}

/**
 * Yanıt alıntısına dokununca ORİJİNAL mesaja kaydır + kısa süre vurgula (WhatsApp gibi).
 * Web: satırın nativeID'si (msg-<id>) DOM'da bulunup ortalanır. Uygulama: satırın onLayout konumu ile scrollTo.
 * Not: uygulamada satır ScrollView'ın DOĞRUDAN çocuğu olmalı (onLayout y'si içeriğe göre ölçülür).
 */
export function useJumpToMessage(scrollRef: { current: { scrollTo: (o: { y: number; animated?: boolean }) => void } | null }) {
  const { language } = useLanguage();
  const ys = useRef(new Map<string, number>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const jump = useCallback((id: string | undefined) => {
    if (!id) return;
    let found = false;
    if (Platform.OS === "web" && typeof document !== "undefined") {
      const el = document.getElementById(`msg-${id}`);
      if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); found = true; }
    } else {
      const y = ys.current.get(id);
      if (y != null) { scrollRef.current?.scrollTo({ y: Math.max(0, y - 140), animated: true }); found = true; }
    }
    if (!found) { showToast(translateCopy("Bu mesaj daha eski geçmişte; yukarı kaydırıp yükleyebilirsin", language)); return; }
    setHighlightId(id);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setHighlightId(null), 1600);
  }, [language, scrollRef]);
  const onLayoutFor = useCallback((id: string) => (e: { nativeEvent: { layout: { y: number } } }) => { ys.current.set(id, e.nativeEvent.layout.y); }, []);
  return { jump, highlightId, onLayoutFor };
}

/** Vurgulanan (alıntıdan gidilen) mesaj satırının arka planı. */
export const JUMP_HIGHLIGHT_BG = "rgba(6,69,201,0.12)";
