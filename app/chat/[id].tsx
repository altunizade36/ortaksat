import { UserAvatar } from "@/components/user-avatar";
import { ConversationListingStrip } from "@/components/conversation-listing-strip";
import { ConversationOfferCard } from "@/components/conversation-offer-card";
import { ConversationListingActions } from "@/components/conversation-listing-actions";
import { ConversationAgreementStrip } from "@/components/conversation-agreement-strip";
import { isPartnershipConversation } from "@/lib/inbox-model";
import { scanMessageRisk } from "@/lib/message-risk";
import { useSendBlockReason } from "@/lib/use-send-block-reason";
import { displayListingTitle } from "@/lib/listing-title";
import { isMobileApp } from "@/lib/mobile-app";
import { MobileConversation } from "@/components/mobile/messages";
import { MaterialCommunityIcons } from "@/components/icons";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { chatStarters, takeChatDraft } from "@/lib/chat-starters";
import { useOlderMessages } from "@/lib/use-older-messages";
import { bubbleRadius } from "@/lib/chat-bubble";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AuthRequired } from "@/components/auth-gate";
import { colors } from "@/components/colors";
import { Alert } from "@/lib/alert";
import { showToast } from "@/lib/toast";
import { openUrlSafe } from "@/lib/link";
import { SafeRemoteImage } from "@/components/safe-remote-image";
import { EmptyState } from "@/components/ui";
import { localToday, moneyIn } from "@/lib/format";
import { displayText } from "@/lib/text";
import { uploadMessageAttachment } from "@/lib/live-service";
import { useTypingIndicator } from "@/lib/use-typing";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useIsWideWeb, useMounted } from "@/lib/layout";
import { useKeyboardInset } from "@/lib/use-keyboard-inset";
import { isComposerSendKey } from "@/lib/composer-keys";
import { usePairBlocked } from "@/lib/use-pair-blocked";
import { useScreenActive } from "@/lib/use-screen-active";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { searchKey, shortDate } from "@/lib/locale";
import type { Message } from "@/lib/types";
import { useForegroundRefresh } from "@/lib/use-foreground-refresh";
import { useStore } from "@/lib/use-store";
import { useInboxPrefs } from "@/lib/inbox-prefs";
import { EditComposerBar, EditedTag, JUMP_HIGHLIGHT_BG, ReactionChips, useJumpToMessage } from "@/components/message-parts";
import { useMessageReactions, type Reaction } from "@/lib/use-message-reactions";
import { AttachSheet, MessageActionSheet, ReplyComposerBar, ReplyQuote, UnreadDivider, UnsentBody, useUnreadMarker } from "@/components/message-parts";
import { MessageText } from "@/components/message-text";
import { getChatDraft, saveChatDraft } from "@/lib/chat-drafts";
import { usePeerPresence } from "@/lib/use-peer-presence";
import { useChatAttachments } from "@/lib/chat-attach";

export default function ChatScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  return isMobileApp ? <MobileConversation key={String(params.id || "")} id={String(params.id || "")} /> : <ChatScreenLegacy key={String(params.id || "")} />;
}

function ChatScreenLegacy() {
  const { isAuthenticated, authReady } = useStore();
  const { language } = useLanguage();
  const mounted = useMounted();
  // SSG (giriş yok) → client (giriş var) uyuşmazlığını (#418) mount-gate ile giderir.
  if (!mounted) return <ScreenSkeleton />;
  if (!authReady) return <ScreenSkeleton />; // oturum geri-yüklenene kadar bekle (auth-flash önle)
  if (!isAuthenticated) {
    return <AuthRequired title={translateCopy("Mesajlarını görmek için giriş yap", language)} body={translateCopy("Konuşmaların yalnızca sana özeldir; görmek için ücretsiz bir hesapla giriş yapman gerekir.", language)} />;
  }
  return <ChatScreenInner />;
}

function ChatScreenInner() {
  const { language } = useLanguage();
  const isWideWeb = useIsWideWeb();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { currentUser, accountLoaded, findConversation, findListing, findUser, markConversationRead, messages, partnerships, refreshUserData, reportUser, sendConversationMessage, retryMessage, unsendMessage, editMessage, isUserBlocked, blockUser, unblockUser, isSuspended } = useStore();
  // Taslak sohbet başına kalıcı: sohbetten çıkıp dönünce yazdığın metin yerinde durur.
  const [body, setBody] = useState(() => getChatDraft(currentUser.id, findConversation(String(id))?.id ?? String(id)));
  const [attachOpen, setAttachOpen] = useState(false);
  const attachments = useChatAttachments(currentUser.id);
  // Yanıtlanan mesaj (yazı kutusunun üstünde şerit) ve uzun basılan mesaj (eylem sayfası).
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [actionMsg, setActionMsg] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const { muted, starred, toggleMute, toggleStar } = useInboxPrefs(currentUser.id);
  // YAZI KUTUSU BÜYÜMESİ (web): tarayıcıda çok satırlı kutu kendiliğinden uzamaz; iki satırdan uzun mesajda yalnız
  // son satır görünüyordu. İçerik yüksekliği ölçülür (44–120 px); kutu boşalınca (gönderim sonrası) tek satıra döner.
  const [composerHeight, setComposerHeight] = useState(44);
  useEffect(() => { if (!body) setComposerHeight(44); }, [body]);
  const [attaching, setAttaching] = useState(false);
  const [showReplies, setShowReplies] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [lightboxUri, setLightboxUri] = useState<string | null>(null);
  // "Aşağı in" FAB: kullanıcı geçmişi okumak için yukarı kaydırınca görünür; yukarıdayken
  // yeni mesaj gelirse üstünde nokta belirir (kaçırmasın). nearBottomRef auto-scroll
  // mantığını sürdürür; bunlar YALNIZ FAB görünürlüğü/rozeti için (state → yeniden çizim).
  const [showJump, setShowJump] = useState(false);
  const [unreadWhileUp, setUnreadWhileUp] = useState(false);
  // Sohbet gövde-kaydırması OLMAYAN sabit bir düzen; mobil web'de klavye composer'ı
  // örtmesin diye SADECE bu ekrana klavye inset'i uygulanır (genel kök değil → başka
  // sayfalarda "ekran komple kayıyor" olmaz).
  const kbInset = useKeyboardInset();
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Kullanıcı geçmişi okumak için yukarı kaydırdıysa, gelen mesaj/görsel yüklenmesi
  // onu zorla aşağı çekmesin. Yalnızca dibe yakınken otomatik aşağı in.
  const nearBottomRef = useRef(true);
  const sendingRef = useRef(false); // çift-gönderim (hızlı Enter) koruması
  const conversation = findConversation(id);
  useEffect(() => { saveChatDraft(currentUser.id, conversation?.id ?? id, body); }, [body, conversation?.id, id, currentUser.id]);
  const { otherTyping, notifyTyping } = useTypingIndicator(conversation?.id, currentUser.id);
  // Sekme ön plana dönünce mesajları tazele — WS askıdayken gelen yanıt kaçmasın (mobil-web).
  useForegroundRefresh(refreshUserData);

  // Yalnız ekran GERÇEKTEN görünürken okundu yaz. Sohbet ekranı, kullanıcı ilan detayına/başka
  // sayfaya geçince de stack'te MOUNT'lu kalır; sekme arka plandayken de öyle. Eskiden o sırada
  // gelen her mesaj (messages.length değişimi) görülmeden "okundu" oluyordu → rozet hiç
  // görünmüyor, gönderen ise okundu tiki görüyordu.
  const screenActive = useScreenActive();
  const conversationId = conversation?.id;
  const hasUnread = Boolean(conversationId) && messages.some((m) => m.conversationId === conversationId && m.receiverId === currentUser.id && !m.read);
  useEffect(() => {
    if (screenActive && !isWideWeb && conversationId && hasUnread) markConversationRead(conversationId);
  }, [screenActive, isWideWeb, conversationId, hasUnread, markConversationRead]);

  // Masaüstünde tek başına sohbet ekranı yerine 3-panelli mesaj kutusunu kullan
  // (Sahibinden benzeri). Konuşmayı seçili açacak şekilde yönlendir.
  useEffect(() => {
    if (isWideWeb && id) {
      router.replace({ pathname: "/(tabs)/messages", params: { c: id } });
    }
  }, [isWideWeb, id, router]);

  const listing = conversation ? findListing(conversation.listingId) : undefined;
  const otherId = conversation?.participantIds.find((item) => item !== currentUser.id);
  const otherUser = otherId ? findUser(otherId) : undefined;
  const blockedHere = otherId ? isUserBlocked(otherId) : false;
  const presence = usePeerPresence(otherId);
  // Karşı taraf beni engellediyse store bilemez (RLS yalnız kendi engellerimi gösterir) →
  // sunucuya sor; composer yerine net bant göster (yoksa her mesaj "gönderilemedi" döngüsü).
  const failedCount = messages.reduce((n, m) => n + (m.conversationId === (conversationId ?? id) && m.status === "failed" ? 1 : 0), 0);
  const blockedByOther = usePairBlocked(conversation ? currentUser.id : undefined, otherId, `${id}:${failedCount}:${blockedHere ? 1 : 0}`) && !blockedHere;
  // Sunucunun gönderimi reddetme sebebi (askıdaki hesap / saatlik yeni sohbet sınırı) — iletisi AYNEN gösterilir.
  const sendBlockReason = useSendBlockReason({ meId: currentUser.id, conversationId, sellerId: conversation?.sellerId, failedCount, suspended: isSuspended });
  // Ortaklık sohbeti partnerships durumundan türetilir (conversations.partner_id açılışta donuyor, doğrulanmıyor).
  const partnerChat = conversation ? isPartnershipConversation(conversation, partnerships, listing?.ownerId) : false;
  // Bu sohbet için bekleyen taslak varsa (ör. "satışı bildir") yazı kutusuna konur — GÖNDERİLMEZ.
  useEffect(() => {
    const pending = takeChatDraft(conversation?.id);
    if (pending) setBody((current) => current || pending);
  }, [conversation?.id]);
  const conversationMessages = useMemo(() => {
    // messages dizisi yeni→eski (başa eklenir); aynı zaman damgasında yüksek index
    // = daha eski, bu yüzden önce gelir (eskiden yeniye doğru thread).
    const idx = new Map(messages.map((m, i) => [m.id, i]));
    // conversationId: yerel id sunucudaki mevcut konuşmaya eşlenmiş olabilir (store alias).
    return messages
      .filter((item) => item.conversationId === (conversationId ?? id))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || ((idx.get(b.id) ?? 0) - (idx.get(a.id) ?? 0)));
  }, [id, conversationId, messages]);
  // Sunucu geçmişi (hesap özeti yalnız son 1000 mesajı getirir → eski sohbet boş görünüyordu).
  const older = useOlderMessages(conversationId, conversationMessages);
  const unreadMarkerId = useUnreadMarker(conversationId, conversationMessages, currentUser.id);
  const reactions = useMessageReactions(conversationId, currentUser.id);
  const jumper = useJumpToMessage(scrollRef as never);

  if (isWideWeb) {
    return (
      <View style={{ alignItems: "center", backgroundColor: colors.background, flex: 1, justifyContent: "center", padding: 24 }}>
        <Text style={{ color: colors.muted, fontSize: 14, fontWeight: "700" }}>{translateCopy("Mesajlara yönlendiriliyor…", language)}</Text>
      </View>
    );
  }

  if (!conversation) {
    // Hesap-özeti (konuşmalar) hâlâ yükleniyorsa "bulunamadı" YALAN olur — derin-link/
    // yenilemede 1-3sn boyunca gerçek konuşma "yok" görünüyordu. Yüklenene kadar yükleniyor göster.
    if (!accountLoaded) {
      return (
        <View style={{ alignItems: "center", backgroundColor: colors.background, flex: 1, gap: 10, justifyContent: "center", padding: 24 }}>
          <ActivityIndicator color={colors.primary} />
          <Text style={{ color: colors.muted, fontSize: 13.5, fontWeight: "700" }}>{translateCopy("Konuşma yükleniyor…", language)}</Text>
        </View>
      );
    }
    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 12 }}>
        <EmptyState title={language === "en" ? "Conversation not found" : "Konuşma bulunamadı"} body={language === "en" ? "This conversation may have been deleted or you may not have access." : "Bu konuşma silinmiş veya erişim yetkin olmayabilir."} action={{ label: translateCopy("Mesajlara dön", language), href: "/(tabs)/messages", icon: "chat-outline" }} />
      </ScrollView>
    );
  }

  const currentConversation = conversation;
  const quickReplies = buildQuickReplies(contextSeedForReplies(conversationMessages));
  const conversationRisk = scanMessageRisk([...conversationMessages.map((item) => item.body), body].filter(Boolean).join(" "));
  const draftRisk = scanMessageRisk(body);
  const safeDealDraft = listing
    ? `Ödeme ve teslimat koşullarını OrtakSat mesaj kaydında netleştirelim. İlan: ${displayListingTitle(listing.title)} - Fiyat: ${moneyIn(listing.price, listing.currency)}.`
    : "Ödeme ve teslimat koşullarını OrtakSat mesaj kaydında netleştirelim.";

  function send() {
    const text = body.trim();
    // Metni önce yakala + kutuyu hemen temizle: hızlı çift Enter/tık (web keypress)
    // aynı mesajı iki kez göndermesin.
    // Askıdaki hesap: sebep composer üstündeki bantta duruyor; taslağı silme, boşuna deneme.
    if (!text || sendingRef.current || isSuspended) return;
    if (editing) {
      // Düzenleme kipinde gönder = mevcut mesajı güncelle (yeni mesaj yazılmaz).
      const target = editing;
      sendingRef.current = true;
      void editMessage(target.id, text).then((ok) => { if (ok) { setEditing(null); setBody(""); showToast(translateCopy("Mesaj düzenlendi", language)); } }).finally(() => { sendingRef.current = false; });
      return;
    }
    sendingRef.current = true;
    setBody("");
    // Reddedilirse (askıda/rate-limit/kapalı konuşma) metni GERİ YÜKLE → sessiz kayıp yok;
    // sebep syncError toast'unda görünür (composer'ın üstünde). Eskiden metin uçup gidiyordu.
    const ok = sendConversationMessage(currentConversation.id, text, undefined, replyTo ? { replyToId: replyTo.id } : undefined);
    if (!ok) setBody(text);
    else setReplyTo(null);
    nearBottomRef.current = true;
    setTimeout(() => { sendingRef.current = false; }, 250);
    // onContentSizeChange sona kaydırır; kaymalı çift-scroll jank'i olmasın.
  }

  async function attachFrom(source: "library" | "camera" | "document") {
    const sent = await attachments.attach(source, body.trim(), (att, caption) => sendConversationMessage(currentConversation.id, caption, att, replyTo ? { replyToId: replyTo.id } : undefined));
    if (sent) { setBody(""); setReplyTo(null); nearBottomRef.current = true; }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : Platform.OS === "android" ? "height" : undefined}
      keyboardVerticalOffset={0}
      testID="web-conversation" style={{ backgroundColor: colors.background, flex: 1, minHeight: 0, paddingBottom: kbInset }}
    >
      {/* Kompakt sohbet başlığı (WhatsApp/Sahibinden benzeri): geri · avatar ·
          isim/durum · ilana git. Pazaryeri arama çubuğu YOK → dikey alan mesajlara. */}
      <View style={{ backgroundColor: colors.surface, borderBottomColor: colors.line, borderBottomWidth: 1, paddingTop: insets.top }}>
        <View style={{ alignItems: "center", flexDirection: "row", gap: 8, paddingHorizontal: 8, paddingVertical: 8 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={translateCopy("Geri", language)}
            hitSlop={8}
            onPress={() => { if (router.canGoBack()) router.back(); else router.replace("/(tabs)/messages"); }}
            style={({ pressed }) => ({ alignItems: "center", height: 38, justifyContent: "center", opacity: pressed ? 0.6 : 1, width: 34 })}
          >
            <MaterialCommunityIcons name="chevron-left" size={28} color={colors.primaryDark} />
          </Pressable>
          <Pressable
            onPress={() => otherId && router.push({ pathname: "/store/[id]", params: { id: otherId } })}
            style={{ alignItems: "center", flex: 1, flexDirection: "row", gap: 9, minWidth: 0 }}
          >
            <UserAvatar uri={otherUser?.avatar} size={38} />
            <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
              <View style={{ alignItems: "center", flexDirection: "row", gap: 5, minWidth: 0 }}>
                <Text selectable numberOfLines={1} style={{ color: colors.ink, flexShrink: 1, fontSize: 15.5, fontWeight: "700" }}>
                  {otherUser?.name ?? translateCopy("Kullanıcı", language)}
                </Text>
                {muted[currentConversation.id] ? <MaterialCommunityIcons name="bell-off-outline" size={14} color={colors.muted} accessibilityLabel={translateCopy("Sessizde", language)} /> : null}
              </View>
              {otherTyping ? (
                <Text numberOfLines={1} style={{ color: colors.primary, fontSize: 12, fontWeight: "800" }}>{translateCopy("yazıyor…", language)}</Text>
              ) : (
                <View style={{ alignItems: "center", flexDirection: "row", gap: 4 }}>
                  <MaterialCommunityIcons name={partnerChat ? "handshake-outline" : "tag-outline"} size={12} color={colors.muted} />
                  <Text selectable numberOfLines={1} style={{ color: colors.muted, flex: 1, fontSize: 12, fontWeight: "700" }}>
                    {presence.label ? <Text style={{ color: presence.online ? colors.primary : colors.muted }}>{`${presence.online ? "● " : ""}${translateCopy(presence.label, language)} · `}</Text> : null}
                    {partnerChat ? translateCopy("Ortak satış görüşmesi", language) : translateCopy("Satış görüşmesi", language)}
                  </Text>
                </View>
              )}
            </View>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Sohbet seçenekleri", language)} accessibilityState={{ expanded: showOptions }} onPress={() => setShowOptions((v) => !v)} style={{ height: 44, width: 44, alignItems: "center", justifyContent: "center" }}><MaterialCommunityIcons name="dots-horizontal" size={23} color={colors.muted} /></Pressable>
        </View>
        {showOptions ? <View testID="chat-options" style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 10, borderTopWidth: 1, borderTopColor: colors.line, paddingHorizontal: 12, paddingVertical: 6 }}><Text style={{ flex: 1, color: colors.muted, fontSize: 12 }}>{translateCopy("Sohbet seçenekleri", language)}</Text>
          {/* Sessize al: bu sohbet için bildirim (uygulama içi + push + e-posta) gelmez; sunucuda tutulur. */}
          <Pressable
            testID="chat-mute"
            accessibilityRole="button"
            accessibilityLabel={muted[currentConversation.id] ? translateCopy("Sesi aç", language) : translateCopy("Sessize al", language)}
            accessibilityState={{ selected: Boolean(muted[currentConversation.id]) }}
            hitSlop={8}
            onPress={() => { const was = Boolean(muted[currentConversation.id]); toggleMute(currentConversation.id); showToast(translateCopy(was ? "Bildirimler açıldı" : "Sohbet sessize alındı — bildirim gelmeyecek", language)); }}
            style={({ pressed }) => ({ alignItems: "center", backgroundColor: muted[currentConversation.id] ? colors.primarySoft : colors.surfaceAlt, borderColor: muted[currentConversation.id] ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, height: 44, justifyContent: "center", opacity: pressed ? 0.7 : 1, width: 44 })}
          >
            <MaterialCommunityIcons name={muted[currentConversation.id] ? "bell-off" : "bell-off-outline"} size={17} color={muted[currentConversation.id] ? colors.primaryDark : colors.muted} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={starred[currentConversation.id] ? translateCopy("Sabitlemeyi kaldır", language) : translateCopy("Sohbeti sabitle", language)}
            accessibilityState={{ selected: Boolean(starred[currentConversation.id]) }}
            hitSlop={8}
            onPress={() => toggleStar(currentConversation.id)}
            style={({ pressed }) => ({ alignItems: "center", backgroundColor: starred[currentConversation.id] ? colors.primarySoft : colors.surfaceAlt, borderColor: starred[currentConversation.id] ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, height: 44, justifyContent: "center", opacity: pressed ? 0.7 : 1, width: 44 })}
          >
            <MaterialCommunityIcons name={starred[currentConversation.id] ? "pin" : "pin-outline"} size={17} color={starred[currentConversation.id] ? colors.primaryDark : colors.muted} />
          </Pressable>
          {/* Engelle / engel kaldır */}
          {otherId ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isUserBlocked(otherId) ? translateCopy("Engeli kaldır", language) : translateCopy("Kullanıcıyı engelle", language)}
              hitSlop={8}
              onPress={() => {
                const blocked = isUserBlocked(otherId);
                if (blocked) { void unblockUser(otherId); return; }
                Alert.alert(translateCopy("Kullanıcıyı engelle", language), translateCopy("Bu kullanıcı sana mesaj gönderemeyecek. Dilediğinde engeli kaldırabilirsin.", language), [
                  { text: translateCopy("Vazgeç", language), style: "cancel" },
                  { text: translateCopy("Engelle", language), style: "destructive", onPress: () => void blockUser(otherId) }
                ]);
              }}
              style={({ pressed }) => ({ alignItems: "center", backgroundColor: isUserBlocked(otherId) ? colors.accentSoft : colors.surfaceAlt, borderColor: isUserBlocked(otherId) ? colors.accent : colors.line, borderRadius: 999, borderWidth: 1, height: 44, justifyContent: "center", opacity: pressed ? 0.7 : 1, width: 44 })}
            >
              <MaterialCommunityIcons name={isUserBlocked(otherId) ? "account-cancel" : "account-cancel-outline"} size={17} color={isUserBlocked(otherId) ? colors.accent : colors.muted} />
            </Pressable>
          ) : null}
          {/* Şikayet — mobil chat'te de kullanıcıyı bildir (masaüstü inbox parity). */}
          {otherId ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={translateCopy("Kullanıcıyı bildir", language)}
              hitSlop={8}
              onPress={() => {
                Alert.alert(translateCopy("Kullanıcıyı bildir", language), translateCopy("Bu kullanıcıyı uygunsuz davranış için ekibimize bildirmek istiyor musun?", language), [
                  { text: translateCopy("Vazgeç", language), style: "cancel" },
                  { text: translateCopy("Bildir", language), style: "destructive", onPress: () => { void (async () => { const ok = await reportUser(otherId, translateCopy("Kullanıcı bildirimi", language), translateCopy("Mesajlaşmadan bildirildi.", language)); if (ok) showToast(translateCopy("Bildirim alındı — ekibimiz inceleyecek", language)); else Alert.alert(translateCopy("Bildirilemedi", language), translateCopy("Lütfen tekrar dene.", language)); })(); } }
                ]);
              }}
              style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, height: 44, justifyContent: "center", opacity: pressed ? 0.7 : 1, width: 44 })}
            >
              <MaterialCommunityIcons name="flag-outline" size={17} color={colors.muted} />
            </Pressable>
          ) : null}
        </View> : null}
        <ConversationListingStrip listing={listing} />
        <ConversationAgreementStrip key={`agreement:${currentConversation.id}`} conversation={currentConversation} listing={listing} />
        {listing ? <View style={{ paddingHorizontal: 10, paddingBottom: 8 }}><ConversationListingActions key={currentConversation.id} conversation={currentConversation} listing={listing} /></View> : null}
        {conversationRisk.hasRisk ? (
          <View style={{ alignItems: "center", backgroundColor: colors.warningSoft, borderTopColor: colors.warning, borderTopWidth: 1, flexDirection: "row", gap: 7, paddingHorizontal: 12, paddingVertical: 6 }}>
            <MaterialCommunityIcons name="shield-alert-outline" size={14} color={colors.warning} />
            <Text numberOfLines={1} style={{ color: colors.ink, flex: 1, fontSize: 11, fontWeight: "800" }}>
              {`${translateCopy("Dikkat", language)}: ${conversationRisk.matches.join(", ")} — ${translateCopy("anlaşmayı mesajda tutun.", language)}`}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={{ flex: 1 }}>
      <ScrollView
        ref={scrollRef}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        onScroll={(e) => {
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
          const nb = contentSize.height - (contentOffset.y + layoutMeasurement.height) < 120;
          nearBottomRef.current = nb;
          // yalnız değişince set et (kaydırmada yeniden-çizim fırtınası olmasın)
          setShowJump((prev) => (prev === !nb ? prev : !nb));
          if (nb) setUnreadWhileUp(false);
        }}
        onContentSizeChange={() => {
          if (nearBottomRef.current) scrollRef.current?.scrollToEnd({ animated: false });
          else setUnreadWhileUp(true); // yukarıdayken içerik büyüdü = yeni mesaj geldi
        }}
        style={{ flex: 1 }}
        contentContainerStyle={{ backgroundColor: colors.background, flexGrow: 1, justifyContent: conversationMessages.length === 0 ? "center" : "flex-start", padding: 12, paddingBottom: 16 }}
      >
        {older.hasOlder || older.olderError ? (
          <View style={{ alignItems: "center", marginBottom: 10 }}>
            <Pressable accessibilityRole="button" disabled={older.loadingOlder} onPress={() => void (older.olderError ? older.retryOlder() : older.loadOlder())} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, minHeight: 40, paddingHorizontal: 16 }}>
              <MaterialCommunityIcons name={older.olderError ? "refresh" : "history"} size={16} color={colors.primaryDark} />
              <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{older.loadingOlder ? translateCopy("Yükleniyor…", language) : older.olderError ? translateCopy("Geçmiş yüklenemedi · Tekrar dene", language) : translateCopy("Daha eski mesajlar", language)}</Text>
            </Pressable>
          </View>
        ) : null}
        {conversationMessages.length === 0 && !older.historyReady ? <ActivityIndicator color={colors.primary} /> : null}
        {conversationMessages.length === 0 && older.historyReady ? (
          <EmptyState title={language === "en" ? "No messages yet" : "Henüz mesaj yok"} body={language === "en" ? "Write the first message and start the conversation." : "İlk mesajı yaz ve konuşmayı başlat."} mascot="mobile" />
        ) : null}
        {/* PERF: baloncuklar memo'lu ayrı bileşende → composer'a her tuş vuruşunda (body
            state) TÜM mesaj listesi yeniden çizilmez; yalnız mesajlar değişince çizilir. */}
        <MessageBubbles messages={conversationMessages} currentUserId={currentUser.id} otherName={otherUser?.name ?? translateCopy("Kullanıcı", language)} language={language} onRetry={retryMessage} onImagePress={setLightboxUri} onLongPress={setActionMsg} unreadMarkerId={unreadMarkerId} reactions={reactions.byMessage} onReact={reactions.toggle} highlightId={jumper.highlightId} onJump={jumper.jump} />
        <ConversationOfferCard key={currentConversation.id} conversation={currentConversation} listing={listing} />
      </ScrollView>
        {/* "En alta in" FAB — yalnız yukarı kaydırıldığında; yukarıdayken yeni mesaj
            gelirse üstünde marka mavisi nokta belirir. */}
        {showJump ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={translateCopy("En alta in", language)}
            onPress={() => { scrollRef.current?.scrollToEnd({ animated: true }); setShowJump(false); setUnreadWhileUp(false); }}
            style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, bottom: 12, elevation: 4, height: 42, justifyContent: "center", opacity: pressed ? 0.8 : 1, position: "absolute", right: 12, shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.18, shadowRadius: 6, width: 42 })}
          >
            <MaterialCommunityIcons name="chevron-down" size={26} color={colors.primaryDark} />
            {unreadWhileUp ? (
              <View style={{ backgroundColor: colors.primary, borderColor: colors.surface, borderRadius: 999, borderWidth: 2, height: 14, position: "absolute", right: -1, top: -1, width: 14 }} />
            ) : null}
          </Pressable>
        ) : null}
      </View>


      {sendBlockReason ? (
        <View testID="send-block-reason" accessibilityRole="alert" style={{ alignItems: "center", backgroundColor: colors.accentSoft, borderTopColor: colors.accent, borderTopWidth: 1, flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 8 }}>
          <MaterialCommunityIcons name="alert-circle-outline" size={16} color={colors.accent} />
          <Text style={{ color: colors.ink, flex: 1, fontSize: 11.5, fontWeight: "700", lineHeight: 16 }}>{sendBlockReason}</Text>
        </View>
      ) : null}
      {draftRisk.hasRisk ? (
        <View style={{ alignItems: "center", backgroundColor: colors.warningSoft, borderTopColor: colors.warning, borderTopWidth: 1, flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 8 }}>
          <MaterialCommunityIcons name="shield-alert-outline" size={16} color={colors.warning} />
          <Text style={{ color: colors.ink, flex: 1, fontSize: 11.5, fontWeight: "700", lineHeight: 16 }}>{translateCopy("Hassas ödeme veya site dışı iletişim ifadesi algılandı. Şartları mesaj içinde netleştir.", language)}</Text>
        </View>
      ) : null}

      {/* BAŞLANGIÇ ÖNERİLERİ: sohbet boşken görünür. Dokunmak yalnız yazı kutusunu doldurur; mesajı kullanıcı gönderir. */}
      {!blockedHere && !blockedByOther && currentConversation.status === "open" && conversationMessages.length === 0 && older.historyReady && !body.trim() ? (
        <View testID="chat-starters" style={{ backgroundColor: colors.surface, borderTopColor: colors.line, borderTopWidth: 1, gap: 6, paddingTop: 9 }}>
          <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "700", paddingHorizontal: 12 }}>{translateCopy("Mesajını yaz ya da bir öneriye dokun; kutuya yazılır, göndermek sana kalır.", language)}</Text>
          <ScrollView style={{ flexGrow: 0 }} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6, paddingHorizontal: 10, paddingBottom: 2 }}>
            {chatStarters(partnerChat ? "partner" : listing && listing.ownerId === currentUser.id ? "seller" : "buyer").map((starter) => (
              <Pressable key={starter} accessibilityRole="button" accessibilityLabel={`${translateCopy("Kutuya yaz", language)}: ${translateCopy(starter, language)}`} onPress={() => setBody(translateCopy(starter, language))} style={{ backgroundColor: colors.primarySoft, borderColor: colors.primary, borderRadius: 999, borderWidth: 1, justifyContent: "center", minHeight: 36, paddingHorizontal: 13 }}>
                <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy(starter, language)}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {/* Hızlı yanıt önerileri — kutu boşken ve odak yokken. Odaklanınca gizlenir ki
          yazmaya başlayınca ekran "zıplamasın" (kayma tek seferde klavye açılışına biner). */}
      {!blockedHere && !blockedByOther && currentConversation.status === "open" && showReplies ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6, paddingHorizontal: 10, paddingVertical: 8 }} style={{ flexGrow: 0, backgroundColor: colors.surface, borderTopColor: colors.line, borderTopWidth: 1, maxHeight: 52 }}>
          <Pressable onPress={() => setBody(translateCopy("Bu ürün için ortak satış yapmak istiyorum; komisyon ve şartları konuşabilir miyiz?", language))} style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderColor: colors.primary, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 12, paddingVertical: 7 }}>
            <MaterialCommunityIcons name="handshake-outline" size={13} color={colors.primaryDark} />
            <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "800" }}>{translateCopy("Ortaklık öner", language)}</Text>
          </Pressable>
          <Pressable onPress={() => setBody(listing ? `${displayListingTitle(listing.title)} için fiyat teklifim: ₺___ (liste: ${moneyIn(listing.price, listing.currency)}). Uygun olur mu?` : translateCopy("Fiyat teklifim: ₺___ — uygun olur mu?", language))} style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 12, paddingVertical: 7 }}>
            <MaterialCommunityIcons name="tag-outline" size={13} color={colors.primaryDark} />
            <Text style={{ color: colors.ink, fontSize: 12, fontWeight: "700" }}>{translateCopy("Fiyat teklifi", language)}</Text>
          </Pressable>
          <Pressable onPress={() => setBody(safeDealDraft)} style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 12, paddingVertical: 7 }}>
            <MaterialCommunityIcons name="shield-check-outline" size={13} color={colors.primaryDark} />
            <Text style={{ color: colors.ink, fontSize: 12, fontWeight: "700" }}>{translateCopy("Güvenli anlaşma", language)}</Text>
          </Pressable>
          {quickReplies.map((reply) => (
            <Pressable key={reply} onPress={() => setBody(reply)} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}>
              <Text style={{ color: colors.ink, fontSize: 12, fontWeight: "700" }}>{translateCopy(reply, language)}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {blockedHere || blockedByOther || currentConversation.status !== "open" ? (
        <View style={{ alignItems: "center", backgroundColor: colors.surface, borderTopColor: colors.line, borderTopWidth: 1, gap: 8, paddingBottom: insets.bottom > 0 ? insets.bottom : 14, paddingHorizontal: 16, paddingTop: 14 }}>
          <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "700", textAlign: "center" }}>{translateCopy(blockedHere ? "Bu kullanıcıyı engelledin. Mesajlaşmak için engeli kaldır." : blockedByOther ? "Bu kullanıcıyla mesajlaşma şu anda mümkün değil. Mesaj geçmişini görüntüleyebilirsin." : "Bu konuşma kapatılmış. Mesaj geçmişini görüntüleyebilirsin.", language)}</Text>
          {blockedHere ? <Pressable accessibilityRole="button" onPress={() => otherId && void unblockUser(otherId)} style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.primary, borderRadius: 10, opacity: pressed ? 0.85 : 1, paddingHorizontal: 18, paddingVertical: 10 })}>
            <Text style={{ color: "#FFFFFF", fontSize: 13.5, fontWeight: "700" }}>{translateCopy("Engeli kaldır", language)}</Text>
          </Pressable> : null}
        </View>
      ) : (
      <>
      {editing ? (
        <View style={{ backgroundColor: colors.surface, borderTopColor: colors.line, borderTopWidth: 1, paddingHorizontal: 10, paddingTop: 8 }}>
          <EditComposerBar original={editing} onCancel={() => { setEditing(null); setBody(""); }} />
        </View>
      ) : null}
      {replyTo && !editing ? (
        <View style={{ backgroundColor: colors.surface, borderTopColor: colors.line, borderTopWidth: 1, paddingHorizontal: 10, paddingTop: 8 }}>
          <ReplyComposerBar replied={replyTo} authorName={replyTo.senderId === currentUser.id ? translateCopy("Sen", language) : otherUser?.name ?? translateCopy("Kullanıcı", language)} onCancel={() => setReplyTo(null)} />
        </View>
      ) : null}
      <View style={{ alignItems: "flex-end", backgroundColor: colors.surface, borderTopColor: replyTo ? colors.surface : colors.line, borderTopWidth: 1, flexDirection: "row", gap: 8, paddingBottom: insets.bottom > 0 ? insets.bottom : 10, paddingHorizontal: 10, paddingTop: 10 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Hazır yanıtlar", language)} accessibilityState={{ expanded: showReplies }} onPress={() => setShowReplies((v) => !v)} style={{ height: 44, width: 36, alignItems: "center", justifyContent: "center" }}><MaterialCommunityIcons name="message-text-outline" size={20} color={showReplies ? colors.primary : colors.muted} /></Pressable>
        <Pressable testID="chat-attach" accessibilityRole="button" accessibilityLabel={translateCopy("Ek gönder", language)} disabled={attachments.busy} onPress={() => setAttachOpen(true)} style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, height: 44, justifyContent: "center", opacity: pressed ? 0.7 : 1, width: 44 })}>
          {attachments.busy ? <ActivityIndicator size="small" color={colors.primary} /> : <MaterialCommunityIcons name="paperclip" size={20} color={colors.muted} />}
        </Pressable>
        <TextInput
          testID="message-composer"
          maxLength={4000}
          accessibilityLabel={translateCopy("Mesaj yaz", language)}
          value={body}
          onChangeText={(t) => { setBody(t); notifyTyping(); }}
          multiline
          numberOfLines={1}
          onFocus={() => { setTimeout(() => scrollRef.current?.scrollToEnd({ animated: false }), 120); }}
          placeholder={attachments.progress ?? translateCopy("Mesaj yaz…", language)}
          placeholderTextColor={colors.muted}
          onContentSizeChange={(e) => { if (Platform.OS === "web") setComposerHeight(Math.max(44, Math.min(120, Math.ceil(e.nativeEvent.contentSize.height) + 2))); }}
          onKeyPress={(e) => {
            // IME bileşimi sürerken Enter adayı onaylar (göndermez); Shift+Enter ve dokunmatik
            // klavyede Enter yeni satırdır (telefonda gönderim düğmeyle).
            if (!isComposerSendKey(e as unknown as Parameters<typeof isComposerSendKey>[0])) return;
            (e as unknown as { preventDefault?: () => void }).preventDefault?.();
            send();
          }}
          style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 22, borderWidth: 1, color: colors.ink, flex: 1, fontSize: Platform.OS === "web" ? 16 : 14, maxHeight: 120, minHeight: 44, minWidth: 0, paddingHorizontal: 16, paddingVertical: 11, ...(Platform.OS === "web" ? { height: composerHeight } : null) }}
        />
        <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Gönder", language)} disabled={!body.trim()} onPress={send} style={({ pressed }) => ({ alignItems: "center", backgroundColor: body.trim() ? colors.primary : colors.line, borderRadius: 999, height: 44, justifyContent: "center", opacity: pressed ? 0.75 : 1, width: 44 })}>
          <MaterialCommunityIcons name="send" size={20} color="#FFFFFF" />
        </Pressable>
      </View>
      </>
      )}

      <AttachSheet visible={attachOpen} onClose={() => setAttachOpen(false)} onPick={(src) => void attachFrom(src)} />
      <MessageActionSheet
        message={actionMsg}
        meId={currentUser.id}
        onClose={() => setActionMsg(null)}
        onReply={(m) => { setEditing(null); setReplyTo(m); }}
        onEdit={(m) => { setReplyTo(null); setEditing(m); setBody(m.body); }}
        onReact={(m, e) => void reactions.toggle(m.id, e)}
        myReaction={actionMsg ? reactions.byMessage.get(actionMsg.id)?.find((r) => r.userId === currentUser.id)?.emoji : undefined}
        onUnsend={(m) => { void unsendMessage(m.id).then((ok) => { if (ok) showToast(translateCopy("Mesaj geri alındı", language)); }); if (replyTo?.id === m.id) setReplyTo(null); }}
      />

      {/* Görsel lightbox: sohbetteki görsele dokununca uygulama içinde tam ekran aç (tarayıcıya atmadan). */}
      <Modal visible={lightboxUri !== null} transparent animationType="fade" onRequestClose={() => setLightboxUri(null)}>
        <Pressable onPress={() => setLightboxUri(null)} style={{ alignItems: "center", backgroundColor: "rgba(0,0,0,0.92)", flex: 1, justifyContent: "center", padding: 16 }}>
          {lightboxUri ? <SafeRemoteImage full uri={lightboxUri} contentFit="contain" style={{ height: "82%", width: "100%" }} /> : null}
          <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Kapat", language)} onPress={() => setLightboxUri(null)} style={{ position: "absolute", right: 18, top: 44 }}>
            <MaterialCommunityIcons name="close-circle" size={34} color="#FFFFFF" />
          </Pressable>
          {lightboxUri ? (
            <Pressable accessibilityRole="button" onPress={() => lightboxUri && void openUrlSafe(lightboxUri)} style={({ pressed }) => ({ alignItems: "center", backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 999, bottom: 34, flexDirection: "row", gap: 6, opacity: pressed ? 0.7 : 1, paddingHorizontal: 16, paddingVertical: 9, position: "absolute" })}>
              <MaterialCommunityIcons name="download" size={16} color="#FFFFFF" />
              <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "800" }}>{translateCopy("Tam boyut / indir", language)}</Text>
            </Pressable>
          ) : null}
        </Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}

// Mesaj baloncukları — memo'lu: yalnız `messages`/`currentUserId`/`language` değişince
// yeniden çizilir (composer yazarken parent re-render'ından etkilenmez → akıcı yazım).
const MessageBubbles = memo(function MessageBubbles({ messages, currentUserId, otherName, language, onRetry, onImagePress, onLongPress, unreadMarkerId, reactions, onReact, highlightId, onJump }: {
  unreadMarkerId?: string;
  reactions: Map<string, Reaction[]>;
  onReact: (messageId: string, emoji: string) => void;
  highlightId: string | null;
  onJump: (id: string | undefined) => void;
  messages: Message[];
  currentUserId: string;
  otherName: string;
  language: "tr" | "en";
  onRetry: (id: string) => void;
  onImagePress: (uri: string) => void;
  onLongPress: (message: Message) => void;
}) {
  const byId = new Map(messages.map((m) => [m.id, m]));
  return (
    <>
      {messages.map((message, i) => {
        const mine = message.senderId === currentUserId;
        const showDay = i === 0 || chatMsgDay(message.createdAt) !== chatMsgDay(messages[i - 1].createdAt);
        const nextMsg = messages[i + 1];
        const prevMsg = messages[i - 1];
        const grouped = Boolean(prevMsg) && prevMsg.senderId === message.senderId && !showDay;
        const lastOfGroup = !nextMsg || nextMsg.senderId !== message.senderId || chatMsgDay(nextMsg.createdAt) !== chatMsgDay(message.createdAt);
        return (
          <View key={message.id} style={{ gap: 6, marginTop: i === 0 ? 0 : showDay ? 6 : grouped ? 2 : 10 }}>
            {showDay ? (
              <View style={{ alignItems: "center", marginVertical: 3 }}>
                <View style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 3 }}>
                  <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "800" }}>{chatDayHeader(chatMsgDay(message.createdAt), language)}</Text>
                </View>
              </View>
            ) : null}
            {message.id === unreadMarkerId ? <UnreadDivider /> : null}
            <View nativeID={`msg-${message.id}`} style={{ alignItems: mine ? "flex-end" : "flex-start", backgroundColor: highlightId === message.id ? JUMP_HIGHLIGHT_BG : "transparent", borderRadius: 12 }}>
              {/* Uzun bas → Yanıtla / Kopyala / Geri al sayfası. */}
              <Pressable testID="chat-bubble" delayLongPress={320} onLongPress={() => onLongPress(message)} accessibilityHint={translateCopy("Seçenekler için basılı tut", language)} style={{ backgroundColor: message.deletedAt ? (mine ? colors.primaryDark : colors.surfaceAlt) : mine ? colors.primary : colors.surface, borderColor: mine ? colors.primary : colors.line, ...bubbleRadius(mine, grouped, lastOfGroup), borderWidth: 1, maxWidth: "82%", overflow: "hidden", paddingHorizontal: message.attachmentType === "image" ? 4 : 13, paddingVertical: message.attachmentType === "image" ? 4 : 8 }}>
                {message.deletedAt ? <UnsentBody mine={mine} /> : null}
                {message.replyToId && !message.deletedAt ? (
                  <ReplyQuote replied={byId.get(message.replyToId)} mine={mine} authorName={byId.get(message.replyToId)?.senderId === currentUserId ? translateCopy("Sen", language) : otherName} onPress={() => onJump(message.replyToId)} />
                ) : null}
                {message.attachmentType === "image" && message.attachmentUrl ? (
                  <Pressable accessibilityRole="imagebutton" accessibilityLabel={translateCopy("Görseli büyüt", language)} onPress={() => message.attachmentUrl && onImagePress(message.attachmentUrl)}>
                    <SafeRemoteImage uri={message.attachmentUrl} accessibilityLabel={translateCopy("Sohbet görseli", language)} contentFit="cover" style={{ backgroundColor: colors.line, borderRadius: 10, height: 160, width: 190, maxWidth: "100%" }} />
                  </Pressable>
                ) : null}
                {message.attachmentType === "file" && message.attachmentUrl ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`${translateCopy("Dosyayı aç", language)}: ${message.attachmentName ?? translateCopy("Dosya", language)}`} onPress={() => message.attachmentUrl && void openUrlSafe(message.attachmentUrl)} style={{ alignItems: "center", flexDirection: "row", gap: 8, paddingVertical: 2 }}>
                    <MaterialCommunityIcons name="file-document-outline" size={22} color={mine ? "#FFFFFF" : colors.primaryDark} />
                    <Text numberOfLines={1} style={{ color: mine ? "#FFFFFF" : colors.ink, flexShrink: 1, fontSize: 12.5, fontWeight: "700", maxWidth: 170 }}>{message.attachmentName ?? translateCopy("Dosya", language)}</Text>
                  </Pressable>
                ) : null}
                {message.body ? (
                  <MessageText text={message.body} mine={mine} style={{ color: mine ? "#FFFFFF" : colors.ink, fontSize: 14, fontWeight: "500", lineHeight: 20, paddingHorizontal: message.attachmentType === "image" ? 8 : 0, paddingTop: message.attachmentType === "image" ? 5 : 0 }} />
                ) : null}
                {lastOfGroup ? (
                  <View style={{ alignItems: "center", alignSelf: "flex-end", flexDirection: "row", gap: 3, marginTop: 3, paddingHorizontal: message.attachmentType === "image" ? 8 : 0, paddingBottom: message.attachmentType === "image" ? 4 : 0 }}>
                    {message.editedAt && !message.deletedAt ? <EditedTag mine={mine} /> : null}
                    <Text selectable style={{ color: mine ? "#DCE7F7" : colors.muted, fontSize: 10, fontWeight: "700" }}>
                      {chatMsgTime(message.createdAt) || shortDate(message.createdAt)}
                    </Text>
                    {mine ? (message.status === "failed"
                      ? <MaterialCommunityIcons name="alert-circle" size={13} color="#FFD9D0" />
                      : <MaterialCommunityIcons name={message.read ? "check-all" : "check"} size={13} color={message.read ? "#FFFFFF" : "#C7D5EC"} />) : null}
                  </View>
                ) : null}
              </Pressable>
              <ReactionChips reactions={reactions.get(message.id)} meId={currentUserId} mine={mine} onToggle={(e) => onReact(message.id, e)} />
              {mine && message.status === "failed" ? (
                <Pressable accessibilityRole="button" onPress={() => onRetry(message.id)} style={({ pressed }) => ({ alignItems: "center", flexDirection: "row", gap: 3, marginTop: 3, opacity: pressed ? 0.7 : 1 })}>
                  <MaterialCommunityIcons name="refresh" size={12} color={colors.accent} />
                  <Text style={{ color: colors.accent, fontSize: 11, fontWeight: "800" }}>{translateCopy("Gönderilemedi · tekrar dene", language)}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        );
      })}
    </>
  );
}, (a, b) => a.messages === b.messages && a.currentUserId === b.currentUserId && a.language === b.language && a.otherName === b.otherName && a.unreadMarkerId === b.unreadMarkerId && a.reactions === b.reactions && a.highlightId === b.highlightId);

function chatMsgTime(createdAt: string) {
  const m = /\d{2}:\d{2}/.exec(createdAt);
  return m ? m[0] : "";
}
function chatMsgDay(createdAt: string) {
  return createdAt.slice(0, 10);
}
function chatDayHeader(day: string, language: "tr" | "en") {
  const today = localToday();
  if (day === today) return language === "en" ? "Today" : "Bugün";
  // "YYYY-MM-DD" doğrudan ayrıştırılır: new Date("YYYY-MM-DD") UTC gece yarısıdır →
  // UTC'nin gerisindeki saat dilimlerinde başlık bir gün ÖNCEYİ gösterirdi.
  const [y, mo, d] = day.split("-").map(Number);
  const months = language === "en"
    ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    : ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
  if (!y || !d || !months[mo - 1]) return day;
  return `${String(d).padStart(2, "0")} ${months[mo - 1]} ${y}`;
}


function contextSeedForReplies(messages: Message[]) {
  const last = messages[messages.length - 1]?.body ?? "";
  const key = searchKey(last);
  if (key.includes("stok")) return "stock";
  if (key.includes("fiyat") || key.includes("ucret")) return "price";
  if (key.includes("kargo") || key.includes("teslim")) return "delivery";
  if (key.includes("komisyon") || key.includes("odeme")) return "payment";
  return "general";
}

function buildQuickReplies(seed: "stock" | "price" | "delivery" | "payment" | "general") {
  if (seed === "stock") return ["Stok bugün güncel.", "Kaç adet düşünüyorsunuz?", "Ürün için hızlı dönüş yapıyorum."];
  if (seed === "price") return ["Fiyat ve komisyon bilgisi ilanda güncel.", "İsterseniz detayları hemen paylaşayım.", "Toplu adet için satıcıyla netleştireyim."];
  if (seed === "delivery") return ["Teslimat bilgisini satıcıyla netleştiriyorum.", "Kargo süresini kontrol edip yazacağım.", "Adres ve teslim notunu paylaşır mısınız?"];
  if (seed === "payment") return ["Komisyon kaydı panelde takip edilecek.", "Ödeme durumu güncellenince haber vereceğim.", "İade süresi bittikten sonra komisyon netleşir."];
  return ["Merhaba, nasıl yardımcı olabilirim?", "Ürünle ilgili detayları hemen paylaşayım.", "Talebi satıcı panelinde takip ediyorum."];
}
