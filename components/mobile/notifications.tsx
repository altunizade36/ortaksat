import { useMemo, useRef, useState } from "react";
import { Pressable, RefreshControl, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { MaterialCommunityIcons as Icon } from "@/components/icons";
import { SafeRemoteImage } from "@/components/safe-remote-image";
import { NotificationDetail } from "@/components/notification-detail";
import { SetButton, SetFilters, SetPage, SetSection } from "@/components/settings-kit";
import { showToast } from "@/lib/toast";
import { Alert } from "@/lib/alert";
import { useIsWideWeb } from "@/lib/layout";
import { notificationTarget } from "@/lib/notification-target";
import { useStore } from "@/lib/use-store";
import { useNotificationPaging } from "@/lib/use-notification-paging";
import { useForegroundRefresh } from "@/lib/use-foreground-refresh";
import { notificationDayBucket, notificationMs } from "@/lib/notification-time";
import type { Notification, NotificationType } from "@/lib/types";
import { MobileBottomNav, MobileScreen, IconButton, mobile, ms, type MobileIcon } from "./ui";

/**
 * BİLDİRİMLER — web + uygulama TEK bileşen (Hesabım ayar düzeni, 2026-12-06).
 * Kural: dev başlık kartı / simge karosu / her satırda "Ayrıntıları oku →" yok; gün başlıklı tek çerçeveli liste,
 * okunmamış = kalın başlık + mavi nokta, sil düğmesi satırın İÇİNDE değil yanında (iç içe düğme olmaz).
 */
const ICON: Partial<Record<NotificationType, MobileIcon>> = {
  application: "handshake-outline", lead: "account-clock-outline", sale: "cart-check", message: "message-text-outline", payout: "cash-check",
  review: "star-outline", price_drop: "tag-arrow-down-outline", sold: "cart-remove", follow: "storefront-plus-outline", offer: "swap-horizontal",
  question: "comment-question-outline", saved_search: "bookmark-check-outline", system: "bullhorn-outline"
};
const GROUPS = [
  { key: "all", label: "Tümü" },
  { key: "unread", label: "Okunmamış" },
  { key: "msg", label: "Mesajlar" },
  { key: "partner", label: "Ortaklık" },
  { key: "listing", label: "İlanlar" },
  { key: "system", label: "Duyurular" }
];
const belongs = (n: Notification, f: string) =>
  f === "all" ||
  (f === "unread" && !n.read) ||
  (f === "msg" && ["message", "question"].includes(n.type)) ||
  (f === "partner" && ["application", "lead", "offer", "payout", "sale"].includes(n.type)) ||
  (f === "listing" && ["price_drop", "sold", "review", "follow", "saved_search"].includes(n.type)) ||
  (f === "system" && n.type === "system");
const DAY: Record<string, string> = { today: "Bugün", yesterday: "Dün", week: "Bu hafta", older: "Daha önce" };

/** "14:32" bugün, "Dün", "3 gün önce", "27 Kas" — kısa, Hermes'te yerel ayar çağrısı yok. */
function shortWhen(raw: string) {
  const ms0 = notificationMs(raw);
  if (!ms0) return "";
  const d = new Date(ms0);
  const b = notificationDayBucket(raw);
  if (b === "today") {
    const mins = Math.round((Date.now() - ms0) / 60000);
    return mins < 1 ? "şimdi" : mins < 60 ? `${mins} dk` : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  if (b === "yesterday") return "Dün";
  if (b === "week") return `${Math.max(2, Math.round((Date.now() - ms0) / 86400000))} gün`;
  return `${d.getDate()} ${["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"][d.getMonth()]}`;
}

export function MobileNotifications() {
  const store = useStore(), router = useRouter(), wide = useIsWideWeb();
  useForegroundRefresh(() => store.refreshNotifications().catch(() => {}));
  const [filter, setFilter] = useState("all");
  const [detail, setDetail] = useState<Notification | null>(null);
  const [readingAll, setReadingAll] = useState(false);
  const allLock = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const items = useMemo(() => store.notifications.filter((n) => n.userId === store.currentUser.id).sort((a, b) => notificationMs(b.createdAt) - notificationMs(a.createdAt)), [store.notifications, store.currentUser.id]);
  // Hesap özeti son 200 bildirimi getirir → eskiler sayfalanır, sayılar sunucudan gelir.
  const paging = useNotificationPaging(store.currentUser.id, items);
  const unread = paging.unread;
  const selected = items.filter((n) => belongs(n, filter));
  const ctx = { userId: store.currentUser.id, listings: store.listings, partnerships: store.partnerships, conversations: store.conversations };
  const readIds = items.filter((n) => n.read).map((n) => n.id);

  function open(n: Notification) {
    if (!n.read) void store.markNotificationRead(n.id).then((ok) => { if (!ok) showToast("Okundu bilgisi kaydedilemedi. Tekrar deneyebilirsin."); });
    const target = notificationTarget(n, ctx);
    if (target) router.push(target.href as never); else setDetail(n);
  }
  function removeOne(n: Notification) {
    void store.deleteNotifications([n.id]).then((ok) => showToast(ok ? "Bildirim silindi" : "Bildirim silinemedi. Tekrar dene."));
  }
  function clearRead() {
    if (!readIds.length) return;
    Alert.alert("Okunanları temizle", `${readIds.length} okunmuş bildirim silinecek. Okunmamışlar kalır.`, [
      { text: "Vazgeç", style: "cancel" },
      { text: "Temizle", style: "destructive", onPress: () => { void store.deleteNotifications(readIds).then((ok) => showToast(ok ? "Okunan bildirimler temizlendi" : "Temizlenemedi. Tekrar dene.")); } }
    ]);
  }
  async function markAll() {
    if (allLock.current) return;
    allLock.current = true; setReadingAll(true);
    try {
      // TEK istek. Başarısızsa store iyimser durumu geri alır.
      const ok = await store.markAllNotificationsRead().catch(() => false);
      if (!ok) showToast("Bildirimler okundu işaretlenemedi. Tekrar deneyebilirsin.");
    } finally { allLock.current = false; setReadingAll(false); }
  }
  function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    void store.refreshNotifications().catch(() => showToast("Bildirimler yenilenemedi. Tekrar deneyebilirsin.")).finally(() => setRefreshing(false));
  }

  // Gün grupları (seçili görünüm içinde).
  const sections: Array<{ key: string; rows: Notification[] }> = [];
  for (const n of selected) {
    const k = notificationDayBucket(n.createdAt);
    const last = sections[sections.length - 1];
    if (last && last.key === k) last.rows.push(n); else sections.push({ key: k, rows: [n] });
  }

  const settingsBtn = <IconButton name="cog-outline" label="Bildirim ayarları" onPress={() => router.push("/notification-settings")} />;
  return <>
    <MobileScreen title="Bildirimler" headerShown={wide} right={settingsBtn} bottom={wide ? undefined : <MobileBottomNav />} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <SetPage>
        {!store.authReady ? <Text style={[ms.muted, { paddingVertical: 16 }]}>Hesabın yükleniyor…</Text> : !store.isAuthenticated ? (
          <View style={{ alignItems: "center", gap: 8, paddingHorizontal: 20, paddingVertical: 40 }}>
            <Icon name="bell-outline" size={30} color="#98A2B3" />
            <Text style={{ color: mobile.ink, fontSize: 15, fontWeight: "800" }}>Bildirimlerin için giriş yap</Text>
            <Text style={[ms.muted, { textAlign: "center" }]}>Mesajlarını, ilan güncellemelerini ve ortaklık isteklerini tek yerden takip et.</Text>
            <SetButton primary label="Giriş yap" onPress={() => router.push({ pathname: "/auth", params: { redirect: "/notifications" } })} />
          </View>
        ) : <>
          <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
            <Text style={{ color: mobile.muted, flex: 1, fontSize: 13, minWidth: 120 }}>
              {unread > 0 ? <Text style={{ color: mobile.ink, fontWeight: "800" }}>{unread} okunmamış</Text> : "Hepsi okundu"}
              {paging.total > 0 ? ` · ${paging.total} bildirim` : ""}
            </Text>
            {unread > 0 || readingAll ? <SetButton icon="check-all" label={readingAll ? "İşaretleniyor…" : "Tümünü okundu say"} disabled={readingAll} onPress={() => void markAll()} /> : null}
            {readIds.length > 0 ? <Pressable testID="notif-clear-read" accessibilityRole="button" onPress={clearRead} hitSlop={6}><Text style={{ color: mobile.muted, fontSize: 12.5, fontWeight: "700", textDecorationLine: "underline" }}>Okunanları temizle</Text></Pressable> : null}
          </View>

          <SetFilters
            items={GROUPS.map((g) => ({ key: g.key, label: g.label, count: g.key === "all" ? undefined : g.key === "unread" ? items.filter((n) => !n.read).length : items.filter((n) => belongs(n, g.key)).length }))}
            value={filter}
            onChange={setFilter}
          />

          {sections.map((sec) => (
            <SetSection key={sec.key} title={DAY[sec.key]}>
              {sec.rows.map((n, i) => {
                const target = notificationTarget(n, ctx);
                const listing = n.metadata?.listingId ? store.findListing(n.metadata.listingId) : undefined;
                return (
                  <View key={n.id} style={{ alignItems: "flex-start", backgroundColor: n.read ? "#FFFFFF" : "#F5F8FF", borderTopColor: "#E9EDF3", borderTopWidth: i ? 1 : 0, flexDirection: "row" }}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={n.title}
                      accessibilityHint={target?.label || "Bildirim ayrıntılarını aç"}
                      onPress={() => open(n)}
                      style={({ pressed }) => ({ alignItems: "flex-start", backgroundColor: pressed ? "#EEF3FB" : "transparent", flex: 1, flexDirection: "row", gap: 12, minWidth: 0, paddingLeft: 14, paddingVertical: 12 })}
                    >
                      <View style={{ paddingTop: 1 }}><Icon name={ICON[n.type] ?? "bell-outline"} size={20} color={n.read ? "#5B6B82" : mobile.teal} /></View>
                      <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                        <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                          <Text numberOfLines={1} style={{ color: mobile.ink, flex: 1, fontSize: 14, fontWeight: n.read ? "600" : "800" }}>{n.title}</Text>
                          <Text style={{ color: n.read ? "#8A94A6" : mobile.teal, fontSize: 11.5, fontVariant: ["tabular-nums"], fontWeight: n.read ? "500" : "700" }}>{shortWhen(n.createdAt)}</Text>
                        </View>
                        <Text numberOfLines={2} style={{ color: mobile.muted, fontSize: 12.5, lineHeight: 17 }}>{n.body}</Text>
                      </View>
                      {listing?.image ? <SafeRemoteImage uri={listing.image} style={{ borderRadius: 6, height: 40, width: 40 }} /> : null}
                    </Pressable>
                    <View style={{ alignItems: "center", gap: 2, paddingRight: 6, paddingTop: 8, width: 36 }}>
                      <Pressable testID="notif-delete" accessibilityRole="button" accessibilityLabel="Bildirimi sil" hitSlop={8} onPress={() => removeOne(n)} style={({ pressed }) => ({ alignItems: "center", borderRadius: 999, height: 30, justifyContent: "center", opacity: pressed ? 0.6 : 1, width: 30 })}>
                        <Icon name="close" size={16} color="#98A2B3" />
                      </Pressable>
                      {!n.read ? <View style={{ backgroundColor: mobile.teal, borderRadius: 4, height: 7, width: 7 }} /> : null}
                    </View>
                  </View>
                );
              })}
            </SetSection>
          ))}

          {!selected.length ? (
            <View style={{ alignItems: "center", gap: 6, paddingHorizontal: 20, paddingVertical: 40 }}>
              <Icon name="bell-check-outline" size={30} color="#98A2B3" />
              <Text style={{ color: mobile.ink, fontSize: 15, fontWeight: "800" }}>{!store.accountLoaded ? "Bildirimler yükleniyor…" : items.length ? "Bu görünümde bildirim yok" : "Henüz bildirim yok"}</Text>
              {store.accountLoaded && !items.length ? <Text style={[ms.muted, { textAlign: "center" }]}>Mesajlar, teklifler ve ortaklık gelişmeleri burada görünür.</Text> : null}
            </View>
          ) : null}

          {paging.hasMore || paging.moreError ? (
            <View style={{ alignItems: "center", marginTop: 14 }}>
              <SetButton icon={paging.moreError ? "refresh" : "history"} disabled={paging.loadingMore} label={paging.loadingMore ? "Yükleniyor…" : paging.moreError ? "Yüklenemedi · Tekrar dene" : "Daha eski bildirimler"} onPress={() => void paging.loadMore()} />
            </View>
          ) : null}
        </>}
      </SetPage>
    </MobileScreen>
    <NotificationDetail notification={detail} onClose={() => setDetail(null)} />
  </>;
}
