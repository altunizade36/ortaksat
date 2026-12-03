import { showToast } from "@/lib/toast";
import { Alert } from "@/lib/alert";
import { notificationTarget } from "@/lib/notification-target";
import { NotificationDetail } from "@/components/notification-detail";
import { isMobileApp } from "@/lib/mobile-app";
import { MobileNotifications } from "@/components/mobile/notifications";
import { MaterialCommunityIcons } from "@/components/icons";
import { Link, useRouter, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";

import { AuthRequired } from "@/components/auth-gate";
import { colors } from "@/components/colors";
import { relativeTime } from "@/lib/locale";
import { legacyMuteMigrationPatch, notificationTypeEnabled, notificationTypePatch } from "@/lib/notification-preferences";
import { notificationDate, notificationDayBucket } from "@/lib/notification-time";
import { Card, EmptyState, PrimaryButton, SectionTitle, StatusPill } from "@/components/ui";
import { WebFooter } from "@/components/web-landing";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useNativeRefresh } from "@/lib/use-native-refresh";
import { useIsWideWeb, useMounted } from "@/lib/layout";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import type { NotificationMeta, NotificationType } from "@/lib/types";
import { useStore } from "@/lib/use-store";
import { useNotificationPaging } from "@/lib/use-notification-paging";

const typeIcons: Record<NotificationType, keyof typeof MaterialCommunityIcons.glyphMap> = {
  application: "account-plus",
  lead: "account-clock",
  sale: "cart-check",
  message: "message-text",
  payout: "cash-check",
  review: "star",
  price_drop: "tag-arrow-down",
  sold: "cart-remove",
  follow: "storefront-plus-outline",
  offer: "handshake",
  question: "comment-question-outline",
  saved_search: "bookmark-check",
  system: "bullhorn-outline"
};

const typeMeta: Record<NotificationType, { label: string; tint: string; color: string }> = {
  application: { label: "Başvuru", tint: colors.infoSoft, color: colors.info },
  lead: { label: "Talep", tint: colors.violetSoft, color: colors.violet },
  sale: { label: "Satış", tint: colors.successSoft, color: colors.success },
  message: { label: "Mesaj", tint: colors.primarySoft, color: colors.primaryDark },
  payout: { label: "Komisyon", tint: colors.goldSoft, color: colors.gold },
  review: { label: "Değerlendirme", tint: colors.goldSoft, color: colors.gold },
  price_drop: { label: "Fiyat düştü", tint: colors.primarySoft, color: colors.primaryDark },
  sold: { label: "Satıldı", tint: colors.accentSoft, color: colors.accent },
  follow: { label: "Takip", tint: colors.primarySoft, color: colors.primaryDark },
  offer: { label: "Teklif", tint: colors.goldSoft, color: colors.goldInk },
  question: { label: "Soru", tint: colors.infoSoft, color: colors.info },
  saved_search: { label: "Kayıtlı arama", tint: colors.primarySoft, color: colors.primaryDark },
  system: { label: "Duyuru", tint: colors.accentSoft, color: colors.accent }
};

type DeskNotif = { id: string; type: NotificationType; title: string; body: string; createdAt: string; group: "Bugün" | "Bu hafta" | "Daha önce"; real: boolean; metadata?: NotificationMeta };


export default function NotificationsScreen() {
  return isMobileApp ? <MobileNotifications /> : <NotificationsScreenLegacy />;
}

function NotificationsScreenLegacy() {
  const { language } = useLanguage();
  const { isAuthenticated, authReady, accountLoaded } = useStore();
  const mounted = useMounted();
  if (!mounted) return <ScreenSkeleton />; // hidrasyon-gate (#418)
  if (!authReady) return <ScreenSkeleton />; // oturum geri-yüklenene kadar bekle (auth-flash önle)
  if (!isAuthenticated) {
    return <AuthRequired title={translateCopy("Bildirimlerin için giriş yap", language)} body={translateCopy("Başvuru, satış ve mesaj bildirimlerin hesabına özeldir; görmek için giriş yapman gerekir.", language)} />;
  }
  // Hesap verisi (bildirimler) yüklenmeden "Bildirim yok" YALANINI flaşlama.
  if (!accountLoaded) return <ScreenSkeleton />;
  return <NotificationsScreenInner />;
}

function NotificationsScreenInner() {
  const { language } = useLanguage();
  const { conversations, currentUser, listings, deleteNotifications, markAllNotificationsRead, markNotificationRead, notifications, partnerships, refreshNotifications, savePreferences, setEmailNotifications } = useStore();
  const { refreshing, onRefresh } = useNativeRefresh(async () => { try { await refreshNotifications(); } catch { showToast(translateCopy("Bildirimler yenilenemedi. Tekrar deneyebilirsin.", language)); } });
  const router = useRouter();
  const isWideWeb = useIsWideWeb();

  // Bildirime tıklayınca gidilecek hedef — ROL DUYARLI:
  //  • İlanın sahibi (satıcı) isem → satıcı panelinde ilgili ilanı aç (?focus=)
  //  • Ortaklığın ortağı isem → ortak panelinde ilgili ortaklığı öne al (?focus=)
  //  • Değilsem → ilan detayına git. Metadata yoksa null (sadece okundu işaretlenir).
  const [detail, setDetail] = useState<{title: string; body: string; createdAt: string} | null>(null);
  // Hedef + bağlantı etiketi TEK kaynaktan (notificationTarget). Eskiden etiket ayrı bir tahminle
  // ("listingId var mı / mesaj mı") üretiliyordu → teklif/ortaklık/kazanç bildirimi "İlana git →"
  // derken başka sayfaya gidiyor, hedefi olmayan bildirim ise yine "İlana git →" gösteriyordu.
  const targetFor = (meta?: NotificationMeta, type?: NotificationType) => notificationTarget({type: type || "system", metadata: meta}, {userId: currentUser.id, listings, partnerships, conversations});
  const hrefForMeta = (meta?: NotificationMeta, type?: NotificationType): Href | null => targetFor(meta, type)?.href as Href || null;
  const myNotifications = notifications.filter((notification) => notification.userId === currentUser.id);
  const unreadCount = myNotifications.filter((notification) => !notification.read).length;
  // Sayfalama + sunucudaki gerçek toplam/okunmamış (hesap özeti yalnız son 200 bildirimi getirir).
  const paging = useNotificationPaging(currentUser.id, myNotifications);
  const olderButton = paging.hasMore || paging.moreError ? (
    <View style={{ alignItems: "center", paddingVertical: 12 }}>
      <Pressable accessibilityRole="button" disabled={paging.loadingMore} onPress={() => void paging.loadMore()} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, minHeight: 42, paddingHorizontal: 18 }}>
        <MaterialCommunityIcons name={paging.moreError ? "refresh" : "history"} size={16} color={colors.primaryDark} />
        <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "800" }}>{paging.loadingMore ? translateCopy("Yükleniyor…", language) : paging.moreError ? translateCopy("Yüklenemedi · Tekrar dene", language) : translateCopy("Daha eski bildirimler", language)}</Text>
      </Pressable>
    </View>
  ) : null;

  const [tab, setTab] = useState<"all" | "unread" | NotificationType>("all");
  const [readingAll, setReadingAll] = useState(false);
  const allLock = useRef(false);
  const p0 = currentUser.preferences ?? {};
  const failToast = () => showToast(translateCopy("Bildirim tercihi kaydedilemedi. Tekrar dene.", language));
  // Değerler HER ZAMAN store'daki tercihten türetilir (Bildirim Ayarları ekranında yapılan
  // değişiklik bu ekrana, buradaki değişiklik oraya anında yansır). `pending` yalnız kayıt
  // sürerken iyimser değeri tutar; kayıt bitince (başarı/hata) silinir → hata = otomatik geri alma.
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const allOff = (pending.push ?? p0.notify_all_off !== true) === false;
  const prefs: Record<string, boolean> = {
    push: pending.push ?? p0.notify_all_off !== true,
    email: pending.email ?? currentUser.emailNotifications !== false,
    sms: false,
    whatsapp: false
  };
  const saving = useRef(false);
  const settle = (key: string, write: Promise<boolean>) => {
    saving.current = true;
    void write.then((ok) => { if (!ok) failToast(); }).catch(failToast)
      .finally(() => { saving.current = false; setPending((s) => { const next = { ...s }; delete next[key]; return next; }); });
  };
  // "email" gerçek bir sunucu tercihidir (profiles.email_notifications → e-posta tetikleyicisi
  // onu okur). "push" = `notify_all_off` (uygulama-içi üretim + push bunu okur).
  const togglePref = (key: string) => {
    // Tercih kaydı artık sunucuda anahtar bazında birleştirilir (store.savePreferences yalnız değişen
    // anahtarı yollar) → eşzamanlı kayıtlar birbirini ezmez. Kilit yalnız çift dokunuşu yutmak için duruyor.
    if (saving.current) return;
    const v = !prefs[key];
    setPending((s) => ({ ...s, [key]: v }));
    settle(key, key === "email" ? setEmailNotifications(v) : savePreferences({ notify_all_off: !v }));
  };
  // Tür bazında aç/kapat — SUNUCUNUN okuduğu `notify_type_<tür>` anahtarına yazar (Bildirim
  // Ayarları ekranıyla AYNI anahtar). Eskiden burası yalnız istemcide listeyi gizleyen
  // `notif_mute_<tür>` yazıyordu: tür "kapalı" görünürken push/e-posta/uygulama-içi üretim
  // sürüyor, diğer ekran da açık gösteriyordu. Eski anahtar yalnız geri-uyum için OKUNUR.
  const typeOn = (tp: NotificationType) => pending[`type:${tp}`] ?? notificationTypeEnabled(p0, tp);
  const mutes = {} as Record<NotificationType, boolean>;
  (Object.keys(typeMeta) as NotificationType[]).forEach((tp) => { mutes[tp] = !typeOn(tp); });
  const toggleMute = (tp: NotificationType) => {
    const key = `type:${tp}`;
    if (allOff || saving.current) return;
    const enable = mutes[tp];
    setPending((s) => ({ ...s, [key]: enable }));
    settle(key, savePreferences(notificationTypePatch(p0, tp, enable)));
  };
  // Eski "sustur" seçimlerini bir kez sunucu anahtarına taşı → seçim push/e-postada da geçerli olur.
  const migratedFor = useRef<string | null>(null);
  useEffect(() => {
    if (migratedFor.current === currentUser.id) return;
    migratedFor.current = currentUser.id;
    const patch = legacyMuteMigrationPatch(currentUser.preferences ?? {});
    if (!Object.keys(patch).length) return;
    saving.current = true;
    void savePreferences(patch).catch(() => false).finally(() => { saving.current = false; });
  }, [currentUser.id, currentUser.preferences, savePreferences]);
  // Kapatılan tür artık ÜRETİLMEZ; daha önce gelmiş olanlar listede kalır (eskiden gizleniyordu →
  // başlıktaki okunmamış rozeti görünmeyen satırları sayıyor ve hiç temizlenemiyordu).
  // Telefon görünümü de masaüstü/uygulama gibi tür + okunmamış süzgecini kullanır (eskiden süzgeç yoktu).
  const visibleNotifications = myNotifications.filter((n) => tab === "all" ? true : tab === "unread" ? !n.read : n.type === tab);
  const presentTypes = (Object.keys(typeMeta) as NotificationType[]).filter((tp) => myNotifications.some((n) => n.type === tp));
  // Kanal tercihleri (uygulama-içi/e-posta aktif; SMS/WhatsApp yakında) — hem
  // masaüstü hem mobil kullanır (eskiden yalnız masaüstünde render ediliyordu).
  const prefRows: Array<{ key: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; sub: string; available: boolean }> = [
    { key: "push", icon: "bell-ring-outline", label: "Uygulama içi bildirim", sub: "Talep, satış, mesaj, ortaklık — anlık", available: true },
    { key: "email", icon: "email-outline", label: "E-posta bildirimleri", sub: "Talep, satış, mesaj ve ortaklık olaylarında e-posta", available: true },
    { key: "sms", icon: "message-badge-outline", label: "SMS", sub: "Yakında", available: false },
    { key: "whatsapp", icon: "whatsapp", label: "WhatsApp", sub: "Yakında", available: false }
  ];

  function markRead(id: string) {
    void markNotificationRead(id).then(ok => { if (!ok) showToast(translateCopy("Okundu bilgisi kaydedilemedi. Tekrar deneyebilirsin.", language)); });
  }
  // Tekil sil + okunanları temizle (sunucu: "users delete own notifications" politikası). Başarısızsa geri gelir.
  const readIds = myNotifications.filter((n) => n.read).map((n) => n.id);
  const [clearing, setClearing] = useState(false);
  function removeOne(id: string) {
    void deleteNotifications([id]).then((ok) => showToast(translateCopy(ok ? "Bildirim silindi" : "Bildirim silinemedi. Tekrar dene.", language)));
  }
  function clearRead() {
    if (!readIds.length || clearing) return;
    Alert.alert(translateCopy("Okunanları temizle", language), translateCopy("Okunmuş bildirimlerin silinecek. Okunmamışlar kalır.", language), [
      { text: translateCopy("Vazgeç", language), style: "cancel" },
      { text: translateCopy("Temizle", language), style: "destructive", onPress: () => { setClearing(true); void deleteNotifications(readIds).then((ok) => showToast(translateCopy(ok ? "Okunan bildirimler temizlendi" : "Temizlenemedi. Tekrar dene.", language))).finally(() => setClearing(false)); } }
    ]);
  }
  const clearReadButton = readIds.length > 0 ? (
    <Pressable testID="notif-clear-read" accessibilityRole="button" accessibilityLabel={translateCopy("Okunanları temizle", language)} disabled={clearing} onPress={clearRead} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, opacity: clearing ? 0.5 : 1, paddingHorizontal: 12, paddingVertical: 7 })}>
      <MaterialCommunityIcons name="broom" size={16} color={colors.muted} />
      <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Okunanları temizle", language)}</Text>
    </Pressable>
  ) : null;
  const deleteButton = (id: string) => (
    <Pressable testID="notif-delete" accessibilityRole="button" accessibilityLabel={translateCopy("Bildirimi sil", language)} hitSlop={8} onPress={(e) => { (e as unknown as { stopPropagation?: () => void }).stopPropagation?.(); removeOne(id); }} style={({ pressed }) => ({ alignItems: "center", alignSelf: "flex-start", borderRadius: 999, height: 32, justifyContent: "center", opacity: pressed ? 0.6 : 1, width: 32 })}>
      <MaterialCommunityIcons name="trash-can-outline" size={18} color={colors.subtle} />
    </Pressable>
  );
  async function markAll() {
    if (allLock.current) return;
    allLock.current = true; setReadingAll(true);
    try {
      // TEK istek (eskiden bildirim başına ayrı istek atılıyordu). Başarısızsa store iyimser durumu geri alır.
      const ok = await markAllNotificationsRead().catch(() => false);
      if (!ok) showToast(translateCopy("Bildirimler okundu işaretlenemedi. Tekrar deneyebilirsin.", language));
    } finally { allLock.current = false; setReadingAll(false); }
  }

  if (isWideWeb) {
    // Yerel takvim gününe göre grupla; saat dilimsiz realtime damgası da doğru okunur
    // (Date.parse onu Safari'de NaN → her şey "Daha önce", Chrome'da 3 saat ileri okuyordu).
    const dateGroup = (createdAt: string): DeskNotif["group"] => {
      const bucket = notificationDayBucket(createdAt);
      return bucket === "today" ? "Bugün" : bucket === "older" ? "Daha önce" : "Bu hafta";
    };
    const realDesk: DeskNotif[] = myNotifications.map((n) => ({
      id: n.id, type: n.type, title: n.title, body: n.body, createdAt: n.createdAt, group: dateGroup(n.createdAt), real: true, metadata: n.metadata
    }));
    // YALNIZCA gerçek bildirimler — sahte/örnek veri yok (eski SAMPLE dizisi tamamen kaldırıldı,
    // önizlemede bile). Bildirim yoksa gerçek boş-durum gösterilir.
    const all: DeskNotif[] = realDesk;
    const isRead = (n: DeskNotif) => !!notifications.find((x) => x.id === n.id)?.read;
    const totalUnread = all.filter((n) => !isRead(n)).length;

    const counts: Record<NotificationType, number> = { application: 0, lead: 0, sale: 0, message: 0, payout: 0, review: 0, price_drop: 0, sold: 0, follow: 0, offer: 0, question: 0, saved_search: 0, system: 0 };
    all.forEach((n) => { counts[n.type] += 1; });

    const tabs: Array<{ key: typeof tab; label: string; count: number }> = [
      { key: "all", label: translateCopy("Tümü", language), count: all.length },
      { key: "unread", label: translateCopy("Okunmamış", language), count: totalUnread },
      { key: "application", label: translateCopy("Başvurular", language), count: counts.application },
      { key: "lead", label: translateCopy("Talepler", language), count: counts.lead },
      { key: "sale", label: translateCopy("Satışlar", language), count: counts.sale },
      { key: "payout", label: translateCopy("Komisyon", language), count: counts.payout },
      { key: "message", label: translateCopy("Mesajlar", language), count: counts.message }
    ];

    const filtered = all.filter((n) => tab === "all" ? true : tab === "unread" ? !isRead(n) : n.type === tab);
    const groups: Array<DeskNotif["group"]> = ["Bugün", "Bu hafta", "Daha önce"];

    const openDesk = (n: DeskNotif) => {
      markRead(n.id);
      const href = hrefForMeta(n.metadata, n.type);
      if (href) router.push(href); else setDetail(n);
    };

    // Dürüst kanal durumu: yalnızca uygulama içi bildirim gerçek zamanlı çalışır.
    // E-posta yalnızca hesap/güvenlik (doğrulama, şifre) için kullanılır; olay-bazlı
    // e-posta/SMS/WhatsApp bildirimi henüz yok → "Yakında" olarak dürüstçe gösterilir.

    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" showsVerticalScrollIndicator={false} contentContainerStyle={{ backgroundColor: colors.background, flexGrow: 1, paddingBottom: 0 }} style={{ backgroundColor: colors.background }}>
        <View style={{ alignSelf: "center", gap: 16, maxWidth: 1280, paddingHorizontal: 20, paddingTop: 16, width: "100%" }}>
        <View style={{ alignItems: "flex-end", flexDirection: "row", gap: 12 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ color: colors.ink, fontSize: 26, fontWeight: "900" }}>{translateCopy("Bildirimler", language)}</Text>
            <Text style={{ color: colors.muted, fontSize: 14, fontWeight: "600" }}>{translateCopy("Başvuru, talep, satış ve komisyon hareketlerinin tümünü buradan takip et.", language)}</Text>
          </View>
          <PrimaryButton tone="secondary" disabled={refreshing} onPress={() => void onRefresh()}>{translateCopy(refreshing ? "Yenileniyor…" : "Bildirimleri Yenile", language)}</PrimaryButton>
          <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Tümünü okundu işaretle", language)} accessibilityState={{ disabled: readingAll || totalUnread === 0 }} disabled={readingAll || totalUnread === 0} onPress={() => void markAll()} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 7, opacity: readingAll || totalUnread === 0 ? 0.5 : 1, paddingHorizontal: 14, paddingVertical: 9 })}>
            <MaterialCommunityIcons name="check-all" size={17} color={colors.primaryDark} />
            <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "800" }}>{translateCopy("Tümünü okundu işaretle", language)}</Text>
          </Pressable>
          {clearReadButton}
          <Link href="/notification-settings" asChild>
            <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Ayarlar", language)} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1, height: 38, justifyContent: "center", width: 40 }}>
              <MaterialCommunityIcons name="cog-outline" size={19} color={colors.muted} />
            </Pressable>
          </Link>
        </View>

        <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {tabs.map((t) => {
            const on = tab === t.key;
            return (
              <Pressable key={t.key} onPress={() => setTab(t.key)} style={{ alignItems: "center", backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 13, paddingVertical: 8 }}>
                <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12.5, fontWeight: "800" }}>{t.label}</Text>
                <Text style={{ color: on ? "rgba(255,255,255,0.85)" : colors.muted, fontSize: 11, fontWeight: "800" }}>({t.count})</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ alignItems: "flex-start", flexDirection: "row", gap: 20 }}>
          <View style={{ flex: 1, gap: 16, minWidth: 0 }}>
            {filtered.length === 0 ? (
              <EmptyState title={translateCopy("Bildirim yok", language)} body={translateCopy("Bu filtreye uygun bildirim bulunmuyor. Yeni hareketler burada görünecek.", language)} mascot="mobile" />
            ) : null}
            {groups.map((g) => {
              const items = filtered.filter((n) => n.group === g);
              if (items.length === 0) return null;
              return (
                <View key={g} style={{ gap: 10 }}>
                  <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "900", letterSpacing: 0.4, textTransform: "uppercase" }}>{translateCopy(g, language)}</Text>
                  <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, overflow: "hidden" }}>
                    {items.map((n, idx) => {
                      const read = isRead(n);
                      const meta = typeMeta[n.type] ?? { label: translateCopy("Bildirim", language), tint: colors.infoSoft, color: colors.info };
                      const target = targetFor(n.metadata, n.type);
                      return (
                        <Pressable key={n.id} accessibilityRole="button" accessibilityLabel={target ? `${n.title} — ${translateCopy(target.label, language)}` : n.title} onPress={() => openDesk(n)} style={({ pressed }) => ({ backgroundColor: pressed ? colors.surfaceAlt : read ? colors.surface : colors.primarySoft + "55", borderTopColor: colors.line, borderTopWidth: idx === 0 ? 0 : 1, flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 14 })}>
                          <View style={{ alignItems: "center", backgroundColor: meta.tint, borderRadius: 12, height: 44, justifyContent: "center", width: 44 }}>
                            <MaterialCommunityIcons name={typeIcons[n.type] ?? "bell-outline"} size={22} color={meta.color} />
                          </View>
                          <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
                            <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                              <View style={{ backgroundColor: meta.tint, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                                <Text style={{ color: meta.color, fontSize: 10.5, fontWeight: "900" }}>{translateCopy(meta.label, language)}</Text>
                              </View>
                              <Text numberOfLines={1} style={{ color: colors.ink, flex: 1, fontSize: 14.5, fontWeight: "900" }}>{translateCopy(n.title, language)}</Text>
                              {!read ? <View style={{ backgroundColor: colors.accent, borderRadius: 999, height: 9, width: 9 }} /> : null}
                            </View>
                            <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "500", lineHeight: 19 }}>{translateCopy(n.body, language)}</Text>
                            <View style={{ alignItems: "center", flexDirection: "row", gap: 10, marginTop: 2 }}>
                              <Text style={{ color: colors.subtle, fontSize: 12, fontWeight: "600" }}>{relativeTime(notificationDate(n.createdAt) ?? n.createdAt)}</Text>
                              <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "800" }}>{translateCopy(target ? target.label : "Ayrıntıları oku", language)} →</Text>
                            </View>
                          </View>
                          {n.real ? deleteButton(n.id) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              );
            })}
            {olderButton}
          </View>

          {/* Sidebar */}
          <View style={{ gap: 16, width: 300 }}>
            <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 12, padding: 16 }}>
              <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900" }}>{translateCopy("Özet", language)}</Text>
              <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
                <View style={{ alignItems: "center", backgroundColor: colors.accentSoft, borderRadius: 12, flex: 1, paddingVertical: 12 }}>
                  <Text style={{ color: colors.accent, fontSize: 22, fontWeight: "900" }}>{paging.unread}</Text>
                  <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "700" }}>{translateCopy("Okunmamış", language)}</Text>
                </View>
                <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderRadius: 12, flex: 1, paddingVertical: 12 }}>
                  <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "900" }}>{paging.total}</Text>
                  <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "700" }}>{translateCopy("Toplam", language)}</Text>
                </View>
              </View>
              {(Object.keys(typeMeta) as NotificationType[]).map((t) => {
                const meta = typeMeta[t];
                return (
                  <Pressable key={t} onPress={() => setTab(t)} style={{ alignItems: "center", flexDirection: "row", gap: 10, paddingVertical: 4 }}>
                    <View style={{ alignItems: "center", backgroundColor: meta.tint, borderRadius: 8, height: 30, justifyContent: "center", width: 30 }}>
                      <MaterialCommunityIcons name={typeIcons[t]} size={16} color={meta.color} />
                    </View>
                    <Text style={{ color: colors.ink, flex: 1, fontSize: 13, fontWeight: "700" }}>{translateCopy(meta.label, language)}</Text>
                    <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "800" }}>{counts[t]}</Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 12, padding: 16 }}>
              <View style={{ alignItems: "center", flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900" }}>{translateCopy("Bildirim tercihleri", language)}</Text>
                <Link href="/notification-settings" asChild>
                  <Pressable><Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "800" }}>{translateCopy("Tümü", language)}</Text></Pressable>
                </Link>
              </View>
              {prefRows.map((p) => (
                <View key={p.key} style={{ alignItems: "center", flexDirection: "row", gap: 10, opacity: p.available ? 1 : 0.7 }}>
                  <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderRadius: 8, height: 34, justifyContent: "center", width: 34 }}>
                    <MaterialCommunityIcons name={p.icon} size={18} color={colors.muted} />
                  </View>
                  <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
                    <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy(p.label, language)}</Text>
                    <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600" }}>{translateCopy(p.sub, language)}</Text>
                  </View>
                  {p.available ? (
                    <Pressable accessibilityRole="switch" aria-checked={!!prefs[p.key]} accessibilityState={{ checked: !!prefs[p.key] }} accessibilityLabel={translateCopy(p.label, language)} onPress={() => togglePref(p.key)} style={{ alignItems: prefs[p.key] ? "flex-end" : "flex-start", backgroundColor: prefs[p.key] ? colors.primary : colors.line, borderRadius: 999, height: 22, justifyContent: "center", paddingHorizontal: 2, width: 40 }}>
                      <View style={{ backgroundColor: "#FFFFFF", borderRadius: 999, height: 18, width: 18 }} />
                    </Pressable>
                  ) : (
                    <View style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 3 }}>
                      <Text style={{ color: colors.subtle, fontSize: 10.5, fontWeight: "800" }}>{translateCopy("Yakında", language)}</Text>
                    </View>
                  )}
                </View>
              ))}

              <View style={{ backgroundColor: colors.line, height: 1, marginVertical: 4 }} />
              <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>{translateCopy("Bildirim türleri", language)}</Text>
              {(Object.keys(typeMeta) as NotificationType[]).map((tp) => (
                <View key={tp} style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
                  <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderRadius: 8, height: 34, justifyContent: "center", width: 34 }}>
                    <MaterialCommunityIcons name={typeIcons[tp]} size={18} color={mutes[tp] ? colors.subtle : typeMeta[tp].color} />
                  </View>
                  <Text style={{ color: mutes[tp] ? colors.muted : colors.ink, flex: 1, fontSize: 13, fontWeight: "700" }}>{translateCopy(typeMeta[tp].label, language)}</Text>
                  <Pressable accessibilityRole="switch" aria-checked={!mutes[tp] && !allOff} accessibilityState={{ checked: !mutes[tp] && !allOff, disabled: allOff }} accessibilityLabel={`${translateCopy(typeMeta[tp].label, language)} ${translateCopy("bildirimleri", language)}`} disabled={allOff} onPress={() => toggleMute(tp)} style={{ alignItems: mutes[tp] || allOff ? "flex-start" : "flex-end", backgroundColor: mutes[tp] || allOff ? colors.line : colors.primary, borderRadius: 999, height: 22, justifyContent: "center", opacity: allOff ? 0.5 : 1, paddingHorizontal: 2, width: 40 }}>
                    <View style={{ backgroundColor: "#FFFFFF", borderRadius: 999, height: 18, width: 18 }} />
                  </Pressable>
                </View>
              ))}
            </View>

            <View style={{ backgroundColor: colors.primaryDark, borderRadius: 16, gap: 8, padding: 18 }}>
              <MaterialCommunityIcons name="handshake" size={26} color="#FFFFFF" />
              <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "900" }}>{translateCopy("Daha çok kazan", language)}</Text>
              <Text style={{ color: "rgba(255,255,255,0.85)", fontSize: 12.5, fontWeight: "600", lineHeight: 18 }}>{translateCopy("Yüksek komisyonlu ilanları keşfet, paylaş ve her satıştan kazan.", language)}</Text>
              <Link href="/partner" asChild>
                <Pressable style={{ alignItems: "center", backgroundColor: "#FFFFFF", borderRadius: 10, marginTop: 4, paddingVertical: 10 }}>
                  <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "900" }}>{translateCopy("Fırsatları gör", language)}</Text>
                </Pressable>
              </Link>
            </View>
          </View>
        </View>
        </View>

        <WebFooter /><NotificationDetail notification={detail} onClose={() => setDetail(null)} />
      </ScrollView>
    );
  }

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ flexGrow: 1, gap: 14, maxWidth: 920, marginHorizontal: "auto", padding: 12, paddingBottom: 0, width: "100%" }} refreshControl={Platform.OS === "web" ? undefined : <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} />}>
      <Card>
        <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
          <View style={{ alignItems: "center", backgroundColor: colors.infoSoft, borderRadius: 8, height: 50, justifyContent: "center", width: 50 }}>
            <MaterialCommunityIcons name="bell-ring" size={26} color={colors.info} />
          </View>
          <View style={{ flex: 1, gap: 5 }}>
            <Text selectable style={{ color: colors.ink, fontSize: 22, fontWeight: "900" }}>
              {translateCopy("Bildirimler", language)}
            </Text>
            <Text selectable style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>
              {translateCopy("Ortak başvurusu, müşteri talebi, satış ve komisyon hareketlerini burada takip et.", language)}
            </Text>
          </View>
        </View>
        <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 }}>
          <PrimaryButton tone="secondary" disabled={refreshing} onPress={() => void onRefresh()}>{translateCopy(refreshing ? "Yenileniyor…" : "Bildirimleri Yenile", language)}</PrimaryButton>
          <StatusPill label={`${paging.unread} ${translateCopy("okunmamış", language)}`} tone={paging.unread ? "warning" : "success"} />
          <StatusPill label={`${paging.total} ${translateCopy("toplam", language)}`} />
          {/* Mobilde "tümünü okundu işaretle" YOKTU (yalnız masaüstünde) → kullanıcı okunmamış
              rozetini temizlemek için tek tek açmak zorundaydı. Masaüstü davranışıyla parite. */}
          {unreadCount > 0 ? (
            <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Tümünü okundu işaretle", language)} disabled={readingAll} onPress={() => void markAll()} style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 999, flexDirection: "row", gap: 6, opacity: readingAll ? 0.5 : 1, paddingHorizontal: 12, paddingVertical: 7 }}>
              <MaterialCommunityIcons name="check-all" size={16} color={colors.primaryDark} />
              <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Tümünü okundu işaretle", language)}</Text>
            </Pressable>
          ) : null}
          {clearReadButton}
        </View>
      </Card>

      {/* Sıra: önce bildirim listesi, sonra ayar kartları. Eskiden telefonda bildirimler iki ayar
          kartının (16 satır) ALTINDA kalıyor, "Son bildirimler" başlığı da listesinden kopuk duruyordu. */}
      <SectionTitle title={translateCopy("Son bildirimler", language)} action={`${visibleNotifications.length}`} />
      {myNotifications.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 7, paddingRight: 8 }}>
          {([["all", translateCopy("Tümü", language)], ["unread", translateCopy("Okunmamış", language)], ...presentTypes.map((tp) => [tp, translateCopy(typeMeta[tp].label, language)])] as Array<[typeof tab, string]>).map(([key, label]) => {
            const on = tab === key;
            return (
              <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setTab(key)} style={{ backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, justifyContent: "center", minHeight: 38, paddingHorizontal: 14 }}>
                <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12.5, fontWeight: "800" }}>{label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {visibleNotifications.length === 0 ? <EmptyState title={translateCopy("Bildirim yok", language)} body={translateCopy("Yeni ortaklık, talep, satış ve ödeme hareketleri burada görünecek.", language)} action={{ label: translateCopy("Ürünleri keşfet", language), href: "/explore", icon: "compass-outline" }} mascot="mobile" /> : null}

      {visibleNotifications.map((notification) => {
        const href = hrefForMeta(notification.metadata, notification.type);
        const meta = typeMeta[notification.type] ?? { label: translateCopy("Bildirim", language), tint: colors.infoSoft, color: colors.info };
        const target = targetFor(notification.metadata, notification.type);
        const read = notification.read;
        const openMobile = () => {
          if (!notification.read) markRead(notification.id);
          if (href) router.push(href); else setDetail(notification);
        };
        return (
          <Pressable
            key={notification.id}
            accessibilityRole="button"
            accessibilityLabel={href ? `${notification.title} — ${translateCopy("aç", language)}` : notification.title}
            onPress={openMobile}
            style={({ pressed }) => ({
              backgroundColor: pressed ? colors.surfaceAlt : read ? colors.surface : colors.primarySoft + "44",
              borderColor: read ? colors.line : colors.primary,
              borderRadius: 14,
              borderWidth: 1,
              flexDirection: "row",
              gap: 11,
              padding: 13
            })}
          >
            {/* Renkli tür ikon çipi (masaüstü paritesi) */}
            <View style={{ alignItems: "center", backgroundColor: meta.tint, borderRadius: 12, height: 44, justifyContent: "center", width: 44 }}>
              <MaterialCommunityIcons name={typeIcons[notification.type] ?? "bell-outline"} size={22} color={meta.color} />
            </View>
            <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
              <View style={{ alignItems: "center", flexDirection: "row", gap: 7 }}>
                <View style={{ backgroundColor: meta.tint, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                  <Text style={{ color: meta.color, fontSize: 10, fontWeight: "900" }}>{translateCopy(meta.label, language)}</Text>
                </View>
                {!read ? <View style={{ backgroundColor: colors.accent, borderRadius: 999, height: 8, width: 8 }} /> : null}
                <View style={{ flex: 1 }} />
                <Text style={{ color: colors.subtle, fontSize: 11.5, fontWeight: "600" }}>{relativeTime(notificationDate(notification.createdAt) ?? notification.createdAt)}</Text>
              </View>
              <Text selectable style={{ color: colors.ink, fontSize: 14.5, fontWeight: "900", lineHeight: 19 }}>{translateCopy(notification.title, language)}</Text>
              <Text selectable style={{ color: colors.muted, fontSize: 12.5, fontWeight: "500", lineHeight: 18 }}>{translateCopy(notification.body, language)}</Text>
              <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "800", marginTop: 1 }}>{translateCopy(target ? target.label : "Ayrıntıları oku", language)} →</Text>
            </View>
            {deleteButton(notification.id)}
          </Pressable>
        );
      })}
      {olderButton}

      {/* Bildirim kanalları (mobil) — push/e-posta aç-kapa; eskiden yalnız masaüstündeydi. */}
      <Card>
        <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "900", marginBottom: 4 }}>{translateCopy("Bildirim kanalları", language)}</Text>
        {prefRows.map((p) => (
          <View key={p.key} style={{ alignItems: "center", flexDirection: "row", gap: 10, opacity: p.available ? 1 : 0.7, paddingVertical: 8 }}>
            <MaterialCommunityIcons name={p.icon} size={18} color={colors.muted} />
            <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
              <Text style={{ color: colors.ink, fontSize: 13.5, fontWeight: "700" }}>{translateCopy(p.label, language)}</Text>
              <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600" }}>{translateCopy(p.sub, language)}</Text>
            </View>
            {p.available ? (
              <Pressable accessibilityRole="switch" aria-checked={!!prefs[p.key]} accessibilityState={{ checked: !!prefs[p.key] }} accessibilityLabel={translateCopy(p.label, language)} hitSlop={8} onPress={() => togglePref(p.key)} style={{ alignItems: prefs[p.key] ? "flex-end" : "flex-start", backgroundColor: prefs[p.key] ? colors.primary : colors.line, borderRadius: 999, height: 22, justifyContent: "center", paddingHorizontal: 2, width: 40 }}>
                <View style={{ backgroundColor: "#FFFFFF", borderRadius: 999, height: 18, width: 18 }} />
              </Pressable>
            ) : (
              <View style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 3 }}>
                <Text style={{ color: colors.subtle, fontSize: 10.5, fontWeight: "800" }}>{translateCopy("Yakında", language)}</Text>
              </View>
            )}
          </View>
        ))}
      </Card>

      {/* Tür bazında sustur */}
      <Card>
        <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "900", marginBottom: 4 }}>{translateCopy("Bildirim türleri", language)}</Text>
        <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "600", marginBottom: 6 }}>{translateCopy(allOff ? "Tüm bildirimler kapalı. Türleri seçmek için önce uygulama içi bildirimi aç." : "Kapattığın türde yeni bildirim, push ve e-posta gönderilmez. Daha önce gelenler listede kalır.", language)}</Text>
        {(Object.keys(typeMeta) as NotificationType[]).map((tp) => (
          <Pressable key={tp} accessibilityRole="switch" aria-checked={!mutes[tp] && !allOff} accessibilityState={{ checked: !mutes[tp] && !allOff, disabled: allOff }} accessibilityLabel={`${translateCopy(typeMeta[tp].label, language)} ${translateCopy("bildirimleri", language)}`} disabled={allOff} onPress={() => toggleMute(tp)} style={{ alignItems: "center", flexDirection: "row", gap: 10, minHeight: 44, opacity: allOff ? 0.5 : 1, paddingVertical: 8 }}>
            <MaterialCommunityIcons name={typeIcons[tp]} size={18} color={mutes[tp] ? colors.subtle : typeMeta[tp].color} />
            <Text style={{ color: mutes[tp] ? colors.muted : colors.ink, flex: 1, fontSize: 13.5, fontWeight: "700" }}>{translateCopy(typeMeta[tp].label, language)}</Text>
            <View style={{ alignItems: mutes[tp] || allOff ? "flex-start" : "flex-end", backgroundColor: mutes[tp] || allOff ? colors.line : colors.primary, borderRadius: 999, height: 22, justifyContent: "center", paddingHorizontal: 2, width: 40 }}>
              <View style={{ backgroundColor: "#FFFFFF", borderRadius: 999, height: 18, width: 18 }} />
            </View>
          </Pressable>
        ))}
      </Card>
      <WebFooter /><NotificationDetail notification={detail} onClose={() => setDetail(null)} />
    </ScrollView>
  );
}
