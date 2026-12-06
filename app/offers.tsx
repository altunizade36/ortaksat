import { displayListingTitle } from "@/lib/listing-title";
import {isMobileApp} from "@/lib/mobile-app";
import {MobileOffers} from "@/components/mobile/offers";
import { MaterialCommunityIcons } from "@/components/icons";
import { type Href, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Platform, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";

import { colors } from "@/components/colors";
import { AuthRequired } from "@/components/auth-gate";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { WebContainer } from "@/components/web-container";
import { WebFooter } from "@/components/web-landing";
import { EmptyState, PressLink } from "@/components/ui";
import { PanelLabel, SmallButton } from "@/components/panel-kit";
import { Image } from "expo-image";
import { moneyIn } from "@/lib/format";
import { OfferHistory } from "@/components/offer-history";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useMounted } from "@/lib/layout";
import { shortDate } from "@/lib/locale";
import { showToast } from "@/lib/toast";
import { Alert } from "@/lib/alert";
import type { Offer } from "@/lib/types";
import { useNativeRefresh } from "@/lib/use-native-refresh";
import { useStore } from "@/lib/use-store";

/*
 * TEKLİFLERİM (alıcı tarafı). Satıcının teklif listesi panelinde vardı; alıcının
 * hiç yoktu — 5 ilana teklif veren kullanıcı hepsini tek tek ilan sayfasından
 * bulmak zorundaydı. Karşı teklife yanıt da yalnız ilan sayfasında verilebiliyordu.
 */
const TONE: Record<Offer["status"], { bg: string; line: string; ink: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string }> = {
  pending: { bg: "#FEF3E2", line: colors.gold, ink: "#B54708", icon: "clock-outline", label: "Yanıt bekleniyor" },
  countered: { bg: "#E8EFFE", line: colors.primary, ink: "#1D4ED8", icon: "swap-horizontal", label: "Karşı teklif geldi" },
  accepted: { bg: "#E7F6EC", line: colors.success, ink: "#0F7A3D", icon: "check-decagram", label: "Kabul edildi" },
  rejected: { bg: "#FDECEA", line: colors.accent, ink: "#B42318", icon: "close-circle-outline", label: "Kabul edilmedi" },
  withdrawn: { bg: "#F2F4F7", line: colors.line, ink: "#475467", icon: "undo", label: "Geri çekildi" }
};

function OffersInner() {
  const { language } = useLanguage();
  const router = useRouter();
  const { currentUser, offers, findListing, findUser, buyerOfferAction, startConversation, refreshUserData } = useStore();
  // Teklif durumu UZAKTAN degisir (pending -> countered/accepted): satici karsi teklif
  // verince alici asagi cekip yenileyebilmeli. Yoksa tek care uygulamayi oldurup acmak.
  const { refreshing, onRefresh } = useNativeRefresh(refreshUserData);
  const [busy, setBusy] = useState<string | null>(null);

  const mine = useMemo(
    () => offers
      .filter((o) => o.buyerId === currentUser.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [offers, currentUser.id]
  );
  // Satıcıya GELEN teklifler (uygulamada aynı ekranda "Gelen Teklifler" sekmesi var; web'de yalnız
  // gönderilenler görünüyordu → satıcı burada gelen teklifinden habersiz kalıyordu).
  const incomingPending = offers.filter((o) => o.sellerId === currentUser.id && o.status === "pending").length;
  const incomingTotal = offers.filter((o) => o.sellerId === currentUser.id).length;
  const open = mine.filter((o) => o.status === "pending" || o.status === "countered");
  const closed = mine.filter((o) => o.status !== "pending" && o.status !== "countered");

  const act = async (id: string, action: "withdrawn" | "accept_counter" | "reject_counter") => {
    if (busy) return;
    setBusy(id);
    // try/finally: RPC atarsa `busy` sonsuza dek takılı kalıp TÜM teklif butonlarını kilitliyordu;
    // başarısızlıkta da kullanıcıya hiçbir geri bildirim yoktu.
    try {
      const ok = await buyerOfferAction(id, action);
      if (!ok) showToast(translateCopy("İşlem yapılamadı. Tekrar dene.", language), "info");
    } catch {
      showToast(translateCopy("İşlem yapılamadı. Tekrar dene.", language), "info");
    } finally {
      setBusy(null);
    }
  };

  const renderRow = (o: Offer, idx: number) => {
    const l = findListing(o.listingId);
    const seller = findUser(o.sellerId);
    const t = TONE[o.status];
    // Karşı teklif geldiyse öne çıkan tutar satıcının istediğidir; alıcının teklifi altta üstü çizili.
    const shown = o.status === "countered" ? (o.counterAmount ?? o.amount) : o.amount;
    const confirmAccept = () => Alert.alert(translateCopy("Karşı teklifi kabul et", language), translateCopy("Satıcının karşı teklifi kabul edilsin mi? Kabulden sonra ödeme ve teslimatı satıcıyla doğrudan konuşursun.", language), [{ text: translateCopy("Vazgeç", language), style: "cancel" }, { text: translateCopy("Kabul Et", language), onPress: () => void act(o.id, "accept_counter") }]);
    const confirmReject = () => Alert.alert(translateCopy("Karşı teklifi reddet", language), translateCopy("Karşı teklif reddedilsin mi?", language), [{ text: translateCopy("Vazgeç", language), style: "cancel" }, { text: translateCopy("Reddet", language), style: "destructive", onPress: () => void act(o.id, "reject_counter") }]);
    const confirmWithdraw = () => Alert.alert(translateCopy("Teklifi geri çek", language), translateCopy("Gönderdiğin teklif geri çekilsin mi?", language), [{ text: translateCopy("Vazgeç", language), style: "cancel" }, { text: translateCopy("Geri Çek", language), style: "destructive", onPress: () => void act(o.id, "withdrawn") }]);
    const messageSeller = () => {
      // Otomatik mesaj gönderilmez: sohbet boş açılır, mesajı kullanıcı yazar (bkz. lib/chat-starters.ts).
      const c = startConversation(o.listingId, o.sellerId, "");
      if (c) router.push({ pathname: "/chat/[id]", params: { id: c.id } });
      else showToast(translateCopy("Mesaj başlatılamadı. İlanın veya hesabın durumunu kontrol et.", language), "info");
    };
    const hasActions = o.status === "countered" || o.status === "pending" || o.status === "accepted";
    return (
      <View key={o.id} style={{ borderColor: colors.line, borderTopWidth: idx ? 1 : 0, gap: 10, opacity: busy === o.id ? 0.6 : 1, padding: 12 }}>
        <Pressable accessibilityRole="link" accessibilityLabel={displayListingTitle(l?.title, translateCopy("İlan", language))} onPress={() => router.push({ pathname: "/listing/[id]", params: { id: o.listingId } })} style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
          {l?.image ? (
            <Image source={{ uri: l.imageUrl || l.image }} contentFit="cover" style={{ backgroundColor: colors.line, borderRadius: 8, height: 52, width: 52 }} />
          ) : (
            <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderRadius: 8, height: 52, justifyContent: "center", width: 52 }}><MaterialCommunityIcons name="tag-outline" size={20} color={colors.subtle} /></View>
          )}
          <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 14, fontWeight: "800" }}>{displayListingTitle(l?.title, translateCopy("İlan", language))}</Text>
            <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <View style={{ alignItems: "center", backgroundColor: t.bg, borderRadius: 6, flexDirection: "row", gap: 4, paddingHorizontal: 7, paddingVertical: 2 }}>
                <View style={{ backgroundColor: t.ink, borderRadius: 3, height: 6, width: 6 }} />
                <Text style={{ color: t.ink, fontSize: 11, fontWeight: "800" }}>{translateCopy(t.label, language)}</Text>
              </View>
              <Text numberOfLines={1} style={{ color: colors.muted, flexShrink: 1, fontSize: 12, fontWeight: "600" }}>{[seller?.name, shortDate(o.createdAt)].filter(Boolean).join(" · ")}</Text>
            </View>
          </View>
          <View style={{ alignItems: "flex-end", gap: 1 }}>
            {o.status === "countered" ? <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "700" }}>{translateCopy("Satıcının teklifi", language)}</Text> : null}
            <Text style={{ color: o.status === "rejected" || o.status === "withdrawn" ? colors.muted : colors.ink, fontSize: 15, fontVariant: ["tabular-nums"], fontWeight: "900", textDecorationLine: o.status === "withdrawn" ? "line-through" : "none" }}>{moneyIn(shown, l?.currency)}</Text>
            {o.status === "countered" ? <Text style={{ color: colors.subtle, fontSize: 11.5, fontWeight: "600" }}>{translateCopy("seninki", language)} {moneyIn(o.amount, l?.currency)}</Text> : null}
            {o.status !== "countered" && l && l.price > shown ? <Text style={{ color: colors.subtle, fontSize: 11.5, fontWeight: "600" }}>{translateCopy("ilan", language)} {moneyIn(l.price, l.currency)}</Text> : null}
          </View>
        </Pressable>
        {o.note ? <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 12.5, fontStyle: "italic", lineHeight: 18, paddingLeft: 64 }}>“{o.note}”</Text> : null}
        <OfferHistory listingId={o.listingId} buyerId={o.buyerId} currency={l?.currency} viewer="buyer" indent={64} />
        {hasActions ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingLeft: 64 }}>
            {o.status === "countered" ? <SmallButton primary icon="check" label="Karşı teklifi kabul et" onPress={busy ? () => undefined : confirmAccept} /> : null}
            {o.status === "countered" ? <SmallButton label="Reddet" onPress={busy ? () => undefined : confirmReject} /> : null}
            {o.status === "accepted" ? <SmallButton primary icon="message-text-outline" label="Satıcıyla mesajlaş" onPress={messageSeller} /> : null}
            {o.status === "pending" ? <SmallButton danger icon="undo" label="Teklifi geri çek" onPress={busy ? () => undefined : confirmWithdraw} /> : null}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: 28 }}
      refreshControl={Platform.OS === "web" ? undefined : <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} />}
    >
      <WebContainer>
        {/* Sade başlık + ince bölümler (2026-12-05): eskiden kart içinde başlık, simgeli 3 sayaç kutusu ve kart
            içinde kart vardı; tutarlar durum rengine boyanıyordu (renk çorbası). */}
        <View style={{ alignSelf: "center", gap: 14, maxWidth: 880, paddingHorizontal: 14, paddingVertical: 16, width: "100%" }}>
          <View style={{ gap: 3 }}>
            <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 24, fontWeight: "900", letterSpacing: -0.3 }}>{translateCopy("Tekliflerim", language)}</Text>
            <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600", lineHeight: 18 }}>
              {mine.length ? `${mine.length} ${translateCopy("teklif", language)}${open.length ? ` · ${open.length} ${translateCopy("süren", language)}` : ""} · ` : ""}{translateCopy("OrtakSat para tutmaz; kabul edilen teklifte ödeme ve teslimatı satıcıyla doğrudan yaparsın.", language)}
            </Text>
          </View>

          {incomingTotal > 0 ? (
            <PressLink href={"/seller?tab=teklifler" as Href} accessibilityLabel={translateCopy("Gelen teklifler", language)} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: incomingPending ? "#F7C98B" : colors.line, borderLeftColor: incomingPending ? "#B54708" : colors.line, borderLeftWidth: incomingPending ? 3 : 1, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 10, paddingHorizontal: 12, paddingVertical: 10 }}>
              <MaterialCommunityIcons name="inbox-arrow-down-outline" size={19} color={incomingPending ? "#B54708" : colors.primaryDark} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: colors.ink, fontSize: 13.5, fontWeight: "800" }}>{translateCopy("İlanlarına gelen teklifler", language)}</Text>
                <Text style={{ color: incomingPending ? "#B54708" : colors.muted, fontSize: 12, fontWeight: "700" }}>{incomingPending ? `${incomingPending} ${translateCopy("teklif yanıtını bekliyor", language)}` : `${incomingTotal} ${translateCopy("teklif", language)}`}</Text>
              </View>
              <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Yönet", language)}</Text>
              <MaterialCommunityIcons name="chevron-right" size={18} color={colors.muted} />
            </PressLink>
          ) : null}

          {mine.length === 0 ? (
            <EmptyState
              title={translateCopy("Henüz teklif vermedin", language)}
              body={translateCopy("Beğendiğin ilanın sayfasındaki “Teklif Ver” ile pazarlığa başlayabilirsin.", language)}
              action={{ label: translateCopy("İlanlara göz at", language), href: "/(tabs)/explore", icon: "compass-outline" }}
            />
          ) : null}

          {open.length > 0 ? (
            <View style={{ gap: 8 }}>
              <PanelLabel title="Süren teklifler" count={open.length} />
              <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 12, borderWidth: 1, overflow: "hidden" }}>{open.map(renderRow)}</View>
            </View>
          ) : null}

          {closed.length > 0 ? (
            <View style={{ gap: 8 }}>
              <PanelLabel title="Geçmiş" count={closed.length} />
              <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 12, borderWidth: 1, overflow: "hidden" }}>{closed.map(renderRow)}</View>
            </View>
          ) : null}
        </View>
      </WebContainer>
      <WebFooter />
    </ScrollView>
  );
}

export default function OffersScreen() {
  const { language } = useLanguage();
  const auth = useStore();
  const mounted = useMounted();
  if (!mounted) return <ScreenSkeleton />; // hidrasyon-gate (#418)
  if (!auth.authReady) return <ScreenSkeleton />; // oturum geri-yüklenene kadar bekle (auth-flash önle)
  if (!auth.isAuthenticated) return <AuthRequired title={translateCopy("Tekliflerin için giriş yapın", language)} />;
  return isMobileApp?<MobileOffers/>:<OffersInner />;
}
