import { conversationGroup, conversationPartnership, isEmptyThread, isPartnershipConversation } from "@/lib/inbox-model";
import { ConversationAgreementStrip } from "@/components/conversation-agreement-strip";
import { scanMessageRisk } from "@/lib/message-risk";
import { useSendBlockReason } from "@/lib/use-send-block-reason";
import { ConversationListingStrip } from "@/components/conversation-listing-strip";
import { ConversationOfferCard } from "@/components/conversation-offer-card";
import { ConversationListingActions } from "@/components/conversation-listing-actions";
import { ListingCommission } from "@/components/listing-commission";
import { Accordion } from "@/components/accordion";
import { CompactFooter } from "@/components/compact-footer";
import { displayListingTitle } from "@/lib/listing-title";
import { UserAvatar } from "@/components/user-avatar";
import { isMobileApp } from "@/lib/mobile-app";
import { listingPhotos } from "@/lib/mobile-listing";
import { MobileMessages } from "@/components/mobile/messages";
import { MaterialCommunityIcons } from "@/components/icons";
import * as ImagePicker from "expo-image-picker";
import { Link, useLocalSearchParams, type Href } from "expo-router";
import { chatStarters, takeChatDraft } from "@/lib/chat-starters";
import { bubbleRadius } from "@/lib/chat-bubble";

import { SafeRemoteImage } from "@/components/safe-remote-image";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, RefreshControl, ScrollView, Text, TextInput, View, type ScrollViewInstance } from "react-native";

import { Alert } from "@/lib/alert";

import { openUrlSafe } from "@/lib/link";

import { colors } from "@/components/colors";
import { AuthRequired } from "@/components/auth-gate";
import { EmptyState, PressLink } from "@/components/ui";
import { commissionAmount, localToday, moneyIn } from "@/lib/format";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useNativeRefresh } from "@/lib/use-native-refresh";
import { useForegroundRefresh } from "@/lib/use-foreground-refresh";
import { uploadMessageAttachment } from "@/lib/live-service";
import { fetchSellerPhone } from "@/lib/supabase-data";
import { showToast } from "@/lib/toast";
import { useTypingIndicator } from "@/lib/use-typing";
import { useContentWidth, useIsWideWeb, useMounted } from "@/lib/layout";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { searchKey, shortDate } from "@/lib/locale";
import { displayText } from "@/lib/text";
import type { Conversation, Lead, Message, Partnership } from "@/lib/types";
import { useInboxPrefs } from "@/lib/inbox-prefs";
import { useMessageReactions } from "@/lib/use-message-reactions";
import { EmojiPickerSheet } from "@/components/emoji-picker";
import { AttachSheet, ConversationActionSheet, ConversationFlags, EditComposerBar, EditedTag, HoverMessageActions, MessageActionSheet, ReactionChips, ReplyComposerBar, JUMP_HIGHLIGHT_BG, useJumpToMessage, ReplyQuote, UnreadDivider, UnsentBody, useUnreadMarker } from "@/components/message-parts";
import { MessageText } from "@/components/message-text";
import { getChatDraft, saveChatDraft, useChatDrafts } from "@/lib/chat-drafts";
import { usePeerPresence } from "@/lib/use-peer-presence";
import { useChatAttachments } from "@/lib/chat-attach";
import { useOlderMessages } from "@/lib/use-older-messages";
import { isComposerSendKey } from "@/lib/composer-keys";
import { usePairBlocked } from "@/lib/use-pair-blocked";
import { useScreenActive } from "@/lib/use-screen-active";
import { useStore } from "@/lib/use-store";
import { leadLabel } from "@/lib/lead-status";

type InboxFilter = "all" | "unread" | "action" | "sales" | "buyers" | "sellers" | "partner";

// Mesaj zaman damgasi "YYYY-MM-DD HH:MM" formatinda; sadece saati goster.
function msgTime(createdAt: string) {
  const m = /\d{2}:\d{2}/.exec(createdAt);
  return m ? m[0] : "";
}
type Lang = "tr" | "en";
const MONTHS_SHORT: Record<Lang, string[]> = {
  tr: ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
};
// Inbox listesi zaman damgasi: bugun -> saat, dun -> "Dun", daha eski -> gun+ay.
// (msgTime HEP HH:MM dondurdugu icin 3 gun onceki mesaj tarihsiz "14:30" gorunuyordu;
//  "|| shortDate" fallback'i asla tetiklenmiyordu.)
function inboxTime(createdAt: string, language: Lang) {
  const day = createdAt.slice(0, 10); // "YYYY-MM-DD"
  const today = localToday();
  if (day === today) return msgTime(createdAt) || shortDate(createdAt);
  const [ty, tm, td] = today.split("-").map(Number);
  const yd = new Date(ty, tm - 1, td - 1); // yerel; ay/yil devri güvenli
  const yStr = `${yd.getFullYear()}-${String(yd.getMonth() + 1).padStart(2, "0")}-${String(yd.getDate()).padStart(2, "0")}`;
  if (day === yStr) return language === "en" ? "Yesterday" : "Dün";
  const p = day.split("-");
  const month = MONTHS_SHORT[language][Number(p[1]) - 1];
  if (p.length !== 3 || !month) return shortDate(createdAt);
  // Geçen yıllardan kalan görüşmede yıl da görünsün ("12 Kas" bu yılla karışmasın).
  const year = p[0] !== today.slice(0, 4) ? ` ${p[0]}` : "";
  return language === "en" ? `${month} ${Number(p[2])}${year}` : `${p[2]} ${month}${year}`;
}
function messagePreview(m: Message | undefined, language: Lang): string {
  if (!m) return "";
  if (m.deletedAt) return translateCopy("Bu mesaj geri alındı", language);
  if (m.body) return m.body;
  if (m.attachmentType === "file") return `📎 ${m.attachmentName ?? translateCopy("Dosya", language)}`;
  if (m.attachmentUrl) return `📷 ${translateCopy("Görsel", language)}`;
  return "";
}
function msgDay(createdAt: string) {
  return createdAt.slice(0, 10);
}
function dayHeader(day: string, language: Lang) {
  const today = localToday();
  if (day === today) return language === "en" ? "Today" : "Bugün";
  // "YYYY-MM-DD" doğrudan ayrıştırılır: new Date("YYYY-MM-DD") UTC gece yarısıdır →
  // UTC'nin gerisindeki saat dilimlerinde başlık bir gün ÖNCEYİ gösterirdi.
  const [y, mo, d] = day.split("-").map(Number);
  const month = MONTHS_SHORT[language][mo - 1];
  if (!y || !d || !month) return day;
  return language === "en" ? `${month} ${d}, ${y}` : `${String(d).padStart(2, "0")} ${month} ${y}`;
}
const MONTHS_TR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
function longDateTr(value: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return `${String(d.getDate()).padStart(2, "0")} ${MONTHS_TR[d.getMonth()]} ${d.getFullYear()}`;
}

const sourceLabels: Record<Lead["source"], string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  web: "Web form",
  phone: "Telefon"
};

function MessagesScreenInner() {
  const { conversations, currentUser, findConversation, findListing, findUser, leads, markConversationRead, messages, partnerships, refreshUserData, sales, sendConversationMessage, retryMessage, unsendMessage, editMessage, isUserBlocked, blockUser, unblockUser, isSuspended, isFollowing, toggleFollow: toggleSellerFollow } = useStore();
  const { refreshing, onRefresh } = useNativeRefresh(refreshUserData);
  // Sekme ön plana dönünce mesajları tazele (WS askıdayken kaçan yanıtları getirir).
  useForegroundRefresh(refreshUserData);
  const { t, language } = useLanguage();
  const isWideWeb = useIsWideWeb();
  const contentWidth = useContentWidth();
  // Orta genişlikte (tablet/yatay telefon) 3. panel sohbeti sıkıştırır; ≥1040px'te göster.
  const roomForContextPanel = contentWidth >= 1200;
  const params = useLocalSearchParams<{ c?: string }>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [activeId, setActiveId] = useState<string | null>(params.c ?? null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [showDetails, setShowDetails] = useState(true);
  const [showTools, setShowTools] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [lightboxUri, setLightboxUri] = useState<string | null>(null);
  // Yıldız / takip / arşiv artık kullanıcıya göre kalıcı (web localStorage).
  const { starred, muted, archivedIds, toggleStar, toggleArchive, toggleMute } = useInboxPrefs(currentUser.id);
  const [showArchived, setShowArchived] = useState(false);
  // Yanıtlanan mesaj (sohbet değişince sıfırlanır), uzun basılan mesaj / sohbet satırı, üzerine gelinen baloncuk.
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [actionMsg, setActionMsg] = useState<Message | null>(null);
  const [rowMenu, setRowMenu] = useState<{ id: string; title: string } | null>(null);
  const [hoverMsgId, setHoverMsgId] = useState<string | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const attachments = useChatAttachments(currentUser.id);
  const savedDrafts = useChatDrafts(currentUser.id);
  const deskScrollRef = useRef<ScrollViewInstance>(null);
  // Yukarı kaydırıldıysa gelen mesaj/görsel zorla aşağı çekmesin (dibe yakınken in).
  const deskNearBottomRef = useRef(true);
  const sendingDraftRef = useRef(false); // çift-gönderim (hızlı Enter) koruması

  // Derin bağlantı (?c=<konuşma>): konuşmayı seç ve ARŞİVDEYSE arşiv görünümüne geç.
  // Eskiden tek bir ref-koruması vardı: arşiv listesi sonradan değişirse (tercihler geç
  // gelirse ya da arşiv başka sekmede değiştiyse) efekt yeniden çalışsa bile koruma
  // `setShowArchived`'ı engelliyor, arşivli konuşma gelen kutusu görünümünde aranıp
  // BULUNAMIYOR → orta panel boş kalıyordu. Artık seçim (kullanıcı+konuşma başına) BİR kez
  // yapılır; arşiv görünümü ise kullanıcı listeye kendisi dokunana kadar arşiv durumunu izler.
  const handledConversationParam = useRef<string | undefined>(undefined);
  const deepLinkPending = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!params.c) return;
    const key = `${currentUser.id}:${params.c}`;
    if (handledConversationParam.current !== key) {
      handledConversationParam.current = key;
      deepLinkPending.current = params.c;
      setActiveId(params.c);setQuery("");setFilter("all");
    }
    if (deepLinkPending.current === params.c) setShowArchived(archivedIds.includes(params.c));
  }, [params.c, archivedIds, currentUser.id]);
  // Kullanıcı listeyle kendisi etkileşince derin bağlantı izlemesi biter (arşivlediği açık
  // konuşma yüzünden görünüm kendiliğinden arşive zıplamasın).
  const releaseDeepLink = () => { deepLinkPending.current = undefined; };
  const clearSelection = () => { releaseDeepLink(); setActiveId(null); };
  const archiveToggle = (id: string) => { releaseDeepLink(); toggleArchive(id); };

  // PERF: memo'lu → composer/arama tuş vuruşlarında (draft/query) yeniden hesaplanmaz.
  // Yerel id sunucudaki mevcut konuşmaya eşlenmiş olabilir (store alias) → gerçek id ile ara.
  const resolvedActiveId = activeId ? findConversation(activeId)?.id ?? activeId : null;
  const threadsWithMessages = useMemo(() => new Set(messages.map((m) => m.conversationId)), [messages]);
  // Hiç mesaj yazılmamış konuşmalar listelenmez (seçili/derin-bağlantılı olan hariç) — bkz. isEmptyThread.
  const myConversations = useMemo(() => conversations
    .filter((conversation) => conversation.participantIds.includes(currentUser.id) && (conversation.id === resolvedActiveId || !isEmptyThread(conversation, threadsWithMessages.has(conversation.id))))
    .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt)), [conversations, currentUser.id, resolvedActiveId, threadsWithMessages]);

  // Ortaklık sohbetleri partnerships DURUMUNDAN türetilir (conversations.partner_id açılışta donuyor,
  // doğrulanmıyor): ilan sahibi olmayan katılımcının o ilanda aktif/bekleyen ortaklığı varsa.
  const partnerConversationIds = useMemo(() => new Set(myConversations.filter((conversation) => isPartnershipConversation(conversation, partnerships)).map((conversation) => conversation.id)), [myConversations, partnerships]);
  const unreadMessages = useMemo(() => messages.filter((item) => item.receiverId === currentUser.id && !item.read), [messages, currentUser.id]);
  const tokens = useMemo(() => searchKey(query).split(" ").filter(Boolean), [query]);

  // PERF: her konuşmanın context'i RENDER BAŞINA BİR KEZ hesaplanır (Map). Eskiden
  // buildConversationContext filter + sort (O(n log n)) + iki render map'inde DEFALARCA
  // yeniden kuruluyordu (her tuş vuruşunda ağır). Tek hesap → sort/filter/render Map'ten okur.
  const ctxById = useMemo(() => new Map(myConversations.map((conversation) => [conversation.id, buildConversationContext({ conversation, currentUserId: currentUser.id, findUser, leads, messages, partnerships, sales, t })])), [myConversations, messages, leads, partnerships, sales, currentUser.id, findUser, t]);

  const visibleConversations = useMemo(() => myConversations.filter((conversation) => {
    if (archivedIds.includes(conversation.id) !== showArchived) return false;
    const context = ctxById.get(conversation.id)!;
    const listing = findListing(conversation.listingId);
    const otherId = conversation.participantIds.find((id) => id !== currentUser.id);
    const otherUser = otherId ? findUser(otherId) : undefined;
    const conversationMessages = messages.filter((item) => item.conversationId === conversation.id);
    const unreadCount = conversationMessages.filter((item) => item.receiverId === currentUser.id && !item.read).length;
    if (filter === "unread" && unreadCount === 0) return false;
    if (filter === "action" && !context.needsAction) return false;
    if (filter === "sales" && partnerConversationIds.has(conversation.id)) return false;
    if (["buyers", "sellers", "partner"].includes(filter) && conversationGroup(conversation, currentUser.id, partnerships) !== filter) return false;
    if (tokens.length === 0) return true;

    const haystack = searchKey(
      [
        otherUser?.name,
        listing?.title,
        listing?.category,
        listing?.location,
        context.status,
        context.source,
        context.channel,
        ...conversationMessages.map((item) => item.body)
      ]
        .filter(Boolean)
        .join(" ")
    );
    return tokens.every((token) => haystack.includes(token));
  }).sort((a, b) => (starred[b.id] ? 1 : 0) - (starred[a.id] ? 1 : 0) || conversationPriority(b, currentUser.id, messages, ctxById.get(b.id)!) - conversationPriority(a, currentUser.id, messages, ctxById.get(a.id)!)), [myConversations, ctxById, messages, archivedIds, showArchived, filter, tokens, currentUser.id, findListing, findUser, partnerships, partnerConversationIds, starred]);
  const actionCount = myConversations.reduce((n, conversation) => n + (ctxById.get(conversation.id)!.needsAction ? 1 : 0), 0);

  // Keep the explicitly opened unread thread after its unread badge disappears.
  // Never fall through to the next unread thread and mark an entire inbox read.
  const selectedConversation = visibleConversations.find((c) => c.id === resolvedActiveId) ??
    (filter === "unread" && !query.trim() ? myConversations.find((c) => c.id === resolvedActiveId && archivedIds.includes(c.id) === showArchived) : undefined);
  useEffect(() => {
    if (isWideWeb && !activeId && filter === "all" && !query.trim() && !showArchived && myConversations[0]) setActiveId(myConversations[0].id);
  }, [isWideWeb, activeId, filter, query, showArchived, myConversations]);
  const selectedId = isWideWeb ? selectedConversation?.id : undefined;
  // Taslak sohbet başına kalıcı (lib/chat-drafts): sohbet değiştirip dönünce / sayfa yenilenince kaybolmaz.
  const draft = selectedId ? drafts[selectedId] ?? getChatDraft(currentUser.id, selectedId) : "";
  // YAZI KUTUSU BÜYÜMESİ (web): tarayıcıda çok satırlı kutu kendiliğinden uzamaz; iki satırdan uzun mesajda yalnız
  // son satır görünüyordu. İçerik yüksekliği ölçülür (44–120 px); kutu boşalınca (gönderim sonrası) tek satıra döner.
  const [composerHeight, setComposerHeight] = useState(44);
  useEffect(() => { if (!draft) setComposerHeight(44); }, [draft, selectedId]);
  // Bu sohbet için bekleyen taslak varsa (ör. "satışı bildir") yazı kutusuna konur — GÖNDERİLMEZ.
  useEffect(() => {
    if (!selectedId) return;
    const pending = takeChatDraft(selectedId);
    if (pending) setDrafts((previous) => (previous[selectedId] ? previous : { ...previous, [selectedId]: pending }));
  }, [selectedId]);
  const setDraft = (value: string | ((previous: string) => string)) => {
    if (!selectedId) return;
    setDrafts((previous) => {
      const next = typeof value === "function" ? value(previous[selectedId] ?? getChatDraft(currentUser.id, selectedId)) : value;
      saveChatDraft(currentUser.id, selectedId, next);
      return { ...previous, [selectedId]: next };
    });
  };
  const { otherTyping, notifyTyping } = useTypingIndicator(selectedId, currentUser.id);
  const selectedHasUnread = Boolean(selectedId && messages.some((message) => message.conversationId === selectedId && message.receiverId === currentUser.id && !message.read));
  // Yalnız ekran GERÇEKTEN görünürken okundu yaz: Mesajlar sekmesi başka sekmedeyken/tarayıcı
  // arka plandayken de mount'lu kalır; eskiden o sırada gelen mesajlar görülmeden okundu oluyordu.
  const screenActive = useScreenActive();
  useEffect(() => {
    if (screenActive && selectedId && selectedHasUnread) markConversationRead(selectedId);
  }, [screenActive, selectedId, selectedHasUnread, markConversationRead]);
  // Karşı taraf beni engellediyse (store bunu bilemez) composer yerine bant göster.
  const selectedOtherId = selectedConversation?.participantIds.find((id) => id !== currentUser.id);
  const selectedFailedCount = selectedId ? messages.reduce((n, m) => n + (m.conversationId === selectedId && m.status === "failed" ? 1 : 0), 0) : 0;
  const pairBlocked = usePairBlocked(selectedId ? currentUser.id : undefined, selectedOtherId, `${selectedId ?? ""}:${selectedFailedCount}:${selectedOtherId && isUserBlocked(selectedOtherId) ? 1 : 0}`);
  // Sunucunun gönderimi reddetme sebebi (askıdaki hesap / saatlik yeni sohbet sınırı) — iletisi AYNEN gösterilir.
  const sendBlockReason = useSendBlockReason({ meId: currentUser.id, conversationId: selectedId, sellerId: selectedConversation?.sellerId, failedCount: selectedFailedCount, suspended: isSuspended });
  useEffect(() => {
    deskNearBottomRef.current = true;
    deskScrollRef.current?.scrollToEnd({ animated: false });
    setReplyTo(null);
    setEditing(null);
  }, [selectedId]);

  // Seçili sohbetin sunucu geçmişi (hesap özeti yalnız son 1000 mesajı getirir → eski sohbet boş görünüyordu).
  const selectedMessages = useMemo(() => (selectedConversation ? messages.filter((m) => m.conversationId === selectedConversation.id) : []), [messages, selectedConversation]);
  const older = useOlderMessages(selectedConversation?.id, selectedMessages);
  const reactions = useMessageReactions(selectedConversation?.id, currentUser.id);
  const jumper = useJumpToMessage(deskScrollRef as never);
  const startEdit = (m: Message) => { setReplyTo(null); setEditing(m); setDraft(m.body); };
  const startReply = (m: Message) => { setEditing(null); setReplyTo(m); };
  const myReactionOf = (id: string) => reactions.byMessage.get(id)?.find((r) => r.userId === currentUser.id)?.emoji;
  const unreadMarkerId = useUnreadMarker(selectedConversation?.id, useMemo(() => selectedMessages.slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [selectedMessages]), currentUser.id);
  const presence = usePeerPresence(selectedOtherId);

  const rowMenuUnread = rowMenu ? messages.some((m) => m.conversationId === rowMenu.id && m.receiverId === currentUser.id && !m.read) : false;
  const conversationSheet = (
    <ConversationActionSheet
      title={rowMenu?.title ?? null}
      pinned={Boolean(rowMenu && starred[rowMenu.id])}
      muted={Boolean(rowMenu && muted[rowMenu.id])}
      archived={Boolean(rowMenu && archivedIds.includes(rowMenu.id))}
      hasUnread={rowMenuUnread}
      onClose={() => setRowMenu(null)}
      onPin={() => rowMenu && toggleStar(rowMenu.id)}
      onMute={() => { if (!rowMenu) return; const was = Boolean(muted[rowMenu.id]); toggleMute(rowMenu.id); showToast(translateCopy(was ? "Bildirimler açıldı" : "Sohbet sessize alındı — bildirim gelmeyecek", language)); }}
      onArchive={() => rowMenu && archiveToggle(rowMenu.id)}
      onMarkRead={() => rowMenu && markConversationRead(rowMenu.id)}
    />
  );

  if (isWideWeb) {
    const activeConversation = selectedConversation;
    const activeListing = activeConversation ? findListing(activeConversation.listingId) : undefined;
    const activeOtherId = activeConversation?.participantIds.find((id) => id !== currentUser.id);
    const activeClosed = activeConversation?.status !== "open";
    const activeBlocked = activeOtherId ? isUserBlocked(activeOtherId) : false; // masaüstünde de engelleme (mobil paritesi)
    const activeBlockedByOther = !activeBlocked && pairBlocked; // karşı taraf engellemiş
    const activeOther = activeOtherId ? findUser(activeOtherId) : undefined;
    // Eskiden yeniye sırala. `messages` dizisi yeni→eski tutulur (başa eklenir);
    // aynı zaman damgasında daha yüksek index = daha eski, o yüzden önce gelir.
    const msgIndex = new Map(messages.map((m, i) => [m.id, i]));
    const activeMessages = activeConversation
      ? messages.filter((m) => m.conversationId === activeConversation.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || ((msgIndex.get(b.id) ?? 0) - (msgIndex.get(a.id) ?? 0)))
      : [];
    const activeContext = activeConversation
      ? (ctxById.get(activeConversation.id) ?? buildConversationContext({ conversation: activeConversation, currentUserId: currentUser.id, findUser, leads, messages, partnerships, sales, t }))
      : undefined;

    const selectConversation = (id: string) => {
      releaseDeepLink();
      setActiveId(id);
      markConversationRead(id);
    };
    const sendDraft = () => {
      const text = draft.trim();
      // Askıdaki hesap: sebep composer üstündeki bantta duruyor; taslağı silme, boşuna deneme.
      if (!activeConversation || !text || sendingDraftRef.current || isSuspended) return;
      if (editing) {
        const target = editing;
        sendingDraftRef.current = true;
        void editMessage(target.id, text).then((ok) => { if (ok) { setEditing(null); setDraft(""); showToast(translateCopy("Mesaj düzenlendi", language)); } }).finally(() => { sendingDraftRef.current = false; });
        return;
      }
      sendingDraftRef.current = true;
      setDraft("");
      // Reddedilirse (hız-limiti/askı/kapalı/engel) metni GERİ YÜKLE — mobil sohbette olduğu gibi
      // sessiz kayıp yok (masaüstü regresyonuydu: dönüş değeri yok sayılıp taslak hep temizleniyordu).
      const ok = sendConversationMessage(activeConversation.id, text, undefined, replyTo ? { replyToId: replyTo.id } : undefined);
      if (!ok) setDraft(text);
      else setReplyTo(null);
      deskNearBottomRef.current = true;
      setTimeout(() => { sendingDraftRef.current = false; }, 250);
      // Snap: onContentSizeChange zaten anlık olarak sona kaydırır (çift/kaymalı jank yok).
    };
    const attachFrom = async (source: "library" | "camera" | "document") => {
      if (!activeConversation) return;
      const cid = activeConversation.id;
      const sent = await attachments.attach(source, draft.trim(), (att, caption) => sendConversationMessage(cid, caption, att, replyTo ? { replyToId: replyTo.id } : undefined));
      if (sent) { setDraft(""); setReplyTo(null); deskNearBottomRef.current = true; }
    };
    // Web: Enter gonderir, Shift+Enter yeni satir.
    // IME bileşimi sürerken Enter adayı onaylar (göndermez); dokunmatik klavyede Enter yeni satırdır.
    const onComposerKeyPress = (e: { nativeEvent: { key?: string; shiftKey?: boolean } }) => {
      if (!isComposerSendKey(e)) return;
      (e as unknown as { preventDefault?: () => void }).preventDefault?.();
      sendDraft();
    };
    const insertPriceOffer = () => {
      const base = activeListing ? moneyIn(activeListing.price, activeListing.currency) : "";
      setDraft((d) => (d.trim() ? d : `Fiyat teklifim: ${base ? base.replace(/[0-9.,]+/, "___") : "₺___"} — uygun olur mu?`));
    };

    const filters: Array<{ key: InboxFilter; label: string; count: number }> = [
      { key: "all", label: translateCopy("Tümü", language), count: myConversations.length },
      { key: "buyers", label: translateCopy("Alıcı", language), count: 0 },
      { key: "sellers", label: translateCopy("Satıcı", language), count: 0 },
      { key: "partner", label: translateCopy("Ortaklık", language), count: 0 }
    ];
    const activeIsPartner = Boolean(activeConversation && partnerConversationIds.has(activeConversation.id));
    // Sağdaki "İlan bilgileri" paneli orta genişlikte (ya da kapatılınca) YOK: Teklif ver / Ortak ol
    // eylemleri o panelde kaldığı için erişilemiyordu → panel görünmüyorken orta sütunda gösterilir.
    const detailsPanelVisible = roomForContextPanel && showDetails;
    const activePhotoCount = activeListing ? listingPhotos(activeListing).length : 0;
    const activeListingNo = activeListing ? activeListing.id.replace(/[^0-9]/g, "").slice(-10) || activeListing.id : "";
    const draftRisk = scanMessageRisk(draft);
    const estimatedCommission = activeListing ? commissionAmount(activeListing) : 0;
    const safeDealDraft = activeListing
      ? `Ödeme, teslimat ve komisyon koşullarını OrtakSat mesaj kaydında netleştirelim. İlan: ${displayListingTitle(activeListing.title)} - Fiyat: ${moneyIn(activeListing.price, activeListing.currency)}${estimatedCommission ? ` - Komisyon: ${moneyIn(estimatedCommission, activeListing.currency)}` : ""}.`
      : "Ödeme, teslimat ve komisyon koşullarını OrtakSat mesaj kaydında netleştirelim.";

    const respRate = activeOther?.responseRate ?? 0;
    return (
      <View testID="web-inbox" style={{ backgroundColor: colors.background, flex: 1, gap: 12, paddingHorizontal: 20, paddingVertical: 14, minHeight: 0 }}>
        {/* 3 panel */}
        <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 14, borderWidth: 1, flex: 1, flexDirection: "row", marginHorizontal: "auto", maxWidth: 1280, minHeight: 0, overflow: "hidden", width: "100%" }}>
          {/* SOL: liste */}
          <View style={{ borderRightColor: colors.line, borderRightWidth: 1, width: 280 }}>
            <View style={{ gap: 10, padding: 16 }}>

              <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}><Text style={{ color: colors.ink, fontSize: 18, fontWeight: "700", flex: 1 }}>{translateCopy("Mesajlarım", language)}</Text>{unreadMessages.length > 0 ? <Text style={{ backgroundColor: colors.primaryDark, color: "white", borderRadius: 12, paddingHorizontal: 7, paddingVertical: 3, fontSize: 11 }}>{unreadMessages.length}</Text> : null}<Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Okunmamış", language)} accessibilityState={{ selected: filter === "unread" }} onPress={() => { clearSelection();setFilter(filter === "unread" ? "all" : "unread"); }} style={{ height: 36, width: 32, alignItems: "center", justifyContent: "center" }}><MaterialCommunityIcons name="email-mark-as-unread" size={18} color={filter === "unread" ? colors.primaryDark : colors.muted}/></Pressable><Link href="/explore" asChild><Pressable accessibilityLabel={translateCopy("Yeni görüşme için ilan bul", language)} style={{ width: 32, height: 36, alignItems: "center", justifyContent: "center" }}><MaterialCommunityIcons name="plus" size={22} color={colors.primaryDark}/></Pressable></Link></View>
              <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 8, paddingHorizontal: 14 }}>
                <MaterialCommunityIcons name="magnify" size={18} color={colors.muted} />
                <TextInput value={query} onChangeText={setQuery} accessibilityLabel={translateCopy("Görüşmelerde ara", language)} placeholder={translateCopy("Görüşmelerde ara", language)} placeholderTextColor={colors.muted} style={{ color: colors.ink, flex: 1, fontSize: 13.5, minHeight: 40, paddingVertical: 6 }} />
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {filters.map((f) => {
                  const on = filter === f.key;
                  return (
                    <Pressable key={f.key} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={f.label} hitSlop={6} onPress={() => { clearSelection(); setFilter(f.key); }} style={{ alignItems: "center", backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 10, paddingVertical: 8 }}>
                      <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 11, fontWeight: "600" }}>{f.label}</Text>

                    </Pressable>
                  );
                })}
              </View>
            </View>
            <View style={{ backgroundColor: colors.line, height: 1 }} />
            <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingBottom: 8 }}>
              {visibleConversations.length === 0 ? (
                // Arama/filtre aktifken "Henüz konuşma yok" YANLIŞ olur (konuşma var, eşleşme yok).
                <View style={{ padding: 16 }}><EmptyState title={showArchived ? translateCopy("Arşiv boş", language) : myConversations.length > 0 && (filter !== "all" || query.trim()) ? t("noResults") : t("noConversation")} body={showArchived ? translateCopy("Arşivlenen görüşme yok.", language) : myConversations.length > 0 && (filter !== "all" || query.trim()) ? t("searchOrFilterAgain") : t("noConversationBody")} /></View>
              ) : null}
              {visibleConversations.map((conversation) => {
                const listing = findListing(conversation.listingId);
                const otherId = conversation.participantIds.find((id) => id !== currentUser.id);
                const otherUser = otherId ? findUser(otherId) : undefined;
                const convMessages = messages.filter((m) => m.conversationId === conversation.id).slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
                const last = convMessages[0];
                const unread = convMessages.filter((m) => m.receiverId === currentUser.id && !m.read).length;
                const on = activeConversation?.id === conversation.id;

                return (
                  <Pressable accessibilityRole="button" accessibilityLabel={`${translateCopy("Sohbet", language)}: ${otherUser?.name ?? t("user")}`} accessibilityState={{ selected: on }} key={conversation.id} dataSet={{ vrow: "1" }} onPress={() => selectConversation(conversation.id)} onLongPress={() => setRowMenu({ id: conversation.id, title: otherUser?.name ?? t("user") })} style={({ pressed }) => ({ backgroundColor: on ? colors.primarySoft : pressed ? colors.surfaceAlt : "transparent", borderLeftColor: on ? colors.primary : "transparent", borderLeftWidth: 3, flexDirection: "row", gap: 11, paddingHorizontal: 13, paddingVertical: 12 })}>
                    <UserAvatar uri={otherUser?.avatar} size={42} />
                    <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                      <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
                        <Text numberOfLines={1} style={{ color: colors.ink, flex: 1, fontSize: 13.5, fontWeight: "700" }}>{otherUser?.name ?? t("user")}</Text>
                        <ConversationFlags pinned={Boolean(starred[conversation.id])} muted={Boolean(muted[conversation.id])} />
                        <Text style={{ color: colors.subtle, fontSize: 10.5, fontWeight: "700" }}>{last ? inboxTime(last.createdAt, language) : ""}</Text>
                      </View>
                      <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11.5, fontWeight: "700" }}>{partnerConversationIds.has(conversation.id) ? translateCopy("Ortaklık · ", language) : ""}{listing ? displayListingTitle(listing.title) : t("listingConversation")}</Text>
                      <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
                        {savedDrafts[conversation.id] && !on ? <Text numberOfLines={1} style={{ color: colors.muted, flex: 1, fontSize: 12 }}><Text style={{ color: colors.accent, fontWeight: "800" }}>{translateCopy("Taslak: ", language)}</Text>{savedDrafts[conversation.id]}</Text> : <Text numberOfLines={1} style={{ color: unread ? colors.ink : colors.muted, flex: 1, fontSize: 12, fontWeight: unread ? "800" : "500" }}>{last ? `${last.senderId === currentUser.id ? translateCopy("Sen: ", language) : ""}${messagePreview(last, language)}` : t("conversationStarted")}</Text>}
                        {unread ? <View style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 999, height: 18, justifyContent: "center", minWidth: 18, paddingHorizontal: 5 }}><Text style={{ color: "#FFFFFF", fontSize: 10, fontWeight: "700" }}>{unread > 9 ? "9+" : unread}</Text></View> : null}
                      </View>

                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Arşivlenen konuşmaları göster", language)} onPress={() => { clearSelection(); setShowArchived((v) => !v); }} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderTopColor: colors.line, borderTopWidth: 1, flexDirection: "row", gap: 8, justifyContent: "center", paddingVertical: 13 })}>
              <MaterialCommunityIcons name={showArchived ? "inbox-arrow-down-outline" : "archive-outline"} size={17} color={colors.muted} />
              <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "800" }}>{showArchived ? translateCopy("Gelen kutusuna dön", language) : translateCopy("Arşivlenen konuşmaları göster", language)}</Text>
            </Pressable>
          </View>

          {/* ORTA: sohbet */}
          <View style={{ backgroundColor: colors.background, flex: 1, minWidth: 0 }}>
            {activeConversation && activeContext ? (
              <>
                <View style={{ alignItems: "center", backgroundColor: colors.surface, borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: "row", gap: 12, paddingHorizontal: 18, paddingVertical: 11 }}>
                  <UserAvatar uri={activeOther?.avatar} size={38} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
                      <Text numberOfLines={1} style={{ color: colors.ink, flexShrink: 1, fontSize: 14, fontWeight: "700" }}>{activeOther?.name ?? t("user")}</Text>
                      <ConversationFlags pinned={Boolean(starred[activeConversation.id])} muted={Boolean(muted[activeConversation.id])} />
                    </View>
                    {otherTyping ? (
                      <Text numberOfLines={1} style={{ color: colors.primary, fontSize: 12, fontWeight: "800" }}>{translateCopy("yazıyor…", language)}</Text>
                    ) : (
                      <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>{presence.label ? <Text style={{ color: presence.online ? colors.primary : colors.muted }}>{`${presence.online ? "● " : ""}${translateCopy(presence.label, language)} · `}</Text> : null}{translateCopy(activeIsPartner ? "Ortaklık görüşmesi" : "İlan görüşmesi", language)}</Text>
                    )}
                  </View>
                  {roomForContextPanel ? <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("İlan ayrıntıları", language)} accessibilityState={{ expanded: showDetails }} onPress={() => setShowDetails((v) => !v)} style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: showDetails ? colors.primarySoft : colors.surfaceAlt }}><MaterialCommunityIcons name="information-outline" size={20} color={colors.primaryDark} /></Pressable> : null}
                  {activeOther?.id && activeListing && activeListing.contactMethod !== "message" ? (
                    // Telefon feed'de taşınmaz; arama anında (girişli kullanıcı) çekilir.
                    <Pressable accessibilityRole="button" hitSlop={8} accessibilityLabel={translateCopy("Ara", language)} onPress={async () => { const p = activeOther.phone || (await fetchSellerPhone(activeOther.id)); const tel = p.replace(/[^0-9+]/g, ""); if (tel) void openUrlSafe(`tel:${tel}`); else showToast(translateCopy("Satıcı telefon numarası paylaşmamış; mesajla iletişime geç.", language), "info"); }} style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, height: 34, justifyContent: "center", width: 34 }}><MaterialCommunityIcons name="phone-outline" size={16} color={colors.muted} /></Pressable>
                  ) : null}
                  <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Sohbet seçenekleri", language)} accessibilityState={{ expanded: showTools }} onPress={() => setShowTools((v) => !v)} style={{ width: 38, height: 38, alignItems: "center", justifyContent: "center" }}><MaterialCommunityIcons name="dots-horizontal" size={21} color={colors.muted}/></Pressable>
                </View>
                {showTools ? <View style={{ backgroundColor: colors.surface, borderBottomColor: colors.line, borderBottomWidth: 1, paddingHorizontal: 18, paddingVertical: 8, flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
                  <Pressable accessibilityRole="button" hitSlop={8} accessibilityLabel={starred[activeConversation.id] ? translateCopy("Sabitlemeyi kaldır", language) : translateCopy("Sohbeti sabitle", language)} accessibilityState={{ selected: Boolean(starred[activeConversation.id]) }} onPress={() => toggleStar(activeConversation.id)} style={{ alignItems: "center", backgroundColor: starred[activeConversation.id] ? colors.primarySoft : colors.surfaceAlt, borderColor: starred[activeConversation.id] ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, height: 34, justifyContent: "center", width: 34 }}><MaterialCommunityIcons name={starred[activeConversation.id] ? "pin" : "pin-outline"} size={16} color={starred[activeConversation.id] ? colors.primaryDark : colors.muted} /></Pressable>
                  <Pressable testID="chat-mute" accessibilityRole="button" hitSlop={8} accessibilityLabel={muted[activeConversation.id] ? translateCopy("Sesi aç", language) : translateCopy("Sessize al", language)} accessibilityState={{ selected: Boolean(muted[activeConversation.id]) }} onPress={() => { const was = Boolean(muted[activeConversation.id]); toggleMute(activeConversation.id); showToast(translateCopy(was ? "Bildirimler açıldı" : "Sohbet sessize alındı — bildirim gelmeyecek", language)); }} style={{ alignItems: "center", backgroundColor: muted[activeConversation.id] ? colors.primarySoft : colors.surfaceAlt, borderColor: muted[activeConversation.id] ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, height: 34, justifyContent: "center", width: 34 }}><MaterialCommunityIcons name={muted[activeConversation.id] ? "bell-off" : "bell-off-outline"} size={16} color={muted[activeConversation.id] ? colors.primaryDark : colors.muted} /></Pressable>
                  <Pressable accessibilityRole="button" hitSlop={8} accessibilityLabel={translateCopy("Arşivle", language)} onPress={() => archiveToggle(activeConversation.id)} style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, height: 34, justifyContent: "center", width: 34 }}><MaterialCommunityIcons name="archive-outline" size={16} color={colors.muted} /></Pressable>
                  {/* Engelle/kaldır — masaüstünde eksikti (mobil paritesi). Engellenince composer banner'a döner. */}
                  {activeOtherId ? (
                    <Pressable accessibilityRole="button" hitSlop={8} accessibilityLabel={activeBlocked ? translateCopy("Engeli kaldır", language) : translateCopy("Kullanıcıyı engelle", language)}
                      onPress={() => {
                        if (!activeOtherId) return;
                        if (activeBlocked) { void unblockUser(activeOtherId); return; }
                        Alert.alert(translateCopy("Kullanıcıyı engelle", language), translateCopy("Bu kişi sana mesaj gönderemez, sen de ona gönderemezsin.", language), [
                          { text: translateCopy("Vazgeç", language), style: "cancel" },
                          { text: translateCopy("Engelle", language), style: "destructive", onPress: () => void blockUser(activeOtherId) }
                        ]);
                      }}
                      style={{ alignItems: "center", backgroundColor: activeBlocked ? colors.accentSoft : colors.surfaceAlt, borderColor: activeBlocked ? colors.accent : colors.line, borderRadius: 999, borderWidth: 1, height: 34, justifyContent: "center", width: 34 }}>
                      <MaterialCommunityIcons name={activeBlocked ? "account-cancel" : "account-cancel-outline"} size={16} color={activeBlocked ? colors.accent : colors.muted} />
                    </Pressable>
                  ) : null}
                  {/* Şikâyet — yalnız sağ paneldeki "Diğer işlemler"deydi; panel yokken (orta genişlik / kapalı) erişilemiyordu. */}
                  {activeOtherId ? (
                    <PressLink href={{ pathname: "/report", params: activeListing ? { listingId: activeListing.id, userId: activeOtherId } : { userId: activeOtherId } } as Href} accessibilityRole="button" accessibilityLabel={translateCopy("Şikayet et", language)} hitSlop={8} pressedOpacity={0.7} style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, height: 34, justifyContent: "center", width: 34 }}>
                      <MaterialCommunityIcons name="flag-outline" size={16} color={colors.muted} />
                    </PressLink>
                  ) : null}
                </View> : null}
                <ConversationListingStrip listing={activeListing} />
                <ConversationAgreementStrip key={`agreement:${activeConversation.id}`} conversation={activeConversation} listing={activeListing} />
                {!detailsPanelVisible && activeListing && activeListing.ownerId !== currentUser.id ? (
                  <View testID="conversation-inline-actions" style={{ maxWidth: 440, paddingBottom: 8, paddingHorizontal: 10, width: "100%" }}>
                    <ConversationListingActions key={`inline:${activeConversation.id}`} listing={activeListing} conversation={activeConversation} />
                  </View>
                ) : null}

                <ScrollView ref={deskScrollRef} scrollEventThrottle={16} onScroll={(e) => { const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent; deskNearBottomRef.current = contentSize.height - (contentOffset.y + layoutMeasurement.height) < 120; }} onContentSizeChange={() => { if (deskNearBottomRef.current) deskScrollRef.current?.scrollToEnd({ animated: false }); }} showsVerticalScrollIndicator={false} style={{ backgroundColor: colors.background, flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: activeMessages.length === 0 ? "center" : "flex-start", padding: 22 }}>
                  {older.hasOlder || older.olderError ? (
                    <View style={{ alignItems: "center", marginBottom: 12 }}>
                      <Pressable accessibilityRole="button" disabled={older.loadingOlder} onPress={() => void (older.olderError ? older.retryOlder() : older.loadOlder())} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, minHeight: 40, paddingHorizontal: 16 }}>
                        <MaterialCommunityIcons name={older.olderError ? "refresh" : "history"} size={16} color={colors.primaryDark} />
                        <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{older.loadingOlder ? translateCopy("Yükleniyor…", language) : older.olderError ? translateCopy("Geçmiş yüklenemedi · Tekrar dene", language) : translateCopy("Daha eski mesajlar", language)}</Text>
                      </Pressable>
                    </View>
                  ) : null}
                  {activeMessages.length === 0 && !older.historyReady ? <View style={{ alignItems: "center", padding: 24 }}><ActivityIndicator color={colors.primary} /></View> : null}
                  {activeMessages.length === 0 && older.historyReady ? <EmptyState title={translateCopy("Henüz mesaj yok", language)} body={translateCopy("İlk mesajı yaz ve konuşmayı başlat.", language)} mascot="mobile" /> : null}
                  {activeMessages.map((m, i) => {
                    const mine = m.senderId === currentUser.id;
                    const showDay = i === 0 || msgDay(m.createdAt) !== msgDay(activeMessages[i - 1].createdAt);
                    const nextM = activeMessages[i + 1];
                    const prevM = activeMessages[i - 1];
                    const grouped = Boolean(prevM) && prevM.senderId === m.senderId && !showDay;
                    const lastOfGroup = !nextM || nextM.senderId !== m.senderId || msgDay(nextM.createdAt) !== msgDay(m.createdAt);
                    return (
                      <View key={m.id} style={{ marginTop: i === 0 ? 0 : showDay ? 6 : grouped ? 2 : 10 }}>
                        {showDay ? (
                          <View style={{ alignItems: "center", marginBottom: 8 }}>
                            <View style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 3 }}><Text style={{ color: colors.muted, fontSize: 11, fontWeight: "800" }}>{dayHeader(msgDay(m.createdAt), language)}</Text></View>
                          </View>
                        ) : null}
                        {m.id === unreadMarkerId ? <UnreadDivider /> : null}
                        <View testID="chat-row" nativeID={`msg-${m.id}`} onPointerEnter={() => setHoverMsgId(m.id)} onPointerLeave={() => setHoverMsgId((cur) => (cur === m.id ? null : cur))} style={{ backgroundColor: jumper.highlightId === m.id ? JUMP_HIGHLIGHT_BG : "transparent", borderRadius: 12, alignItems: "flex-end", flexDirection: "row", gap: 8, justifyContent: mine ? "flex-end" : "flex-start" }}>
                          {!mine ? (
                            lastOfGroup ? (
                              <UserAvatar uri={activeOther?.avatar} size={25} />
                            ) : <View style={{ width: 25 }} />
                          ) : null}
                          {/* Balon + "tekrar dene" DİKEY yığın: eskiden tekrar-dene balonun YANINDA (satırda)
                              duruyordu → uzun mesajda %78 balon + etiket satırı taşırıyordu. */}
                          {mine ? <HoverMessageActions message={m} meId={currentUser.id} visible={hoverMsgId === m.id} onReply={startReply} onEdit={startEdit} onReact={(x, e) => void reactions.toggle(x.id, e)} myReaction={myReactionOf(m.id)} onUnsend={(x) => { void unsendMessage(x.id).then((ok) => { if (ok) showToast(translateCopy("Mesaj geri alındı", language)); }); if (replyTo?.id === x.id) setReplyTo(null); if (editing?.id === x.id) { setEditing(null); setDraft(""); } }} /> : null}
                          <View style={{ alignItems: mine ? "flex-end" : "flex-start", flexShrink: 1, maxWidth: "78%", minWidth: 0 }}>
                          <Pressable testID="chat-bubble" onLongPress={() => setActionMsg(m)} delayLongPress={320} style={{ backgroundColor: m.deletedAt ? (mine ? colors.primaryDark : colors.surfaceAlt) : mine ? colors.primary : colors.surface, borderColor: mine ? colors.primary : colors.line, ...bubbleRadius(mine, grouped, lastOfGroup), borderWidth: 1, maxWidth: "100%", overflow: "hidden", paddingHorizontal: m.attachmentType === "image" ? 4 : 13, paddingVertical: m.attachmentType === "image" ? 4 : 9 }}>
                            {m.deletedAt ? <UnsentBody mine={mine} /> : null}
                            {m.replyToId && !m.deletedAt ? (() => { const r = activeMessages.find((x) => x.id === m.replyToId); return <ReplyQuote replied={r} mine={mine} authorName={r?.senderId === currentUser.id ? translateCopy("Sen", language) : activeOther?.name ?? t("user")} onPress={() => jumper.jump(m.replyToId)} />; })() : null}
                            {m.attachmentType === "image" && m.attachmentUrl ? (
                              <Pressable accessibilityRole="imagebutton" accessibilityLabel={translateCopy("Görseli büyüt", language)} onPress={() => m.attachmentUrl && setLightboxUri(m.attachmentUrl)}><SafeRemoteImage uri={m.attachmentUrl} accessibilityLabel={translateCopy("Sohbet görseli", language)} contentFit="cover" style={{ backgroundColor: colors.line, borderRadius: 10, height: 190, maxWidth: "100%", width: 240 }} /></Pressable>
                            ) : null}
                            {m.attachmentType === "file" && m.attachmentUrl ? (
                              <Pressable accessibilityRole="button" accessibilityLabel={`${translateCopy("Dosyayı aç", language)}: ${m.attachmentName ?? translateCopy("Dosya", language)}`} onPress={() => m.attachmentUrl && void openUrlSafe(m.attachmentUrl)} style={{ alignItems: "center", flexDirection: "row", gap: 8, paddingVertical: 2 }}><MaterialCommunityIcons name="file-document-outline" size={22} color={mine ? "#FFFFFF" : colors.primaryDark} /><Text numberOfLines={1} style={{ color: mine ? "#FFFFFF" : colors.ink, flexShrink: 1, fontSize: 12.5, fontWeight: "700", maxWidth: 180 }}>{m.attachmentName ?? translateCopy("Dosya", language)}</Text></Pressable>
                            ) : null}
                            {m.body ? <MessageText text={m.body} mine={mine} style={{ color: mine ? "#FFFFFF" : colors.ink, fontSize: 13.5, fontWeight: "500", lineHeight: 19, paddingHorizontal: m.attachmentType === "image" ? 9 : 0, paddingTop: m.attachmentType === "image" ? 5 : 0 }} /> : null}
                            {lastOfGroup ? (
                              <View style={{ alignItems: "center", alignSelf: "flex-end", flexDirection: "row", gap: 3, marginTop: 3, paddingHorizontal: m.attachmentType === "image" ? 9 : 0, paddingBottom: m.attachmentType === "image" ? 4 : 0 }}>
                                {m.editedAt && !m.deletedAt ? <EditedTag mine={mine} /> : null}
                                <Text style={{ color: mine ? "#DCE7F7" : colors.muted, fontSize: 10, fontWeight: "700" }}>{msgTime(m.createdAt)}</Text>
                                {mine ? (m.status === "failed"
                                  ? <MaterialCommunityIcons name="alert-circle" size={13} color="#FFD9D0" />
                                  : <MaterialCommunityIcons name={m.read ? "check-all" : "check"} size={13} color={m.read ? "#FFFFFF" : "#C7D5EC"} />) : null}
                              </View>
                            ) : null}
                          </Pressable>
                          <ReactionChips reactions={reactions.byMessage.get(m.id)} meId={currentUser.id} mine={mine} onToggle={(e) => void reactions.toggle(m.id, e)} />
                          {mine && m.status === "failed" ? (
                            <Pressable accessibilityRole="button" onPress={() => retryMessage(m.id)} style={({ pressed }) => ({ alignItems: "center", flexDirection: "row", gap: 3, marginTop: 3, opacity: pressed ? 0.7 : 1 })}>
                              <MaterialCommunityIcons name="refresh" size={12} color={colors.accent} />
                              <Text style={{ color: colors.accent, fontSize: 11, fontWeight: "800" }}>{translateCopy("Gönderilemedi · tekrar dene", language)}</Text>
                            </Pressable>
                          ) : null}
                          </View>
                          {!mine ? <HoverMessageActions message={m} meId={currentUser.id} visible={hoverMsgId === m.id} onReply={startReply} onReact={(x, e) => void reactions.toggle(x.id, e)} myReaction={myReactionOf(m.id)} onUnsend={() => undefined} /> : null}
                        </View>
                      </View>
                    );
                  })}
                  <ConversationOfferCard key={activeConversation.id} conversation={activeConversation} listing={activeListing} />
                </ScrollView>

                {/* Temiz composer (WhatsApp/Sahibinden tarzı): ekle · yaz · gönder.
                    Hazır cevaplar ve etiket satırları kaldırıldı — mesaj alanı ferah. */}
                <View style={{ backgroundColor: colors.surface, borderTopColor: colors.line, borderTopWidth: 1, gap: 8, paddingHorizontal: 16, paddingVertical: 12 }}>
                  {sendBlockReason ? (
                    <View testID="send-block-reason" accessibilityRole="alert" style={{ alignItems: "center", backgroundColor: colors.accentSoft, borderColor: colors.accent, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 8, paddingHorizontal: 10, paddingVertical: 8 }}>
                      <MaterialCommunityIcons name="alert-circle-outline" size={16} color={colors.accent} />
                      <Text style={{ color: colors.ink, flex: 1, fontSize: 11.5, fontWeight: "700", lineHeight: 16 }}>{sendBlockReason}</Text>
                    </View>
                  ) : null}
                  {draftRisk.hasRisk ? (
                    <View style={{ alignItems: "center", backgroundColor: colors.warningSoft, borderColor: colors.warning, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 8, paddingHorizontal: 10, paddingVertical: 8 }}>
                      <MaterialCommunityIcons name="shield-alert-outline" size={16} color={colors.warning} />
                      <Text style={{ color: colors.ink, flex: 1, fontSize: 11.5, fontWeight: "700", lineHeight: 16 }}>{translateCopy("Bu mesajda hassas ödeme veya site dışı iletişim ifadesi var. Görüşmeyi kayıtlı mesaj içinde net tutun.", language)}</Text>
                    </View>
                  ) : null}
                  {/* BAŞLANGIÇ ÖNERİLERİ: sohbet boşken. Dokunmak yalnız yazı kutusunu doldurur; mesajı kullanıcı gönderir. */}
                  {!activeBlocked && !activeBlockedByOther && !activeClosed && activeMessages.length === 0 && older.historyReady && !draft.trim() ? (
                    <View testID="chat-starters" style={{ gap: 7 }}>
                      <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>{translateCopy("Mesajını yaz ya da bir öneriye dokun; kutuya yazılır, göndermek sana kalır.", language)}</Text>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
                        {chatStarters(activeConversation?.partnerId ? "partner" : activeListing && activeListing.ownerId === currentUser.id ? "seller" : "buyer").map((starter) => (
                          <Pressable key={starter} accessibilityRole="button" accessibilityLabel={`${translateCopy("Kutuya yaz", language)}: ${translateCopy(starter, language)}`} onPress={() => setDraft(translateCopy(starter, language))} style={{ backgroundColor: colors.primarySoft, borderColor: colors.primary, borderRadius: 999, borderWidth: 1, justifyContent: "center", minHeight: 34, paddingHorizontal: 13 }}>
                            <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy(starter, language)}</Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  ) : null}
                  {activeBlocked || activeBlockedByOther || activeClosed ? (
                    <View style={{ alignItems: "center", backgroundColor: colors.accentSoft, borderColor: colors.accent, borderRadius: 12, borderWidth: 1, flexDirection: "row", gap: 10, paddingHorizontal: 14, paddingVertical: 12 }}>
                      {activeBlocked ? <MaterialCommunityIcons name="account-cancel" size={18} color={colors.accent} /> : <MaterialCommunityIcons name="lock-outline" size={18} color={colors.accent} />}
                      <Text style={{ color: colors.ink, flex: 1, fontSize: 12.5, fontWeight: "700" }}>{translateCopy(activeBlocked ? "Bu kişiyi engelledin. Mesajlaşma iki yönlü kapalı." : activeBlockedByOther ? "Bu kullanıcıyla mesajlaşma şu anda mümkün değil. Mesaj geçmişini görüntüleyebilirsin." : "Bu konuşma kapatılmış. Mesaj geçmişini görüntüleyebilirsin.", language)}</Text>
                      {activeBlocked ? <Pressable accessibilityRole="button" onPress={() => activeOtherId && void unblockUser(activeOtherId)} style={({ pressed }) => ({ backgroundColor: colors.surface, borderColor: colors.accent, borderRadius: 999, borderWidth: 1, opacity: pressed ? 0.8 : 1, paddingHorizontal: 14, paddingVertical: 8 })}>
                        <Text style={{ color: colors.accent, fontSize: 12.5, fontWeight: "700" }}>{translateCopy("Engeli Kaldır", language)}</Text>
                      </Pressable> : null}
                    </View>
                  ) : (
                  <>
                  {editing ? <EditComposerBar original={editing} onCancel={() => { setEditing(null); setDraft(""); }} /> : null}
                  {replyTo && !editing ? <ReplyComposerBar replied={replyTo} authorName={replyTo.senderId === currentUser.id ? translateCopy("Sen", language) : activeOther?.name ?? t("user")} onCancel={() => setReplyTo(null)} /> : null}
                  <View style={{ alignItems: "flex-end", flexDirection: "row", gap: 8 }}>
                    <Pressable testID="chat-attach" accessibilityRole="button" hitSlop={8} accessibilityLabel={translateCopy("Ek gönder", language)} onPress={() => setAttachOpen(true)} disabled={attachments.busy} style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, height: 44, justifyContent: "center", opacity: pressed ? 0.7 : 1, width: 44 })}>{attachments.busy ? <ActivityIndicator size="small" color={colors.primary} /> : <MaterialCommunityIcons name="paperclip" size={20} color={colors.muted} />}</Pressable>
                    <Pressable testID="chat-emoji" accessibilityRole="button" hitSlop={8} accessibilityLabel={translateCopy("Emoji ekle", language)} onPress={() => setEmojiOpen(true)} style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, height: 44, justifyContent: "center", opacity: pressed ? 0.7 : 1, width: 44 })}><MaterialCommunityIcons name="emoticon-happy-outline" size={20} color={colors.muted} /></Pressable>
                    <TextInput testID="message-composer" maxLength={4000} value={draft} onChangeText={(text) => { setDraft(text); notifyTyping(); }} multiline numberOfLines={1} accessibilityLabel={translateCopy("Mesaj yaz…", language)} placeholder={attachments.progress ?? translateCopy("Mesaj yaz…", language)} placeholderTextColor={colors.muted} onKeyPress={onComposerKeyPress} onContentSizeChange={(e) => setComposerHeight(Math.max(44, Math.min(120, Math.ceil(e.nativeEvent.contentSize.height) + 2)))} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 22, borderWidth: 1, color: colors.ink, flex: 1, fontSize: 14, maxHeight: 120, minHeight: 44, minWidth: 0, paddingHorizontal: 16, paddingVertical: 12, height: composerHeight }} />
                    <Pressable accessibilityRole="button" hitSlop={8} accessibilityLabel={translateCopy("Mesajı gönder", language)} disabled={!draft.trim()} onPress={sendDraft} style={({ pressed }) => ({ alignItems: "center", backgroundColor: draft.trim() ? colors.primary : colors.line, borderRadius: 999, height: 44, justifyContent: "center", opacity: pressed ? 0.8 : 1, width: 44 })}><MaterialCommunityIcons name="send" size={19} color="#FFFFFF" /></Pressable>
                  </View>
                  </>
                  )}
                  <View style={{ alignItems: "center", flexDirection: "row", gap: 5 }}>
                    <MaterialCommunityIcons name="lock-outline" size={12} color={colors.subtle} />
                    <Text numberOfLines={1} style={{ color: colors.subtle, fontSize: 11, fontWeight: "600" }}>{translateCopy("OrtakSat ödeme/kargo işlemez; taraflar kendi aralarında anlaşır. Kişisel veri paylaşımına dikkat.", language)}</Text>
                  </View>
                </View>
              </>
            ) : (
              <View style={{ alignItems: "center", flex: 1, justifyContent: "center", padding: 24 }}>
                {/* Hiç sohbet yokken sol liste zaten "Konuşma yok" diyor → sağ panel aynı metni TEKRARLAMAZ, yol gösterir. */}
                <EmptyState icon={myConversations.length ? "message-text-outline" : "message-plus-outline"} title={myConversations.length ? translateCopy("Soldan bir konuşma seçin", language) : translateCopy("Mesaj kutun henüz boş", language)} body={myConversations.length ? translateCopy("Görüntülemek için sol taraftan bir görüşme seçin.", language) : translateCopy("Bir ilanda “Mesaj gönder” ya da “Teklif ver” dediğinde, satıcı veya ortağınla konuşman burada açılır.", language)} action={myConversations.length ? undefined : { label: translateCopy("İlanları keşfet", language), href: "/explore", icon: "compass-outline" }} />
              </View>
            )}
          </View>

          {/* SAĞ: İlan Detayları */}
          {activeConversation && activeContext && roomForContextPanel && showDetails ? (
            <View testID="conversation-details" style={{ borderLeftColor: colors.line, borderLeftWidth: 1, width: 280 }}>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, gap: 14, padding: 16 }} showsVerticalScrollIndicator={false}>
              <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                <Text style={{ color: colors.ink, flex: 1, fontSize: 15.5, fontWeight: "700" }}>{translateCopy("İlan bilgileri", language)}</Text>
                {activeListing ? <View style={{ backgroundColor: activeListing.status === "active" ? colors.successSoft : colors.surfaceAlt, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 }}><Text style={{ color: activeListing.status === "active" ? colors.success : colors.muted, fontSize: 10.5, fontWeight: "700" }}>{translateCopy(activeListing.status === "active" ? "Yayında" : "Yayında değil", language)}</Text></View> : null}
              </View>

              {activeListing ? (
                <>
                  <View style={{ borderRadius: 12, overflow: "hidden" }}>
                    <SafeRemoteImage uri={activeListing.image} accessibilityLabel={displayListingTitle(activeListing.title)} contentFit="cover" style={{ backgroundColor: colors.line, height: 150, width: "100%" }} />
                    {activePhotoCount > 1 ? <View style={{ alignItems: "center", backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 999, bottom: 8, flexDirection: "row", gap: 4, paddingHorizontal: 8, paddingVertical: 3, position: "absolute", right: 8 }}><MaterialCommunityIcons name="camera" size={12} color="#FFFFFF" /><Text style={{ color: "#FFFFFF", fontSize: 10.5, fontWeight: "800" }}>{activePhotoCount}</Text></View> : null}
                  </View>
                  <View style={{ gap: 5 }}>
                    <Text numberOfLines={2} style={{ color: colors.ink, fontSize: 14.5, fontWeight: "700", lineHeight: 19 }}>{displayListingTitle(activeListing.title)}</Text>
                    <Text style={{ color: colors.primaryDark, fontSize: 20, fontWeight: "700" }}>{moneyIn(activeListing.price, activeListing.currency)}</Text>
                    <View style={{ alignItems: "center", flexDirection: "row", gap: 5 }}><MaterialCommunityIcons name="map-marker-outline" size={14} color={colors.muted} /><Text numberOfLines={1} style={{ color: colors.muted, flex: 1, fontSize: 12, fontWeight: "700" }}>{activeListing.location}</Text></View>
                  </View>
                  <ConversationListingActions key={activeConversation.id} listing={activeListing} conversation={activeConversation} />
                  {activeListing.partnershipMode !== "none" ? <ListingCommission listing={activeListing} compact /> : null}

                  {/* Satıcı kartı */}
                  <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 12, borderWidth: 1, gap: 10, padding: 12 }}>
                    <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
                      <UserAvatar uri={activeOther?.avatar} size={40} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={{ alignItems: "center", flexDirection: "row", gap: 4 }}>
                          <Text numberOfLines={1} style={{ color: colors.ink, flex: 1, fontSize: 14, fontWeight: "700" }}>{activeOther?.name ?? t("user")}</Text>
                          {activeOther?.verifiedIdentity ? <MaterialCommunityIcons name="check-decagram" size={15} color={colors.success} /> : null}
                        </View>
                        <Text style={{ color: colors.muted, fontSize: 11.5 }}>{activeOther?.rating && activeOther.rating > 0 ? `★ ${activeOther.rating.toFixed(1)} · ${translateCopy("Kullanıcı değerlendirmesi", language)}` : translateCopy("Henüz değerlendirme yok", language)}</Text>
                      </View>
                    </View>
                    <View style={{ flexDirection: "row", gap: 7 }}>
                      {activeOtherId ? (
                        <Link href={{ pathname: "/store/[id]", params: { id: activeOtherId } }} asChild><Pressable style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 9, flex: 1, paddingVertical: 9 }}><Text style={{ color: "#FFFFFF", fontSize: 11.5, fontWeight: "700" }}>{translateCopy("Profili Gör", language)}</Text></Pressable></Link>
                      ) : null}
                      <Link href={{ pathname: "/listing/[id]", params: { id: activeListing.id } }} asChild><Pressable style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 9, borderWidth: 1, flex: 1, paddingVertical: 9 }}><Text style={{ color: colors.ink, fontSize: 11.5, fontWeight: "700" }}>{translateCopy("İlanı Gör", language)}</Text></Pressable></Link>
                      {/* GERÇEK takip (store/follows tablosu): eskiden yalnız tarayıcıya yerel bayrak yazıyordu → satıcı
                          Takip Ettiklerin'de görünmüyor, yeni ilan bildirimi gelmiyordu. */}
                      <Pressable accessibilityRole="button" accessibilityLabel={activeOtherId && isFollowing(activeOtherId) ? translateCopy("Takibi bırak", language) : translateCopy("Satıcıyı takip et", language)} onPress={() => { if (activeOtherId) toggleSellerFollow(activeOtherId); }} style={{ alignItems: "center", backgroundColor: activeOtherId && isFollowing(activeOtherId) ? colors.primarySoft : colors.surface, borderColor: activeOtherId && isFollowing(activeOtherId) ? colors.primary : colors.line, borderRadius: 9, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 9 }}><Text style={{ color: colors.primaryDark, fontSize: 11.5, fontWeight: "700" }}>{activeOtherId && isFollowing(activeOtherId) ? translateCopy("Takipte", language) : translateCopy("+ Takip", language)}</Text></Pressable>
                    </View>
                  </View>

                  {/* Aksiyonlar */}
                  <Accordion title={translateCopy("Diğer işlemler", language)} icon="dots-horizontal">
                    <DeskActionRow icon="handshake-outline" title={translateCopy("Ortaklık öner", language)} sub={translateCopy("Ortaklık için mesaj taslağı hazırla", language)} onPress={() => setDraft(translateCopy("Bu ürün için ortak satış yapmak istiyorum; komisyon ve şartları konuşabilir miyiz?", language))} />
                    <DeskActionRow icon="shield-check-outline" title={translateCopy("Güvenli anlaşma taslağı", language)} sub={translateCopy("Ödeme/teslimat/komisyon şartlarını mesajda netleştir", language)} onPress={() => setDraft(safeDealDraft)} />
                    <DeskActionRow icon="tag-outline" title={translateCopy("Mesajda fiyat öner", language)} sub={translateCopy("Mesaja fiyat önerisi ekle", language)} onPress={insertPriceOffer} />
                    <DeskActionRow icon="archive-outline" title={archivedIds.includes(activeConversation.id) ? translateCopy("Arşivden çıkar", language) : translateCopy("Sohbeti arşivle", language)} sub={translateCopy("Görüşmeyi gelen kutusundan gizle", language)} onPress={() => archiveToggle(activeConversation.id)} />
                    <DeskActionRow icon="flag-outline" title={translateCopy("Şikayet et", language)} sub={translateCopy("Bu ilanı veya kullanıcıyı bildir", language)} href={{ pathname: "/report", params: { listingId: activeListing.id, userId: activeOtherId } } as Href} />
                  </Accordion>
                </>
              ) : (
                <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: 12, gap: 6, padding: 14 }}>
                  <MaterialCommunityIcons name="tag-off-outline" size={22} color={colors.muted} />
                  <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy("İlan bilgileri görüntülenemiyor", language)}</Text>
                  <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "600", lineHeight: 16 }}>{translateCopy("İlan ayrıntılarına şu anda ulaşılamıyor. Mesajlaşma geçmişin burada kalır.", language)}</Text>
                </View>
              )}
            </ScrollView>
            </View>
          ) : null}
        </View>
        {emojiOpen ? <EmojiPickerSheet visible closeOnPick={false} onClose={() => setEmojiOpen(false)} onPick={(e) => setDraft((d) => d + e)} /> : null}
        <MessageActionSheet message={actionMsg} meId={currentUser.id} onClose={() => setActionMsg(null)} onReply={startReply} onEdit={startEdit} onReact={(x, e) => void reactions.toggle(x.id, e)} myReaction={actionMsg ? myReactionOf(actionMsg.id) : undefined} onUnsend={(x) => { void unsendMessage(x.id).then((ok) => { if (ok) showToast(translateCopy("Mesaj geri alındı", language)); }); if (replyTo?.id === x.id) setReplyTo(null); }} />
        {conversationSheet}
        <AttachSheet visible={attachOpen} showCamera={false} onClose={() => setAttachOpen(false)} onPick={(src) => void attachFrom(src)} />
        <Modal visible={lightboxUri !== null} transparent animationType="fade" onRequestClose={() => setLightboxUri(null)}>
          <Pressable onPress={() => setLightboxUri(null)} style={{ alignItems: "center", backgroundColor: "rgba(0,0,0,0.92)", flex: 1, justifyContent: "center", padding: 24 }}>
            {lightboxUri ? <SafeRemoteImage uri={lightboxUri} contentFit="contain" style={{ height: "84%", width: "90%" }} /> : null}
            <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Kapat", language)} onPress={() => setLightboxUri(null)} style={{ position: "absolute", right: 22, top: 22 }}>
              <MaterialCommunityIcons name="close-circle" size={34} color="#FFFFFF" />
            </Pressable>
          </Pressable>
        </Modal>
      </View>
    );
  }

  const mobileFilters: Array<{ key: InboxFilter; label: string; count: number }> = [
    { key: "all", label: translateCopy("Tümü", language), count: 0 },
    { key: "buyers", label: translateCopy("Alıcı", language), count: 0 },
    { key: "sellers", label: translateCopy("Satıcı", language), count: 0 },
    { key: "partner", label: translateCopy("Ortaklık", language), count: 0 }
  ];
  return (
    <View testID="web-inbox" style={{ backgroundColor: colors.background, flex: 1, minHeight: 0 }}>
      <View style={{ backgroundColor: colors.surface, paddingHorizontal: 14, paddingTop: 14, flexDirection: "row", alignItems: "center", gap: 8 }}><Text style={{ color: colors.ink, fontSize: 19, fontWeight: "700", flex: 1 }}>{translateCopy("Mesajlar", language)}</Text><Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Okunmamış", language)} accessibilityState={{ selected: filter === "unread" }} onPress={() => setFilter(filter === "unread" ? "all" : "unread")} style={{ width: 38, height: 38, alignItems: "center", justifyContent: "center" }}><MaterialCommunityIcons name="email-mark-as-unread" size={19} color={filter === "unread" ? colors.primaryDark : colors.muted}/></Pressable><Link href="/explore" asChild><Pressable accessibilityLabel={translateCopy("Yeni görüşme için ilan bul", language)} style={{ width: 38, height: 38, alignItems: "center", justifyContent: "center" }}><MaterialCommunityIcons name="plus" size={22} color={colors.primaryDark}/></Pressable></Link></View>
      {/* Temiz üst başlık: arama + filtre (WhatsApp/Sahibinden mesaj tarzı) */}
      <View style={{ backgroundColor: colors.surface, borderBottomColor: colors.line, borderBottomWidth: 1, gap: 10, paddingBottom: 10, paddingHorizontal: 12, paddingTop: 12 }}>
        <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 8, paddingHorizontal: 14 }}>
          <MaterialCommunityIcons name="magnify" size={20} color={colors.muted} />
          <TextInput value={query} onChangeText={setQuery} accessibilityLabel={t("searchMessagesPlaceholder")} placeholder={t("searchMessagesPlaceholder")} placeholderTextColor={colors.muted} style={{ color: colors.ink, flex: 1, fontSize: 14.5, minHeight: 44, paddingVertical: 8 }} />
          {query ? <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Aramayı temizle", language)} onPress={() => setQuery("")} hitSlop={12}><MaterialCommunityIcons name="close-circle" size={19} color={colors.muted} /></Pressable> : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 7 }}>
          {mobileFilters.map((f) => {
            const on = filter === f.key;
            return (
              <Pressable accessibilityRole="button" accessibilityLabel={f.label} accessibilityState={{ selected: on }} key={f.key} onPress={() => { clearSelection(); setFilter(f.key); }} style={{ alignItems: "center", backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 13, paddingVertical: 7 }}>
                <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12.5, fontWeight: "800" }}>{f.label}</Text>
                {f.count > 0 ? <View style={{ alignItems: "center", backgroundColor: on ? "rgba(255,255,255,0.24)" : colors.primary, borderRadius: 999, justifyContent: "center", minWidth: 17, paddingHorizontal: 4 }}><Text style={{ color: "#FFFFFF", fontSize: 10, fontWeight: "700" }}>{f.count}</Text></View> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* keyboardShouldPersistTaps: yoksa isimle filtreleyip sonuca basınca İLK dokunuş
          yalnız klavyeyi kapatıyor (çift dokunuş gerekiyordu). seller/favorites'ta zaten var. */}
      <ScrollView keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ flexGrow: 1, paddingBottom: 0 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} />}>
      {myConversations.length === 0 ? <View style={{ padding: 24 }}><EmptyState title={t("noConversation")} body={t("noConversationBody")} action={{ label: translateCopy("Ürünleri keşfet", language), href: "/explore", icon: "compass-outline" }} mascot="mobile" /></View> : null}
      {myConversations.length > 0 && visibleConversations.length === 0 ? <View style={{ padding: 24 }}>{showArchived && filter === "all" && !query.trim() ? <EmptyState title={translateCopy("Arşiv boş", language)} body={translateCopy("Arşivlenen görüşme yok.", language)} /> : <EmptyState title={t("noResults")} body={t("searchOrFilterAgain")} mascot="thinking" />}</View> : null}

      {visibleConversations.map((conversation) => {
        const listing = findListing(conversation.listingId);
        const otherId = conversation.participantIds.find((id) => id !== currentUser.id);
        const otherUser = otherId ? findUser(otherId) : undefined;
        const conversationMessages = messages.filter((item) => item.conversationId === conversation.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const lastMessage = conversationMessages[0];
        const unreadCount = conversationMessages.filter((item) => item.receiverId === currentUser.id && !item.read).length;


        const isPartner = partnerConversationIds.has(conversation.id);

        return (
          <Link key={conversation.id} href={{ pathname: "/chat/[id]", params: { id: conversation.id } }} asChild>
            <Pressable dataSet={{ vrow: "1" }} delayLongPress={380} onLongPress={() => setRowMenu({ id: conversation.id, title: otherUser?.name ?? t("user") })} style={{ alignItems: "center", backgroundColor: starred[conversation.id] ? colors.primarySoft : colors.surface, borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: "row", gap: 12, paddingHorizontal: 14, paddingVertical: 12 }}>
              <View>
                <UserAvatar uri={otherUser?.avatar} size={44} />
                {isPartner ? (
                  <View style={{ alignItems: "center", backgroundColor: colors.primary, borderColor: colors.surface, borderRadius: 999, borderWidth: 2, bottom: -3, height: 22, justifyContent: "center", position: "absolute", right: -3, width: 22 }}>
                    <MaterialCommunityIcons name="handshake" size={11} color="#FFFFFF" />
                  </View>
                ) : null}
              </View>

              <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
                <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                  <Text numberOfLines={1} style={{ color: colors.ink, flex: 1, fontSize: 14, fontWeight: "700" }}>{otherUser?.name ?? t("user")}</Text>
                  <ConversationFlags pinned={Boolean(starred[conversation.id])} muted={Boolean(muted[conversation.id])} />
                  <Text style={{ color: unreadCount ? colors.primary : colors.subtle, fontSize: 11, fontWeight: unreadCount ? "900" : "700" }}>{lastMessage ? inboxTime(lastMessage.createdAt, language) : ""}</Text>
                </View>
                <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                  {savedDrafts[conversation.id] ? (
                    <Text numberOfLines={1} style={{ color: colors.muted, flex: 1, fontSize: 13 }}><Text style={{ color: colors.accent, fontWeight: "800" }}>{translateCopy("Taslak: ", language)}</Text>{savedDrafts[conversation.id]}</Text>
                  ) : (
                  <Text numberOfLines={1} style={{ color: unreadCount ? colors.ink : colors.muted, flex: 1, fontSize: 13, fontWeight: unreadCount ? "800" : "500" }}>
                    {lastMessage ? `${lastMessage.senderId === currentUser.id ? t("youPrefix") : ""}${messagePreview(lastMessage, language)}` : t("conversationStarted")}
                  </Text>
                  )}
                  {unreadCount > 0 ? (
                    <View style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 999, height: 20, justifyContent: "center", minWidth: 20, paddingHorizontal: 6 }}>
                      <Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "700" }}>{unreadCount > 9 ? "9+" : unreadCount}</Text>
                    </View>
                  ) : null}
                </View>
                {listing ? (
                  <View style={{ alignItems: "center", flexDirection: "row", gap: 4 }}>
                    <MaterialCommunityIcons name="tag-outline" size={12} color={colors.subtle} />
                    <Text numberOfLines={1} style={{ color: colors.subtle, flex: 1, fontSize: 11.5, fontWeight: "700" }}>{displayListingTitle(listing.title)}</Text>

                  </View>
                ) : null}

              </View>
              {/* İlanın küçük görseli: aynı kişiyle birden çok ilan konuşulurken hangisi olduğu bir bakışta anlaşılır. */}
              {listing?.image ? <SafeRemoteImage uri={listing.image} accessibilityLabel={displayListingTitle(listing.title)} contentFit="cover" style={{ backgroundColor: colors.line, borderRadius: 9, height: 46, width: 46 }} /> : null}
            </Pressable>
          </Link>
        );
      })}
      {/* Arşiv geçişi — dar (mobil/tablet web) düzende YOKTU: masaüstünde arşivlenen görüşmeler
          telefonda erişilemez kalıyor, hepsi arşivliyse liste "sonuç yok" çıkmazına düşüyordu. */}
      {showArchived || myConversations.some((conversation) => archivedIds.includes(conversation.id)) ? (
        <Pressable accessibilityRole="button" accessibilityLabel={showArchived ? translateCopy("Gelen kutusuna dön", language) : translateCopy("Arşivlenen konuşmaları göster", language)} onPress={() => { clearSelection(); setShowArchived((v) => !v); }} style={{ alignItems: "center", backgroundColor: colors.surface, borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: "row", gap: 8, justifyContent: "center", minHeight: 48, paddingHorizontal: 14 }}>
          <MaterialCommunityIcons name={showArchived ? "inbox-arrow-down-outline" : "archive-outline"} size={17} color={colors.muted} />
          <Text numberOfLines={1} style={{ color: colors.ink, flexShrink: 1, fontSize: 13, fontWeight: "800" }}>{showArchived ? translateCopy("Gelen kutusuna dön", language) : translateCopy("Arşivlenen konuşmaları göster", language)}</Text>
        </Pressable>
      ) : null}
      {myConversations.length > 0 ? <Text style={{ color: colors.subtle, fontSize: 11.5, padding: 14, textAlign: "center" }}>{translateCopy("İpucu: sabitlemek, sessize almak ya da arşivlemek için sohbete basılı tut.", language)}</Text> : null}
      <CompactFooter />
      </ScrollView>
      {conversationSheet}
    </View>
  );
}

function buildConversationContext({
  conversation,
  currentUserId,
  findUser,
  leads,
  messages,
  partnerships,
  sales,
  t
}: {
  conversation: Conversation;
  currentUserId: string;
  findUser: (id: string) => { name: string } | undefined;
  leads: Lead[];
  messages: Message[];
  partnerships: Partnership[];
  sales: Array<{ partnershipId: string; status: string }>;
  t: (key: string) => string;
}) {
  const conversationMessages = messages.filter((item) => item.conversationId === conversation.id);
  const latestMessage = conversationMessages.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const otherId = conversation.participantIds.find((id) => id !== currentUserId);
  // İlan sahibi olmayan katılımcının bu ilandaki ortaklığı (conversations.partner_id KULLANILMAZ; bkz. lib/inbox-model).
  const partnership = conversationPartnership(conversation, partnerships) ??
    partnerships.find((item) => item.listingId === conversation.listingId && (item.partnerId === otherId || item.partnerId === currentUserId));
  const lead = partnership
    ? leads
        .filter((item) => item.partnershipId === partnership.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    : leads.filter((item) => item.listingId === conversation.listingId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const sale = partnership ? sales.find((item) => item.partnershipId === partnership.id && item.status !== "paid") : undefined;
  const partnerUser = partnership ? findUser(partnership.partnerId) : undefined;
  const status = sale ? saleStatusText(sale.status, t) : lead ? leadStatusText(lead.status, t) : inferMessageStatus(latestMessage?.body, t);
  const source = partnership
    ? `${partnerUser?.name ?? t("partner")} ${t("partnerLink")}`
    : lead
      ? `${sourceLabels[lead.source]} ${t("request")}`
      : t("directProductMessage");
  const channel = lead ? `${t("channel")}: ${sourceLabels[lead.source]}` : `${t("channel")}: ${t("message")}`;
  const needsAction = Boolean(
    conversationMessages.some((item) => item.receiverId === currentUserId && !item.read) ||
      lead?.status === "new" ||
      lead?.status === "interested" ||
      (sale && sale.status !== "paid")
  );

  return { channel, needsAction, source, status };
}

function conversationPriority(
  conversation: Conversation,
  currentUserId: string,
  messages: Message[],
  context: ReturnType<typeof buildConversationContext>
) {
  const unreadCount = messages.filter((item) => item.conversationId === conversation.id && item.receiverId === currentUserId && !item.read).length;
  const recency = new Date(conversation.lastMessageAt).getTime() || 0;
  return unreadCount * 10000000000000 + (context.needsAction ? 5000000000000 : 0) + recency;
}

function leadStatusText(status: Lead["status"], t: (key: string) => string) {
  if (status === "new") return t("leadNew");
  if (status === "contacted") return t("leadContacted");
  if (status === "interested") return t("leadInterested");
  if (status === "appointment" || status === "offer_made") return leadLabel(status);
  if (status === "converted") return t("leadConverted");
  return t("leadLost");
}

function inferMessageStatus(body: string | undefined, t: (key: string) => string) {
  const key = searchKey(body ?? "");
  if (key.includes("stok")) return t("askedStock");
  if (key.includes("fiyat") || key.includes("ucret")) return t("askedPrice");
  if (key.includes("kargo") || key.includes("teslim")) return t("askedDelivery");
  if (key.includes("odeme") || key.includes("komisyon")) return t("discussingPayment");
  return t("salesConversation");
}

function saleStatusText(status: string, t: (key: string) => string) {
  if (status === "return_pending") return t("returnPending");
  if (status === "approved") return t("commissionApproved");
  if (status === "seller_paid") return t("paymentApprovalPending");
  if (status === "disputed") return t("disputeOpen");
  if (status === "cancelled") return t("saleCancelled");
  return t("salesTracking");
}

function DeskActionRow({ icon, title, sub, onPress, href }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; title: string; sub: string; onPress?: () => void; href?: Href }) {
  const inner = (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 11, paddingVertical: 10 }}>
      <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderRadius: 9, height: 34, justifyContent: "center", width: 34 }}>
        <MaterialCommunityIcons name={icon} size={17} color={colors.primaryDark} />
      </View>
      <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
        <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{title}</Text>
        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, fontWeight: "600" }}>{sub}</Text>
      </View>
      <MaterialCommunityIcons name="chevron-right" size={18} color={colors.subtle} />
    </View>
  );
  if (href) {
    // Link asChild + fonksiyon-style Pressable web anchor'da stili düşürür → PressLink.
    return <PressLink href={href} style={{}} pressedOpacity={0.7}>{inner}</PressLink>;
  }
  return <Pressable onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>{inner}</Pressable>;
}

export default function MessagesScreen() {
  return isMobileApp ? <MobileMessages /> : <MessagesScreenLegacy />;
}

function MessagesScreenLegacy() {
  const auth = useStore();
  const { language } = useLanguage();
  const mounted = useMounted();
  if (!mounted) return <ScreenSkeleton />; // hidrasyon-gate (#418)
  if (!auth.authReady) return <ScreenSkeleton />; // oturum geri-yüklenene kadar bekle (auth-flash önle)
  if (!auth.isAuthenticated) return <AuthRequired title={translateCopy("Mesajların için giriş yapın", language)} />;
  // Hesap verisi (konuşmalar) yüklenmeden "Henüz mesaj yok" YALANINI flaşlama.
  if (!auth.accountLoaded) return <ScreenSkeleton />;
  return <MessagesScreenInner />;
}
