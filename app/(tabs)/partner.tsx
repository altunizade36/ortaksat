import { PartnerInvitesPanel } from "@/components/partner-invites";
import { HorizontalScroll } from "@/components/horizontal-scroll";
import { CompactFooter } from "@/components/compact-footer";
import { displayListingTitle } from "@/lib/listing-title";
import { isMobileApp } from "@/lib/mobile-app";
import { MobileProfile } from "@/components/mobile/profile";
import { MobilePartnershipHub } from "@/components/mobile/partnership-hub";
﻿import { MaterialCommunityIcons } from "@/components/icons";
import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import { Link, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from "react-native";

import { Alert } from "@/lib/alert";
import { isCountedSale } from "@/lib/commission-buckets";
import { showToast } from "@/lib/toast";
import { openUrlSafe } from "@/lib/link";
import { shareOrCopy } from "@/lib/share";

import { Mascot } from "@/components/brand/Mascot";
import { AnchoredDropdown, useAnchor } from "@/components/anchored-dropdown";
import { colors } from "@/components/colors";
import { SaleReviewForm } from "@/components/reviews/sale-review-form";
import { Seo } from "@/components/seo";
import { DisputeModal } from "@/components/dispute-modal";
import { LegalDisclaimerCollapsible } from "@/components/legal-disclaimer";
import { MiniBarChart } from "@/components/mini-bar-chart";
import { PartnerLeaderboard } from "@/components/partner-leaderboard";
import { PartnerTier } from "@/components/partner-tier";
import { QuickStart } from "@/components/quick-start";
import { SafeRemoteImage } from "@/components/safe-remote-image";
import { Card, EmptyState, Metric, PrimaryButton, SectionTitle, StatusPill } from "@/components/ui";
import { AgreementCard, DisputeNote } from "@/components/agreement-card";
import { adDisclosureLine, commissionAmount, commissionText, listingShareTemplates, money, moneyIn, productUrl } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { loadClickCounts } from "@/lib/live-service";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useNativeRefresh } from "@/lib/use-native-refresh";
import { useIsWideWeb, useMounted } from "@/lib/layout";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { searchKey } from "@/lib/locale";
import { displayText } from "@/lib/text";
import type { Lead, LeadSource, LeadStatus, Listing, Partnership, PurchaseIntent, Sale, SaleStatus, User } from "@/lib/types";
import { setChatDraft } from "@/lib/chat-starters";
import { useStore } from "@/lib/use-store";
import { saleStatusLabels } from "@/lib/status-labels";
import { NativeAdvancedFrame } from "@/components/mobile/advanced-frame";
import { WebContainer } from "@/components/web-container";

// Tek kaynak: lib/status-labels.ts (mobil kazanç ekranı ve Kazançlarım ile aynı etiketler).
const saleLabels: Record<SaleStatus, string> = saleStatusLabels;

const sourceLabels: Record<LeadSource, string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  web: "Web",
  phone: "Telefon"
};

const intentLabels: Record<PurchaseIntent, string> = {
  hot: "Sıcak",
  warm: "Ilık",
  cold: "Soğuk"
};

type PartnerFilter = "all" | "active" | "pending" | "earning";

// İlan konumundan il adını çıkarır: "İstanbul / Bayrampaşa" → "İstanbul" (bölgesel eşleşme için).
function provinceOf(location: string): string {
  return (location || "").split("/")[0].trim();
}

export default function PartnerScreen() {
  // Hidrasyon-gate: SSG (verisiz) ↔ istemci (girişli, veri dolu) render'ı arasındaki
  // React #418 metin uyuşmazlığını gider; mount'a kadar iskelet.
  const mounted = useMounted();
  const params = useLocalSearchParams<{ view?: string }>();
  if (!mounted) return <ScreenSkeleton />;
  if (params.view !== "advanced") return <MobilePartnershipHub />;
  // Native ayrıntılı panel: başlık geçmişe bağlı kalmasın (bkz. NativeAdvancedFrame).
  if (isMobileApp) return <NativeAdvancedFrame title="Satış ve Kazanç Yönetimi" hubParams><PartnerScreenInner /></NativeAdvancedFrame>;
  return <PartnerScreenInner />;
}

function PartnerScreenInner() {
  const { authError, canReviewSale, createSaleReview, currentUser, findUser, isAuthenticated, joinListing, leads, leavePartnership, listings, partnerships, refreshMarketplace, refreshUserData, sales, startConversation, updateLeadStatus, updateSaleStatus, users } = useStore();
  const { refreshing, onRefresh } = useNativeRefresh(() => Promise.all([refreshMarketplace(), refreshUserData()]));
  const { language, t } = useLanguage();
  const router = useRouter();
  const isWideWeb = useIsWideWeb();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PartnerFilter>("all");
  const [disputeSaleId, setDisputeSaleId] = useState<string | null>(null);
  const [tab, setTab] = useState<"all" | "pending" | "active" | "earning" | "links">("all");
  const [oppCategory, setOppCategory] = useState("");
  const [oppCommission, setOppCommission] = useState(0);
  const [oppCity, setOppCity] = useState("");
  const [oppNearMe, setOppNearMe] = useState(false); // "Şehrindeki fırsatlar" — il-seviye eşleşme (user.city)
  const [oppStock, setOppStock] = useState("");
  const [oppGuven, setOppGuven] = useState("");
  const [oppSort, setOppSort] = useState<"recommended" | "commission" | "stock" | "rating" | "new">("recommended");
  const [oppVisible, setOppVisible] = useState(8);
  const [showHow, setShowHow] = useState(false); // "Nasıl çalışır" onboarding açık/kapalı — varsayılan KAPALI (sade, fırsatlar öne çıksın)
  // Bildirim derin-linki (?focus=<listingId>): ilgili ortaklığı "Aktif" sekmesinde öne al.
  // Menü derin-linki (?tab=pending|active|earning|links): ilgili sekmeyi aç.
  const params = useLocalSearchParams<{ focus?: string; tab?: string }>();
  const focusId = Array.isArray(params.focus) ? params.focus[0] : params.focus;
  const tabParam = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  // ?focus geldiğinde odaklı ortaklığın DURUMUNA göre sekme seç: aktifse "Aktif ortaklıklar",
  // değilse (reddedilen/bekleyen/ayrılınan…) "Başvurduğum ilanlar". Eskiden HEP "active" → masaüstünde
  // "reddedildi" bildirimi aktif sekmeye düşüp red satırı GÖRÜNMÜYORDU (red nedeni + tekrar-başvur erişilmez).
  const focusIsActive = focusId ? partnerships.some((p) => p.partnerId === currentUser.id && p.listingId === focusId && p.status === "active") : false;
  useEffect(() => { if (focusId) setTab(focusIsActive ? "active" : "pending"); }, [focusId, focusIsActive]);
  useEffect(() => {
    if (tabParam && ["all", "pending", "active", "earning", "links"].includes(tabParam)) setTab(tabParam as typeof tab);
  }, [tabParam]);
  const focusFirst = (a: { listingId: string }, b: { listingId: string }) => (focusId ? (a.listingId === focusId ? -1 : b.listingId === focusId ? 1 : 0) : 0);
  const myPartnerships = partnerships.filter((partnership) => partnership.partnerId === currentUser.id);
  const myCity = currentUser.city ?? ""; // bölgesel "Şehrindeki fırsatlar" filtresi için
  // Y12: tıklama (referral_clicks) verisi GERİ AÇILDI. K1, tıklamayı KURCALANAMAZ + partner-özel
  // okunur yaptı (record_referral_click RPC + "rc partner reads own clicks" RLS) → huni artık
  // GÜVENİLİR: Tıklama → Talep → Satış → Kazanç. loadClickCounts yalnız KENDİ partnership'lerini okur.
  const idsKey = myPartnerships.map((p) => p.id).sort().join(",");
  const [clickCounts, setClickCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    const ids = idsKey ? idsKey.split(",") : [];
    if (ids.length === 0) { setClickCounts({}); return; }
    let alive = true;
    void loadClickCounts(ids).then((c) => { if (alive) setClickCounts(c); });
    return () => { alive = false; };
  }, [idsKey]);
  const activePartnerships = myPartnerships.filter((item) => item.status === "active").slice().sort(focusFirst);
  const pendingPartnerships = myPartnerships.filter((item) => item.status === "pending");
  // Başvuru SONUÇLARI (reddedilen/ayrılınan/tamamlanan/engellenen): masaüstünde HİÇBİR sekme
  // göstermiyordu → red bildirimi ölü-uçtu. "Başvurduğum ilanlar" sekmesinde beklemedekilerin
  // altında gösterilir (renderPartnershipCard red nedenini + uygunsa "Tekrar başvur"ı zaten çizer).
  const pastPartnerships = myPartnerships.filter((item) => !["active", "pending"].includes(item.status)).slice().sort(focusFirst);
  const applicationPartnerships = [...pendingPartnerships, ...pastPartnerships];
  const mySales = sales.filter((sale) => myPartnerships.some((partnership) => partnership.id === sale.partnershipId));
  const waiting = mySales.filter((sale) => sale.status === "pending" || sale.status === "return_pending" || sale.status === "disputed").reduce((sum, sale) => sum + sale.commissionAmount, 0);
  const approved = mySales.filter((sale) => sale.status === "approved" || sale.status === "seller_paid").reduce((sum, sale) => sum + sale.commissionAmount, 0);
  const paid = mySales.filter((sale) => sale.status === "paid").reduce((sum, sale) => sum + sale.commissionAmount, 0);
  // useMemo: her render yeni referans, leadSeries + funnel'ı boşa tetikliyordu. Stable store-dep.
  const myBroughtLeads = useMemo(() => {
    const set = new Set(partnerships.filter((p) => p.partnerId === currentUser.id).map((p) => p.id));
    return leads.filter((l) => l.partnershipId && set.has(l.partnershipId));
  }, [leads, partnerships, currentUser.id]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Son 14 gün · getirdiğin talep (gerçek createdAt; istemci-only render).
  const leadSeries = useMemo(() => {
    const now = new Date();
    const out: Array<{ label: string; value: number }> = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      out.push({ label: `${d.getDate()}.${d.getMonth() + 1}`, value: myBroughtLeads.filter((l) => (l.createdAt ?? "").slice(0, 10) === key).length });
    }
    return out;
  }, [myBroughtLeads]);
  // İçgörü hunisi (Faz "c"): Tıklama → Talep → Satış → Kazanç + dönüşüm oranları.
  const funnelEarn = waiting + approved + paid;
  const totalClicks = Object.values(clickCounts).reduce((sum, n) => sum + n, 0);
  const buyerConfirmedCount = mySales.filter((s) => s.buyerConfirmedAt || s.buyerConfirmStatus === "confirmed").length;
  const funnelCard = (mounted && (mySales.length > 0 || myBroughtLeads.length > 0 || totalClicks > 0)) ? (
    <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 12, padding: 16 }}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
        <MaterialCommunityIcons name="chart-timeline-variant" size={18} color={colors.primaryDark} />
        <Text style={{ color: colors.ink, flex: 1, fontSize: 15, fontWeight: "900" }}>{translateCopy("Performansın", language)}</Text>
        <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "700" }}>{buyerConfirmedCount} {translateCopy("alıcı onaylı", language)}</Text>
      </View>
      <View style={{ alignItems: "stretch", flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {[
          { icon: "cursor-default-click-outline" as const, label: translateCopy("Tıklama", language), value: `${totalClicks}`, rate: null as string | null },
          { icon: "phone-in-talk-outline" as const, label: translateCopy("Talep", language), value: `${myBroughtLeads.length}`, rate: totalClicks > 0 ? `%${Math.min(100, Math.round((myBroughtLeads.length / totalClicks) * 100))}` : null },
          { icon: "cart-check" as const, label: translateCopy("Satış", language), value: `${mySales.length}`, rate: myBroughtLeads.length > 0 ? `%${Math.min(100, Math.round((mySales.length / myBroughtLeads.length) * 100))}` : null },
          { icon: "cash-multiple" as const, label: translateCopy("Kazanç", language), value: money(funnelEarn), rate: null }
        ].map((s, i) => (
          <View key={s.label} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 12, borderWidth: 1, flexBasis: 130, flexGrow: 1, gap: 4, minWidth: 0, padding: 12 }}>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
              <MaterialCommunityIcons name={s.icon} size={15} color={colors.primaryDark} />
              <Text style={{ color: colors.muted, flex: 1, fontSize: 11.5, fontWeight: "800" }}>{s.label}</Text>
              {s.rate ? <Text style={{ color: colors.success, fontSize: 10.5, fontWeight: "900" }}>{s.rate}</Text> : (i > 0 ? <MaterialCommunityIcons name="arrow-right" size={12} color={colors.subtle} /> : null)}
            </View>
            <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 18, fontWeight: "900" }}>{s.value}</Text>
          </View>
        ))}
      </View>
    </View>
  ) : null;

  const tokens = searchKey(query).split(" ").filter(Boolean);
  const visiblePartnerships = myPartnerships.filter((partnership) => {
    const listing = listings.find((item) => item.id === partnership.listingId);
    const listingSales = mySales.filter((sale) => sale.partnershipId === partnership.id);
    if (filter === "active" && partnership.status !== "active") return false;
    if (filter === "pending" && partnership.status !== "pending") return false;
    if (filter === "earning" && listingSales.length === 0) return false;
    if (tokens.length === 0) return true;
    const haystack = searchKey([listing?.title, listing?.category, listing?.location, partnership.note, partnership.shareChannel, partnership.audience].filter(Boolean).join(" "));
    return tokens.every((token) => haystack.includes(token));
  }).sort(focusFirst);

  // Ortaklık fırsatları: başkalarının TÜM aktif ilanları (herkese açık, global).
  // Reddedilenler HARİÇ: reddedilen bir başvuru fırsat listesinde "Ortak" (pasif) gösterip
  // tekrar başvuruyu engelliyordu; joinListing yeniden-açmayı destekliyor.
  // Sonlandırılan/tamamlanan (cancelled/completed) ortaklıklar da HARİÇ: joinListing bunları da
  // yeniden açar (REOPENABLE); eskiden "Ortak" (pasif) görünüp yeniden katılım engelleniyordu.
  // Durum da taşınır: bekleyen başvuru "Ortak" değil "Bekliyor", engellenen "Kapalı" görünür.
  const joinedStatus = new Map<string, Partnership["status"]>(myPartnerships.filter((p) => p.status === "active" || p.status === "pending" || p.status === "blocked").map((p) => [p.listingId, p.status]));
  // "Sadece davetle" ilanlar fırsat listesinde gösterilmez — bunlara yalnızca
  // satıcının paylaştığı davet linkiyle ortak olunabilir.
  // ÖRNEK/vitrin (demo) ilanlar ortaklığa KAPALI (joinListing engeller) → fırsat listesinden
  // de çıkarılır; aksi halde "Ortak ol" → çıkmaz ("örnek ilan, ortaklık kapalı"). Gerçek ürünler
  // eklendiğinde burada görünür ve çalışır.
  // useMemo: her render yeni referans üretilirse aşağıdaki 4 useMemo (ranked/mobile/kategori/
  // şehir) BOŞA çalışır (dep hep değişir). Stable store-dep'leriyle memoize → hepsi düzelir.
  const allOpportunities = useMemo(() => listings.filter((l) => l.status === "active" && l.ownerId !== currentUser.id && l.partnershipMode !== "invite" && l.partnershipMode !== "none" && !l.demo), [listings, currentUser.id]);
  // Mobil liste (filtre paneli yok): en iyi fırsatlar önce — doğrulanmış/öne çıkan, sonra komisyon.
  const rankedOpportunities = useMemo(() => allOpportunities.slice().sort((a, b) => {
    const av = (a.featured ? 2 : 0) + ((findUser(a.ownerId)?.verifiedIdentity || findUser(a.ownerId)?.verifiedPhone) ? 1 : 0);
    const bv = (b.featured ? 2 : 0) + ((findUser(b.ownerId)?.verifiedIdentity || findUser(b.ownerId)?.verifiedPhone) ? 1 : 0);
    return bv - av || commissionAmount(b) - commissionAmount(a);
  }), [allOpportunities, findUser]);

  // Mobil fırsat filtresi/sıralaması — masaüstü toolbar'ıyla BİREBİR aynı 5 filtre
  // (kategori/komisyon/şehir/stok/güven) + 5 sıralama. Eskiden mobil YALNIZ oppCommission+
  // oppSort uyguluyordu → kategori/şehir/stok/güven mobilde hiç işe yaramıyordu.
  const mobileOpportunities = useMemo(() => {
    return allOpportunities.filter((l) => {
      if (oppCategory && l.category !== oppCategory) return false;
      if (oppCommission > 0) {
        const effRate = l.commissionType === "rate" ? l.commissionValue : (l.price > 0 ? (l.commissionValue / l.price) * 100 : 0);
        if (effRate < oppCommission) return false;
      }
      if (oppCity && l.location !== oppCity) return false;
      if (oppNearMe && myCity && provinceOf(l.location) !== myCity) return false;
      if (oppStock === "in" && l.stockCount <= 0) return false;
      if (oppStock === "low" && (l.stockCount > 5 || l.stockCount <= 0)) return false;
      if (oppGuven) {
        const r = findUser(l.ownerId)?.rating ?? 0;
        if (oppGuven === "high" && r < 4.7) return false;
        if (oppGuven === "mid" && (r < 4.3 || r >= 4.7)) return false;
      }
      return true;
    }).sort((a, b) => {
      if (oppSort === "commission") return commissionAmount(b) - commissionAmount(a);
      if (oppSort === "stock") return b.stockCount - a.stockCount;
      if (oppSort === "rating") return (findUser(b.ownerId)?.rating ?? 0) - (findUser(a.ownerId)?.rating ?? 0);
      if (oppSort === "new") return b.createdAt.localeCompare(a.createdAt);
      const av = (a.featured ? 2 : 0) + ((findUser(a.ownerId)?.verifiedIdentity || findUser(a.ownerId)?.verifiedPhone) ? 1 : 0);
      const bv = (b.featured ? 2 : 0) + ((findUser(b.ownerId)?.verifiedIdentity || findUser(b.ownerId)?.verifiedPhone) ? 1 : 0);
      return bv - av || commissionAmount(b) - commissionAmount(a);
    });
  }, [allOpportunities, oppCategory, oppCommission, oppCity, oppNearMe, myCity, oppStock, oppGuven, oppSort, findUser]);

  // Kategori/şehir seçenekleri artık BİLEŞEN düzeyinde (mobil dropdown'lar da kullansın;
  // eskiden yalnız isWideWeb dalında tanımlıydı).
  const oppCategoryOptions = useMemo(() => Array.from(new Set(allOpportunities.map((l) => l.category))).sort((a, b) => a.localeCompare(b, "tr")), [allOpportunities]);
  const oppCityOptions = useMemo(() => Array.from(new Set(allOpportunities.map((l) => l.location))).sort((a, b) => a.localeCompare(b, "tr")), [allOpportunities]);

  async function onJoin(listingId: string) {
    // Anonim: girişe yönlendir (dönüşte ilana gelir) — alert'te tıkanma yok.
    if (!isAuthenticated) { router.push({ pathname: "/auth", params: { redirect: `/listing/${listingId}` } }); return; }
    const listing = listings.find((l) => l.id === listingId);
    // Onay/davet modu: satıcı gerçek başvuru bilgisi görmeli — uydurma sabit metin
    // GÖNDERME. Kullanıcıyı ilan detayındaki gerçek başvuru formuna yönlendir
    // (kanal/erişim/kitle/handle alanları orada doldurulur).
    if (listing && listing.partnershipMode !== "open") {
      router.push({ pathname: "/listing/[id]", params: { id: listingId, apply: "1" } });
      return;
    }
    // Açık mod: başvuru gerekmez, anında ortak ol.
    const result = await joinListing(listingId);
    const ok = Boolean(result);
    if (ok) haptic.success(); else haptic.warning();
    // DEĞER ANI (MODEL): ortak ürünü KENDİ YÖNTEMİYLE tanıtır — zorunlu link/takip YOK.
    // Ortak olunca "nasıl kazanılır"ı anlat; istersen ürün sayfasını (düz link, takip yok) paylaş.
    if (ok && result?.status === "active") {
      const listing = listings.find((l) => l.id === listingId);
      Alert.alert(
        translateCopy("Ortak oldun 🎉", language),
        translateCopy("Artık bu ürünü kendi yönteminle tanıtabilirsin — sosyal medyanda, çevrende veya müşterilerine. Sattığında satıcıya haber ver; komisyonun kaydedilir.", language),
        [
          { text: translateCopy("Tamam", language), style: "cancel" },
          { text: translateCopy("Ürünü paylaş", language), onPress: () => { if (listing) void shareProduct(listing); } }
        ]
      );
      return;
    }
    Alert.alert(
      translateCopy(ok ? "Talep gönderildi" : "İşlem yapılamadı", language),
      translateCopy(ok ? "Satıcı onayından sonra ortak olursun; ürünü kendi yönteminle tanıtabilirsin." : (authError ?? "Kendi ilanına ortak olamazsın, giriş yapman gerekir veya ilan aktif değil."), language)
    );
  }

  async function copyText(label: string, text: string) {
    try {
      await Clipboard.setStringAsync(text);
      Alert.alert(translateCopy("Kopyala", language), language === "en" ? `${translateCopy(label, language)} copied to clipboard.` : `${label} panoya kopyalandı.`);
    } catch {
      Alert.alert(translateCopy("Kopyalanamadı", language), text);
    }
  }

  // Ürünü paylaş: DÜZ ürün sayfası linki (referans/takip YOK). Ortak ürünü kendi yöntemiyle
  // tanıtır; platform yalnız ürün sayfasını paylaşmayı kolaylaştırır — tıklama takibi yapmaz.
  async function shareProduct(listing: Listing) {
    const url = productUrl(listing);
    const pitch = listing.salesPitch?.[0] ? `\n${listing.salesPitch[0]}` : "";
    // Ortak komisyon karşılığı paylaşıyor → reklam bildirimi metnin başında (zorunlu).
    const disclosure = adDisclosureLine(findUser(listing.ownerId)?.name);
    const r = await shareOrCopy({ title: displayListingTitle(listing.title), message: `${disclosure}\n${displayListingTitle(listing.title)} — ${moneyIn(listing.price, listing.currency)}${pitch}\n${url}`, url });
    if (r === "copied") showToast(translateCopy("Bağlantı kopyalandı", language));
  }
  // Eski imza korunur (çağrı yerleri); refCode YOK SAYILIR (link/takip modeli kaldırıldı).
  async function sharePartnership(listingId: string, _refCode?: string) {
    const listing = listings.find((item) => item.id === listingId);
    if (listing) await shareProduct(listing);
  }

  async function openWhatsapp(listingId: string, _refCode?: string) {
    const listing = listings.find((item) => item.id === listingId);
    if (!listing) return;
    const url = productUrl(listing);
    const text = encodeURIComponent(`${adDisclosureLine(findUser(listing.ownerId)?.name)}\n${displayListingTitle(listing.title)} — ${moneyIn(listing.price, listing.currency)}\n${url}`);
    await openUrlSafe(`https://wa.me/?text=${text}`);
  }

  // (Üçüncü parametre — ilan başlığı — çağıranların imzası için duruyor; artık mesaja yazılmıyor.)
  function messageSeller(listingId: string, sellerId: string, _title?: string) {
    // Otomatik mesaj gönderilmez: sohbet boş açılır, mesajı kullanıcı yazar (bkz. lib/chat-starters.ts).
    const conversation = startConversation(listingId, sellerId, "");
    if (conversation) router.push({ pathname: "/chat/[id]", params: { id: conversation.id } });
  }

  // Satışı ortak bildirir: satışı yalnız satıcı sisteme ekler; ortak, kendi yöntemiyle yaptığı
  // satışı satıcıya bildirip komisyonun başlatılmasını ister (karşılıklı anlaşma → güven döngüsü).
  function claimSale(listingId: string, sellerId: string, title: string) {
    const seller = findUser(sellerId);
    // Satış bildirimi metni GÖNDERİLMEZ; sohbetin yazı kutusuna taslak olarak konur, ortak okuyup düzenleyerek gönderir.
    const conversation = startConversation(listingId, sellerId, "");
    if (conversation) {
      setChatDraft(conversation.id, `Merhaba${seller ? ` ${seller.name}` : ""}, "${title}" ürününe bir müşteri getirdim ve satış gerçekleşti. Satışı sisteme ekleyip komisyonumu başlatır mısın? Alıcı ve tutar bilgisini paylaşabilirim.`);
      router.push({ pathname: "/chat/[id]", params: { id: conversation.id } });
    }
  }

  // Ortaklık kartı aksiyonları (hem mobil hem masaüstü aynı kartı kullanır).
  // "Ödemeyi Aldım" komisyonu kesin olarak kapatır (geri alınamaz) → onay + sonuç bildirimi.
  // Eskiden tek dokunuşta 'paid' yazılıyor, başarılı/başarısız hiçbir geri bildirim verilmiyordu.
  function confirmReceived(saleId: string, status?: SaleStatus) {
    const current = status ?? sales.find((x) => x.id === saleId)?.status;
    Alert.alert(
      translateCopy(current === "disputed" ? "Anlaşmazlık çözüldü mü?" : "Ödemeyi aldın mı?", language),
      translateCopy("Onaylarsan komisyon “Ödendi” olarak kapanır ve bu işlem geri alınamaz.", language),
      [
        { text: translateCopy("Vazgeç", language), style: "cancel" },
        { text: translateCopy("Evet, aldım", language), onPress: () => { void updateSaleStatus(saleId, "paid").then((ok) => showToast(translateCopy(ok ? "Komisyon ödendi olarak kapandı." : "İşlem kaydedilemedi. Bağlantını kontrol edip tekrar dene.", language), ok ? "success" : "info")); } }
      ]
    );
  }

  const partnershipActions: PartnershipCardActions = {
    copy: copyText,
    whatsapp: openWhatsapp,
    share: sharePartnership,
    messageSeller,
    claimSale,
    updateLeadStatus,
    updateSaleStatus: (saleId: string, status: SaleStatus, reason?: string) => { if (status === "paid") confirmReceived(saleId); else void updateSaleStatus(saleId, status, reason); },
    dispute: (saleId: string) => setDisputeSaleId(saleId),
    reapply: onJoin,
    leave: (partnershipId: string, title: string) => {
      Alert.alert(
        translateCopy("Ortaklıktan ayrıl", language),
        `"${title}" ${translateCopy("ilanındaki ortaklıktan ayrılmak istediğine emin misin? Bu ürünü artık ortak olarak tanıtamazsın. Kazanılmış komisyonların korunur.", language)}`,
        [
          { text: translateCopy("Vazgeç", language), style: "cancel" },
          { text: translateCopy("Ayrıl", language), style: "destructive", onPress: () => leavePartnership(partnershipId) }
        ]
      );
    },
    // Onay bekleyen başvuruyu geri çekme (sunucu: leave_partnership → 'withdrawn').
    withdraw: (partnershipId: string, title: string) => {
      Alert.alert(
        translateCopy("Başvuruyu geri çek", language),
        `"${title}" ${translateCopy("ilanına yaptığın ortaklık başvurusunu geri çekmek istediğine emin misin? İstersen daha sonra yeniden başvurabilirsin.", language)}`,
        [
          { text: translateCopy("Vazgeç", language), style: "cancel" },
          { text: translateCopy("Geri çek", language), style: "destructive", onPress: () => { void leavePartnership(partnershipId).then((ok) => { if (ok) showToast(translateCopy("Başvurun geri çekildi.", language)); }); } }
        ]
      );
    }
  };
  const renderPartnershipCard = (partnership: Partnership) => {
    const listing = listings.find((item) => item.id === partnership.listingId);
    if (!listing) return null;
    return (
      <PartnershipCard
        key={partnership.id}
        listing={listing}
        partnership={partnership}
        listingLeads={leads.filter((lead) => lead.partnershipId === partnership.id)}
        listingSales={mySales.filter((sale) => sale.partnershipId === partnership.id)}
        clickCount={clickCounts[partnership.id] ?? 0}
        canReviewSale={canReviewSale}
        createSaleReview={createSaleReview}
        actions={partnershipActions}
      />
    );
  };

  if (isWideWeb) {
    const opportunities = allOpportunities.filter((l) => {
      if (oppCategory && l.category !== oppCategory) return false;
      // Komisyon oranı filtresi: sabit-₺ ilanlar için efektif oran (komisyon/fiyat×100)
      // hesaplanır. Önceden yalnız commissionType==="rate" geçiyordu; tüm sabit-₺ komisyonlu
      // (çoğu en kazançlı) ilanlar filtre açılınca TAMAMEN gizleniyordu.
      if (oppCommission > 0) {
        const effRate = l.commissionType === "rate" ? l.commissionValue : (l.price > 0 ? (l.commissionValue / l.price) * 100 : 0);
        if (effRate < oppCommission) return false;
      }
      if (oppCity && l.location !== oppCity) return false;
      if (oppNearMe && myCity && provinceOf(l.location) !== myCity) return false;
      if (oppStock === "in" && l.stockCount <= 0) return false;
      if (oppStock === "low" && (l.stockCount > 5 || l.stockCount <= 0)) return false;
      if (oppGuven) {
        const r = findUser(l.ownerId)?.rating ?? 0;
        if (oppGuven === "high" && r < 4.7) return false;
        if (oppGuven === "mid" && (r < 4.3 || r >= 4.7)) return false;
      }
      return true;
    }).sort((a, b) => {
      if (oppSort === "commission") return commissionAmount(b) - commissionAmount(a);
      if (oppSort === "stock") return b.stockCount - a.stockCount;
      if (oppSort === "rating") return (findUser(b.ownerId)?.rating ?? 0) - (findUser(a.ownerId)?.rating ?? 0);
      if (oppSort === "new") return b.createdAt.localeCompare(a.createdAt);
      // recommended: doğrulanmış/öne çıkan önce, sonra komisyon değeri
      const av = (a.featured ? 2 : 0) + ((findUser(a.ownerId)?.verifiedIdentity || findUser(a.ownerId)?.verifiedPhone) ? 1 : 0);
      const bv = (b.featured ? 2 : 0) + ((findUser(b.ownerId)?.verifiedIdentity || findUser(b.ownerId)?.verifiedPhone) ? 1 : 0);
      return bv - av || commissionAmount(b) - commissionAmount(a);
    });
    const totalEarn = waiting + approved + paid;
    // Ortalama komisyon oranı: sabit-₺ ilanlar da efektif oranla (komisyon/fiyat×100) dahil
    // edilir; yoksa tüm fırsatlar sabit-₺ olduğunda KPI yanlışlıkla %0 görünüyordu.
    const myLeadCount = leads.filter((lead) => myPartnerships.some((p) => p.id === lead.partnershipId)).length;
    // Gerçek tahsil oranı: kayıtlı toplam komisyonun ne kadarı ödendi (sahte hedef yok).
    const collectRate = totalEarn > 0 ? Math.min(100, Math.round((paid / totalEarn) * 100)) : 0;
    const activities = mySales.slice().sort((a, b) => (b.paidAt ?? b.approvedAt ?? b.id).localeCompare(a.paidAt ?? a.approvedAt ?? a.id)).slice(0, 4);

    const tabs: Array<{ key: typeof tab; label: string; count?: number }> = [
      { key: "all", label: translateCopy("Tüm fırsatlar", language) },
      { key: "pending", label: translateCopy("Başvurduğum ilanlar", language), count: applicationPartnerships.length },
      { key: "active", label: translateCopy("Aktif ortaklıklar", language), count: activePartnerships.length },
      { key: "earning", label: translateCopy("Kazançlarım", language) },
      { key: "links", label: translateCopy("Ortak ürünlerim", language) }
    ];
    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" showsVerticalScrollIndicator={false} contentContainerStyle={{ alignSelf: "center", flexGrow: 1, backgroundColor: colors.background, gap: 16, maxWidth: 1280, paddingBottom: 40, paddingHorizontal: 20, paddingTop: 16, width: "100%" }} style={{ backgroundColor: colors.background }}>
        <Seo title={translateCopy("Ortak Satış — Ürün paylaş, satışta komisyon kazan | OrtakSat", language)} description={translateCopy("Beğendiğin ürünlere ortak ol, kendi yönteminle tanıt; satış gerçekleşince komisyonu kazan. Sıfır sermaye, ücretsiz başvuru. Zorunlu link veya takip yok. OrtakSat ortak satış platformu.", language)} path="/partner" />
        {/* Hero */}
        <View style={{ backgroundColor: colors.primarySoft, borderRadius: 18, overflow: "hidden", paddingHorizontal: 22, paddingVertical: 16 }}>
          <View style={{ gap: 10, minWidth: 0 }}>
            <View style={{ alignSelf: "flex-start", backgroundColor: "#FFFFFF", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}>
              <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "900" }}>{translateCopy("Ortak Satış", language)}</Text>
            </View>
            <Text style={{ color: colors.ink, fontSize: 22, fontWeight: "900", lineHeight: 27 }}>{translateCopy("Ortak satış fırsatları", language)}</Text>
            <Text style={{ color: colors.muted, fontSize: 15, fontWeight: "600", lineHeight: 22, maxWidth: 520 }}>{translateCopy("Güvenilir satıcıların ürünlerini paylaş, satışta komisyon kazan.", language)}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16, marginTop: 2 }}>
              {[
                { icon: "shield-check" as const, label: translateCopy("Anlaşma şartları kayıt altında", language) },
                { icon: "lock-check-outline" as const, label: translateCopy("Şeffaf ve güvenli", language) },
                { icon: "account-check-outline" as const, label: translateCopy("Doğrulanmış satıcılar", language) },
                { icon: "gift-outline" as const, label: translateCopy("Ücretsiz üyelik", language) }
              ].map((item) => (
                <View key={item.label} style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
                  <MaterialCommunityIcons name={item.icon} size={15} color={colors.primary} />
                  <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "700" }}>{item.label}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* Yeni ortak (hiç ortaklığı/satışı yok): sıfır-değerli panel yerine 5 adımlı onboarding. */}
        {myPartnerships.length === 0 && mySales.length === 0 ? (
          <View style={{ backgroundColor: colors.surface, borderColor: colors.primary, borderRadius: 18, borderWidth: 1, gap: showHow ? 14 : 0, padding: showHow ? 20 : 15 }}>
            <Pressable onPress={() => setShowHow((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: showHow }} accessibilityLabel={translateCopy("Nasıl çalışır — 5 adımda ortak kazancı", language)} style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
              <Mascot name="idea" size={showHow ? 46 : 38} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: colors.ink, fontSize: 15.5, fontWeight: "900" }}>{translateCopy("Nasıl çalışır? — 5 adımda ortak kazancı", language)}</Text>
                <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12.5, fontWeight: "600" }}>{translateCopy("Sıfır sermaye · komisyon yalnız doğrulanan sonuçta hak edilir.", language)}</Text>
              </View>
              <MaterialCommunityIcons name={showHow ? "chevron-up" : "chevron-down"} size={22} color={colors.primaryDark} />
            </Pressable>
            {showHow ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              {[
                { n: 1, i: "compass-outline" as const, t: "Sana uygun fırsatı bul", d: "Kategorine ve kitlene uygun ilanları filtrele." },
                { n: 2, i: "file-check-outline" as const, t: "Ortaklık şartlarını kabul et", d: "Komisyon oranı, süre ve izinli kanallar sabitlenir." },
                { n: 3, i: "link-variant" as const, t: "Kendi yönteminle tanıt", d: "Ürünü sosyal medyanda, çevrende veya müşterilerine istediğin gibi tanıt." },
                { n: 4, i: "chart-line" as const, t: "Talep ve satışları izle", d: "Getirdiğin talepler ve satışlar panelinde görünür." },
                { n: 5, i: "cash-check" as const, t: "Doğrulanan sonuçtan kazan", d: "Satış/talep doğrulanınca komisyonun hak edilir." }
              ].map((s) => (
                <View key={s.n} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 12, borderWidth: 1, flexBasis: 200, flexGrow: 1, gap: 6, minWidth: 0, padding: 13 }}>
                  <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                    <View style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 999, height: 24, justifyContent: "center", width: 24 }}>
                      <Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "900" }}>{s.n}</Text>
                    </View>
                    <MaterialCommunityIcons name={s.i} size={16} color={colors.primaryDark} />
                  </View>
                  <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>{translateCopy(s.t, language)}</Text>
                  <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600", lineHeight: 15 }}>{translateCopy(s.d, language)}</Text>
                </View>
              ))}
            </View>
            ) : null}
          </View>
        ) : null}

        {funnelCard}

        <LegalDisclaimerCollapsible />

        {/* Tabs */}
        <View style={{ borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {tabs.map((tabItem) => {
            const on = tab === tabItem.key;
            return (
              <Pressable key={tabItem.key} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={translateCopy(tabItem.label, language)} onPress={() => setTab(tabItem.key)} style={{ alignItems: "center", borderBottomColor: on ? colors.primary : "transparent", borderBottomWidth: 2, flexDirection: "row", gap: 6, paddingHorizontal: 14, paddingVertical: 12 }}>
                <Text style={{ color: on ? colors.primaryDark : colors.muted, fontSize: 14, fontWeight: on ? "900" : "700" }}>{tabItem.label}</Text>
                {tabItem.count ? (
                  <View style={{ backgroundColor: on ? colors.primarySoft : colors.surfaceAlt, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1 }}>
                    <Text style={{ color: on ? colors.primaryDark : colors.muted, fontSize: 11, fontWeight: "900" }}>{tabItem.count}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>

        {/* Main + sidebar */}
        <View style={{ alignItems: "flex-start", flexDirection: "row", gap: 20 }}>
          <View style={{ flex: 1, gap: 14, minWidth: 0 }}>
            {/* Gelen / giden ortaklık davetleri — davet yoksa hiçbir şey çizmez. */}
            {tab === "all" || tab === "pending" ? <PartnerInvitesPanel /> : null}
            {tab === "all" ? (
              <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, padding: 16 }}>
                <View style={{ alignItems: "flex-end", flexDirection: "row", gap: 10, justifyContent: "space-between", marginBottom: 12 }}>
                  <Text style={{ color: colors.ink, fontSize: 18, fontWeight: "900" }}>{translateCopy("Ortak satış fırsatları", language)}</Text>
                  <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "700" }}>{opportunities.length} {translateCopy("ilan bulundu", language)}</Text>
                </View>
                {myCity ? (
                  <Pressable onPress={() => setOppNearMe((v) => !v)} accessibilityRole="button" accessibilityState={{ selected: oppNearMe }} style={{ alignItems: "center", alignSelf: "flex-start", backgroundColor: oppNearMe ? colors.primary : colors.primarySoft, borderRadius: 999, flexDirection: "row", gap: 6, marginBottom: 12, paddingHorizontal: 14, paddingVertical: 8 }}>
                    <MaterialCommunityIcons name="map-marker-account" size={15} color={oppNearMe ? "#FFFFFF" : colors.primaryDark} />
                    <Text style={{ color: oppNearMe ? "#FFFFFF" : colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Şehrindeki fırsatlar", language)}: {myCity}</Text>
                    {oppNearMe ? <MaterialCommunityIcons name="check-circle" size={15} color="#FFFFFF" /> : null}
                  </Pressable>
                ) : (
                  <Pressable onPress={() => router.push("/profile-edit")} accessibilityRole="button" style={{ alignItems: "center", alignSelf: "flex-start", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, marginBottom: 12, paddingHorizontal: 13, paddingVertical: 8 }}>
                    <MaterialCommunityIcons name="map-marker-plus-outline" size={15} color={colors.primary} />
                    <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Şehrini ekle → bölgendeki fırsatları filtrele", language)}</Text>
                    <MaterialCommunityIcons name="arrow-right" size={14} color={colors.muted} />
                  </Pressable>
                )}
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14, position: "relative", zIndex: 50 }}>
                  <PanelDropdown label="Kategoriler" value={oppCategory} onSelect={(v) => setOppCategory(String(v))} options={[{ label: "Tümü", value: "" }, ...oppCategoryOptions.map((c) => ({ label: c, value: c }))]} />
                  <PanelDropdown label="Komisyon Oranı" value={oppCommission} onSelect={(v) => setOppCommission(Number(v))} options={[{ label: "Tümü", value: 0 }, { label: "%10+", value: 10 }, { label: "%12+", value: 12 }, { label: "%15+", value: 15 }]} />
                  <PanelDropdown label="Konum" value={oppCity} onSelect={(v) => setOppCity(String(v))} options={[{ label: "Tümü", value: "" }, ...oppCityOptions.map((c) => ({ label: c, value: c }))]} />
                  <PanelDropdown label="Stok Durumu" value={oppStock} onSelect={(v) => setOppStock(String(v))} options={[{ label: "Tümü", value: "" }, { label: "Stokta var", value: "in" }, { label: "Az stok", value: "low" }]} />
                  <PanelDropdown label="Güven Seviyesi" value={oppGuven} onSelect={(v) => setOppGuven(String(v))} options={[{ label: "Tümü", value: "" }, { label: "Yüksek", value: "high" }, { label: "Orta", value: "mid" }]} />
                  <PanelDropdown label="Sırala" value={oppSort} onSelect={(v) => setOppSort(String(v) as typeof oppSort)} options={[{ label: "Önerilen", value: "recommended" }, { label: "En yüksek komisyon", value: "commission" }, { label: "En çok stok", value: "stock" }, { label: "Satıcı puanı", value: "rating" }, { label: "Yeni eklenen", value: "new" }]} />
                  {(oppCategory || oppCommission || oppCity || oppNearMe || oppStock || oppGuven || oppSort !== "recommended") ? (
                    <Pressable onPress={() => { setOppCategory(""); setOppCommission(0); setOppCity(""); setOppNearMe(false); setOppStock(""); setOppGuven(""); setOppSort("recommended"); }} style={{ alignItems: "center", flexDirection: "row", gap: 4, paddingHorizontal: 8, paddingVertical: 7 }}>
                      <MaterialCommunityIcons name="close" size={14} color={colors.accent} />
                      <Text style={{ color: colors.accent, fontSize: 12, fontWeight: "800" }}>{translateCopy("Temizle", language)}</Text>
                    </Pressable>
                  ) : null}
                </View>
                {opportunities.length === 0 ? (
                  <NoOpportunities language={language} />
                ) : (
                  <>
                    <View style={{ borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: "row", paddingBottom: 8 }}>
                      <Text style={{ color: colors.muted, flex: 2.4, fontSize: 12, fontWeight: "800" }}>{translateCopy("Ürün", language)}</Text>
                      <Text style={{ color: colors.muted, flex: 1.4, fontSize: 12, fontWeight: "800" }}>{translateCopy("Satıcı", language)}</Text>
                      <Text style={{ color: colors.muted, flex: 0.9, fontSize: 12, fontWeight: "800" }}>{translateCopy("Komisyon", language)}</Text>
                      <Text style={{ color: colors.muted, flex: 1, fontSize: 12, fontWeight: "800" }}>{translateCopy("Konum", language)}</Text>
                      <Text style={{ color: colors.muted, flex: 0.9, fontSize: 12, fontWeight: "800" }}>{translateCopy("Kalan Stok", language)}</Text>
                      <Text style={{ color: colors.muted, flex: 0.8, fontSize: 12, fontWeight: "800" }}>{translateCopy("Güven", language)}</Text>
                      <View style={{ width: 150 }} />
                    </View>
                    {opportunities.slice(0, oppVisible).map((listing) => (
                      <OppRow key={listing.id} listing={listing} owner={findUser(listing.ownerId)} joined={joinedStatus.get(listing.id)} nearMe={Boolean(myCity && provinceOf(listing.location) === myCity)} onJoin={() => onJoin(listing.id)} onDetail={() => router.push(`/listing/${listing.id}`)} />
                    ))}
                  </>
                )}
              </View>
            ) : (
              <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 12, padding: 16 }}>
                <Text style={{ color: colors.ink, fontSize: 18, fontWeight: "900" }}>{tabs.find((x) => x.key === tab)?.label}</Text>
                {tab === "links" ? (
                  <>
                    {/* Herkese açık ortak vitrini: tüm aktif promosyon ilanları tek paylaşılabilir sayfada. */}
                    <View style={{ backgroundColor: colors.primarySoft, borderRadius: 12, gap: 8, padding: 12 }}>
                      <View style={{ alignItems: "center", flexDirection: "row", gap: 7 }}>
                        <MaterialCommunityIcons name="storefront-outline" size={17} color={colors.primaryDark} />
                        <Text style={{ color: colors.primaryDark, flex: 1, fontSize: 13.5, fontWeight: "900" }}>{translateCopy("Herkese açık vitrinim", language)}</Text>
                      </View>
                      <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "600", lineHeight: 17 }}>{translateCopy("Önerdiğin tüm ilanlar tek sayfada. Bu bağlantıyı paylaş; buradan gelen talep/işlemler sana yazılır.", language)}</Text>
                      <View style={{ flexDirection: "row", gap: 8 }}>
                        <View style={{ flex: 1 }}>
                          <PrimaryButton href={{ pathname: "/ortak/[id]", params: { id: currentUser.id } }} icon="open-in-new">{translateCopy("Vitrini aç", language)}</PrimaryButton>
                        </View>
                        <View style={{ flex: 1 }}>
                          <PrimaryButton tone="secondary" icon="link-variant" onPress={() => void copyText("Vitrin", `https://www.ortaksat.com/ortak/${currentUser.id}`)}>{translateCopy("Bağlantıyı kopyala", language)}</PrimaryButton>
                        </View>
                      </View>
                    </View>
                    {activePartnerships.length === 0 ? <Text style={{ color: colors.muted, fontSize: 14, fontWeight: "600" }}>{translateCopy("Aktif ortaklığın yok.", language)}</Text> :
                    activePartnerships.map((p) => {
                      const l = listings.find((x) => x.id === p.listingId);
                      return l ? <ShareRow key={p.id} title={displayListingTitle(l.title)} url={productUrl(l)} onCopy={() => void copyText("Bağlantı", productUrl(l))} clicks={clickCounts[p.id] ?? 0} leads={myBroughtLeads.filter((ld) => ld.partnershipId === p.id).length} /> : null;
                    })}
                  </>
                ) : (tab === "earning" ? mySales : tab === "active" ? activePartnerships : applicationPartnerships).length === 0 ? (
                  <Text style={{ color: colors.muted, fontSize: 14, fontWeight: "600" }}>{translateCopy("Henüz kayıt yok.", language)}</Text>
                ) : (
                  (tab === "earning"
                    ? <>
                      {/* Kazanç özeti — ortağın parası tek bakışta: toplam · bekleyen · ödenen. */}
                      <View key="earn-sum" style={{ flexDirection: "row", gap: 8, marginBottom: 2 }}>
                        {[
                          { label: translateCopy("Toplam kazanç", language), value: money(funnelEarn), color: colors.ink },
                          { label: translateCopy("Bekleyen", language), value: money(waiting + approved), color: colors.warning },
                          { label: translateCopy("Ödenen", language), value: money(paid), color: colors.success }
                        ].map((m) => (
                          <View key={m.label} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 10, borderWidth: 1, flex: 1, gap: 3, padding: 11 }}>
                            <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, fontWeight: "800" }}>{m.label}</Text>
                            <Text adjustsFontSizeToFit minimumFontScale={0.75} numberOfLines={1} style={{ color: m.color, fontSize: 16, fontVariant: ["tabular-nums"], fontWeight: "900" }}>{m.value}</Text>
                          </View>
                        ))}
                      </View>
                      {mySales.map((s) => {
                        const l = listings.find((x) => x.id === s.listingId);
                        const canConfirm = s.status === "seller_paid" || s.status === "disputed";
                        const canDispute = s.status !== "paid" && s.status !== "cancelled" && s.status !== "disputed";
                        return (
                          <View key={s.id} style={{ borderTopColor: colors.line, borderTopWidth: 1, gap: 8, paddingTop: 10 }}>
                            <OppMiniRow title={displayListingTitle(l?.title, translateCopy("Ürün", language))} image={l?.image} right={moneyIn(s.commissionAmount, l?.currency)} sub={saleLabels[s.status]} />
                            {/* Faz 2: alıcı-taraflı doğrulama durumu (ortak için güven sinyali). */}
                            {s.buyerConfirmedAt || s.buyerConfirmStatus === "confirmed" ? (
                              <View style={{ alignItems: "center", flexDirection: "row", gap: 5 }}>
                                <MaterialCommunityIcons name="check-decagram" size={13} color={colors.success} />
                                <Text style={{ color: colors.success, fontSize: 11.5, fontWeight: "800" }}>{translateCopy("Alıcı satışı onayladı", language)}</Text>
                              </View>
                            ) : s.buyerConfirmStatus === "disputed" ? (
                              <View style={{ alignItems: "center", flexDirection: "row", gap: 5 }}>
                                <MaterialCommunityIcons name="alert-circle-outline" size={13} color={colors.warning} />
                                <Text style={{ color: colors.warning, fontSize: 11.5, fontWeight: "800" }}>{translateCopy("Alıcı satışa itiraz etti", language)}</Text>
                              </View>
                            ) : s.buyerConfirmToken ? (
                              <View style={{ alignItems: "center", flexDirection: "row", gap: 5 }}>
                                <MaterialCommunityIcons name="account-clock-outline" size={13} color={colors.subtle} />
                                <Text style={{ color: colors.subtle, fontSize: 11.5, fontWeight: "700" }}>{translateCopy("Alıcı onayı bekleniyor", language)}</Text>
                              </View>
                            ) : null}
                            <DisputeNote sale={s} partnerId={currentUser.id} sellerId={l?.ownerId} currentUserId={currentUser.id} />
                            {canConfirm || canDispute ? (
                              <View style={{ flexDirection: "row", gap: 8 }}>
                                {canConfirm ? <View style={{ flex: 1 }}><PrimaryButton tone="soft" onPress={() => confirmReceived(s.id, s.status)}>{s.status === "disputed" ? "Çözüldü · Aldım" : "Ödemeyi Aldım"}</PrimaryButton></View> : null}
                                {canDispute ? <View style={{ flex: 1 }}><PrimaryButton tone="secondary" onPress={() => setDisputeSaleId(s.id)}>Anlaşmazlık</PrimaryButton></View> : null}
                              </View>
                            ) : null}
                          </View>
                        );
                      })}
                    </>
                    : (tab === "active" ? activePartnerships : applicationPartnerships).map(renderPartnershipCard))
                )}
              </View>
            )}
            {tab === "all" && opportunities.length > oppVisible ? (
              <Pressable onPress={() => setOppVisible((v) => v + 8)} style={{ alignItems: "center", alignSelf: "center", marginTop: 14 }}>
                <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 12, borderWidth: 1, flexDirection: "row", gap: 6, paddingHorizontal: 24, paddingVertical: 11 }}>
                  <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy("Daha fazla göster", language)}</Text>
                  <MaterialCommunityIcons name="chevron-down" size={16} color={colors.muted} />
                </View>
              </Pressable>
            ) : null}
          </View>

          {/* Sidebar */}
          <View style={{ gap: 16, width: 320 }}>
            {mounted && myBroughtLeads.length > 0 ? (
              <MiniBarChart data={leadSeries} title={translateCopy("Son 14 gün · getirdiğin talep", language)} totalLabel={`${myBroughtLeads.length} ${translateCopy("talep", language)}`} />
            ) : null}
            <PartnerTier sales={mySales} />
            <PartnerLeaderboard users={users} partnerships={partnerships} sales={sales} highlightUserId={currentUser.id} />
            <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 12, padding: 16 }}>
              <View style={{ alignItems: "center", flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900" }}>{translateCopy("Paylaşım bağlantılarım", language)}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Tüm ortaklıkları gör", language)} onPress={() => setTab("links")}><Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "800" }}>{translateCopy("Tümünü gör", language)}</Text></Pressable>
              </View>
              {activePartnerships.length === 0 ? (
                <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600" }}>{translateCopy("Ortak olduğun ürünler burada görünür.", language)}</Text>
              ) : (
                activePartnerships.slice(0, 3).map((p) => {
                  const l = listings.find((x) => x.id === p.listingId);
                  return l ? <ShareRow key={p.id} title={displayListingTitle(l.title)} url={productUrl(l)} onCopy={() => void copyText("Bağlantı", productUrl(l))} compact clicks={clickCounts[p.id] ?? 0} leads={myBroughtLeads.filter((ld) => ld.partnershipId === p.id).length} /> : null;
                })
              )}
              {/* Paylaşım linkleri ortak olunca otomatik üretilir; buradan yeni ürüne ortak olunur. */}
              <Link href="/explore" asChild>
                <Pressable accessibilityRole="link" accessibilityLabel={translateCopy("Ortak olacak ürün bul", language)} style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
                  <MaterialCommunityIcons name="store-search-outline" size={18} color={colors.primary} />
                  <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "800" }}>{translateCopy("Ortak olacak ürün bul", language)}</Text>
                </Pressable>
              </Link>
            </View>

            <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 12, padding: 16 }}>
              <View style={{ alignItems: "center", flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900" }}>{translateCopy("Son aktivitelerim", language)}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={translateCopy("Tüm kazanç hareketlerini gör", language)} onPress={() => setTab("earning")}><Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "800" }}>{translateCopy("Tümünü gör", language)}</Text></Pressable>
              </View>
              {activities.length === 0 ? (
                <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600" }}>{translateCopy("Satış ve komisyon hareketlerin burada listelenir.", language)}</Text>
              ) : (
                activities.map((s) => {
                  const l = listings.find((x) => x.id === s.listingId);
                  return (
                    <View key={s.id} style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
                      <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 999, height: 34, justifyContent: "center", width: 34 }}>
                        <MaterialCommunityIcons name="cash-check" size={17} color={colors.primaryDark} />
                      </View>
                      <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{translateCopy(saleLabels[s.status], language)}</Text>
                        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, fontWeight: "600" }}>{displayListingTitle(l?.title, translateCopy("Ürün", language))}</Text>
                      </View>
                      <Text style={{ color: colors.success, fontSize: 13, fontWeight: "900" }}>+{moneyIn(s.commissionAmount, l?.currency)}</Text>
                    </View>
                  );
                })
              )}
            </View>
          </View>
        </View>

        {/* Performance bar */}
        <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, flexDirection: "row", flexWrap: "wrap", gap: 24, paddingHorizontal: 20, paddingVertical: 16 }}>
          <View style={{ gap: 1 }}>
            <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "900" }}>{translateCopy("Performans özeti", language)}</Text>
            <Text style={{ color: colors.subtle, fontSize: 11, fontWeight: "600" }}>{translateCopy("Tüm zamanlar", language)}</Text>
          </View>
          <PerfMetric icon="handshake-outline" label="Ortaklık" value={`${activePartnerships.length}`} />
          <PerfMetric icon="account-clock-outline" label="Talep" value={`${myLeadCount}`} />
          <PerfMetric icon="star-outline" label="Satış" value={`${mySales.length}`} />
          <PerfMetric icon="cash" label="Kazanç" value={money(approved + paid)} />
          <View style={{ flex: 1, gap: 6, minWidth: 200 }}>
            {totalEarn > 0 ? (
              <>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>{translateCopy("Tahsil edilen komisyon", language)}</Text>
                  <Text style={{ color: colors.ink, fontSize: 12, fontWeight: "900" }}>{money(paid)} / {money(totalEarn)}</Text>
                </View>
                <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: 999, height: 8, overflow: "hidden" }}>
                  <View style={{ backgroundColor: colors.primary, height: "100%", width: `${collectRate}%` }} />
                </View>
              </>
            ) : (
              <Text style={{ color: colors.subtle, fontSize: 12, fontWeight: "700" }}>{translateCopy("Henüz kazanç verisi yok — ilk satışında burada görünecek.", language)}</Text>
            )}
          </View>
          <Pressable onPress={() => setTab("earning")} style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1, opacity: pressed ? 0.8 : 1, paddingHorizontal: 16, paddingVertical: 10 })}>
            <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "900" }}>{translateCopy("Kazanç Detayı", language)}</Text>
          </Pressable>
        </View>
        <DisputeModal
          visible={disputeSaleId !== null}
          onClose={() => setDisputeSaleId(null)}
          onSubmit={(reason) => { if (disputeSaleId) updateSaleStatus(disputeSaleId, "disputed", reason); setDisputeSaleId(null); }}
        />
      </ScrollView>
    );
  }

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ flexGrow: 1, gap: 14, padding: 12, paddingBottom: 0 }} refreshControl={Platform.OS === "web" ? undefined : <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} />}>
      <WebContainer max={1280} padding={0} style={{ gap: 14 }}>
      {/* Çekirdek = ortak satış fırsatları: mobilde de EN ÜSTTE (eskiden Kazançlarım/liderlik/
          butonlar önce geliyordu → yeni kullanıcı boş panelle karşılaşıp fırsatları geç görüyordu). */}
      {allOpportunities.length === 0 ? (
        <Card>
          <SectionTitle title="Ortak satış fırsatları" />
          <NoOpportunities language={language} />
        </Card>
      ) : null}
      {allOpportunities.length > 0 ? (
        <Card>
          <SectionTitle title="Ortak satış fırsatları" action={`${mobileOpportunities.length}`} />
          {myCity ? (
            <Pressable onPress={() => setOppNearMe((v) => !v)} accessibilityRole="button" accessibilityState={{ selected: oppNearMe }} style={{ alignItems: "center", alignSelf: "flex-start", backgroundColor: oppNearMe ? colors.primary : colors.primarySoft, borderRadius: 999, flexDirection: "row", gap: 6, paddingHorizontal: 13, paddingVertical: 8 }}>
              <MaterialCommunityIcons name="map-marker-account" size={15} color={oppNearMe ? "#FFFFFF" : colors.primaryDark} />
              <Text style={{ color: oppNearMe ? "#FFFFFF" : colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Şehrindeki fırsatlar", language)}: {myCity}</Text>
              {oppNearMe ? <MaterialCommunityIcons name="check-circle" size={15} color="#FFFFFF" /> : null}
            </Pressable>
          ) : (
            <Pressable onPress={() => router.push("/profile-edit")} accessibilityRole="button" style={{ alignItems: "center", alignSelf: "flex-start", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, paddingHorizontal: 13, paddingVertical: 8 }}>
              <MaterialCommunityIcons name="map-marker-plus-outline" size={15} color={colors.primary} />
              <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Şehrini ekle → bölgendeki fırsatları filtrele", language)}</Text>
              <MaterialCommunityIcons name="arrow-right" size={14} color={colors.muted} />
            </Pressable>
          )}
          {/* Mobil fırsat filtre/sıralama (masaüstü toolbar'ın TAM karşılığı: kategori/komisyon/
              şehir/stok/güven + sıralama). Eskiden mobilde yalnız komisyon+sıralama vardı. */}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, zIndex: 30 }}>
            <PanelDropdown label="Kategoriler" value={oppCategory} onSelect={(v) => setOppCategory(String(v))} options={[{ label: "Tümü", value: "" }, ...oppCategoryOptions.map((c) => ({ label: c, value: c }))]} />
            <PanelDropdown label="Konum" value={oppCity} onSelect={(v) => setOppCity(String(v))} options={[{ label: "Tümü", value: "" }, ...oppCityOptions.map((c) => ({ label: c, value: c }))]} />
          </View>
          <HorizontalScroll  showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 2 }}>
            {([[0, "Tümü komisyon"], [10, "%10+"], [15, "%15+"]] as const).map(([val, lbl]) => {
              const on = oppCommission === val;
              return (
                <Pressable key={`c${val}`} onPress={() => setOppCommission(val)} style={{ backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>{translateCopy(lbl, language)}</Text>
                </Pressable>
              );
            })}
            {/* Stok filtresi (toggle çip). */}
            {([["in", "Stokta var"], ["low", "Az stok"]] as const).map(([val, lbl]) => {
              const on = oppStock === val;
              return (
                <Pressable key={`st${val}`} onPress={() => setOppStock(on ? "" : val)} style={{ backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>{translateCopy(lbl, language)}</Text>
                </Pressable>
              );
            })}
            {/* Güven seviyesi (toggle çip). */}
            {([["high", "Yüksek güven"], ["mid", "Orta güven"]] as const).map(([val, lbl]) => {
              const on = oppGuven === val;
              return (
                <Pressable key={`g${val}`} onPress={() => setOppGuven(on ? "" : val)} style={{ alignItems: "center", backgroundColor: on ? colors.primary : colors.surfaceAlt, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 4, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <MaterialCommunityIcons name="shield-check-outline" size={13} color={on ? "#FFFFFF" : colors.muted} />
                  <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>{translateCopy(lbl, language)}</Text>
                </Pressable>
              );
            })}
            <View style={{ backgroundColor: colors.line, marginHorizontal: 2, width: 1 }} />
            {([["recommended", "Önerilen"], ["commission", "Yüksek komisyon"], ["rating", "Satıcı puanı"], ["new", "Yeni"], ["stock", "Çok stok"]] as const).map(([val, lbl]) => {
              const on = oppSort === val;
              return (
                <Pressable key={`s${val}`} onPress={() => setOppSort(val)} style={{ backgroundColor: on ? colors.primaryDark : colors.surfaceAlt, borderColor: on ? colors.primaryDark : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>{translateCopy(lbl, language)}</Text>
                </Pressable>
              );
            })}
          </HorizontalScroll>
          {/* Aktif fırsat filtrelerini tek dokunuşla temizle. */}
          {(oppCategory || oppCommission || oppCity || oppNearMe || oppStock || oppGuven || oppSort !== "recommended") ? (
            <Pressable onPress={() => { setOppCategory(""); setOppCommission(0); setOppCity(""); setOppNearMe(false); setOppStock(""); setOppGuven(""); setOppSort("recommended"); }} accessibilityRole="button" style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5 }}>
              <MaterialCommunityIcons name="filter-remove-outline" size={14} color={colors.muted} />
              <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "800" }}>{translateCopy("Filtreleri temizle", language)}</Text>
            </Pressable>
          ) : null}
          {mobileOpportunities.length === 0 ? (
            <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "700", paddingVertical: 10 }}>{translateCopy("Bu filtreye uyan fırsat yok. Filtreleri temizleyip tekrar dene.", language)}</Text>
          ) : null}
          {mobileOpportunities.slice(0, oppVisible).map((listing) => {
            const owner = findUser(listing.ownerId);
            const joinedAs = joinedStatus.get(listing.id);
            const joined = Boolean(joinedAs);
            const nearMe = Boolean(myCity && provinceOf(listing.location) === myCity);
            return (
              <View key={listing.id} style={{ alignItems: "center", borderTopColor: colors.line, borderTopWidth: 1, flexDirection: "row", gap: 10, paddingTop: 10 }}>
                <SafeRemoteImage uri={listing.image} accessibilityLabel={displayListingTitle(listing.title)} style={{ backgroundColor: colors.line, borderRadius: 8, height: 52, width: 52 }} contentFit="cover" />
                <Pressable onPress={() => router.push(`/listing/${listing.id}`)} style={{ flex: 1, gap: 2, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13.5, fontWeight: "800" }}>{displayListingTitle(listing.title)}</Text>
                  <Text numberOfLines={1} style={{ color: colors.primaryDark, fontSize: 11.5, fontWeight: "800" }}>{commissionText(listing)} · kazanç {moneyIn(commissionAmount(listing), listing.currency)}</Text>
                  <View style={{ alignItems: "center", flexDirection: "row", gap: 3, minWidth: 0 }}>
                    {nearMe ? <MaterialCommunityIcons name="map-marker" size={11} color={colors.primary} /> : null}
                    <Text numberOfLines={1} style={{ color: nearMe ? colors.primaryDark : colors.subtle, flexShrink: 1, fontSize: 11, fontWeight: nearMe ? "800" : "600" }}>{displayText(listing.location)}{owner ? ` · ${displayText(owner.name)}` : ""}</Text>
                  </View>
                  {/* Satıcı puanı + doğrulama + stok: ortağın ürünü DEĞERLENDİRMESİ için şart
                      (eskiden mobil satırda yoktu; filtreleyebiliyor ama göremiyordu). */}
                  <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 1 }}>
                    {owner?.rating ? (
                      <View style={{ alignItems: "center", flexDirection: "row", gap: 2 }}>
                        <MaterialCommunityIcons name="star" size={11} color={colors.gold} />
                        <Text style={{ color: colors.muted, fontSize: 10.5, fontWeight: "800" }}>{owner.rating.toFixed(1)}</Text>
                      </View>
                    ) : null}
                    {owner?.verifiedIdentity || owner?.verifiedPhone ? <MaterialCommunityIcons name="check-decagram" size={11} color={colors.primary} /> : null}
                    <View style={{ backgroundColor: listing.stockCount <= 3 ? colors.warningSoft : colors.surfaceAlt, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 }}>
                      <Text style={{ color: listing.stockCount <= 3 ? colors.warning : colors.muted, fontSize: 10, fontWeight: "800" }}>{listing.stockCount > 0 ? `${listing.stockCount} stok` : translateCopy("Tükendi", language)}</Text>
                    </View>
                  </View>
                </Pressable>
                <Pressable onPress={() => onJoin(listing.id)} disabled={joined} style={({ pressed }) => ({ alignItems: "center", backgroundColor: joined ? colors.surfaceAlt : colors.primary, borderColor: joined ? colors.line : colors.primary, borderRadius: 8, borderWidth: 1, opacity: pressed ? 0.85 : 1, paddingHorizontal: 13, paddingVertical: 8 })}>
                  <Text style={{ color: joined ? colors.muted : "#FFFFFF", fontSize: 12, fontWeight: "900" }}>{translateCopy(joinedAs === "pending" ? "Bekliyor" : joinedAs === "blocked" ? "Kapalı" : joined ? "Ortak" : "Ortak ol", language)}</Text>
                </Pressable>
              </View>
            );
          })}
          {mobileOpportunities.length > oppVisible ? (
            <Pressable onPress={() => setOppVisible((v) => v + 8)} style={{ alignItems: "center", borderColor: colors.primary, borderRadius: 10, borderWidth: 1.5, marginTop: 4, paddingVertical: 11 }}>
              <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "900" }}>{translateCopy("Daha fazla fırsat göster", language)}</Text>
            </Pressable>
          ) : null}
        </Card>
      ) : null}

      {/* Kazançlarım (özet panosu) + liderlik + dizin köprüleri — fırsatlardan SONRA (ikincil). */}
      <Card>
        <SectionTitle title="Kazançlarım" />
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Metric label="Bekleyen" value={money(waiting)} />
          <Metric label="Onaylanan" value={money(approved)} />
        </View>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Metric label="Ödenen" value={money(paid)} />
          <Metric label="Satış" value={`${mySales.length}`} />
        </View>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Metric label="Aktif ortaklık" value={`${activePartnerships.length}`} />
          <Metric label="Başvuru" value={`${pendingPartnerships.length}`} />
        </View>
      </Card>

      {mounted && myBroughtLeads.length > 0 ? (
        <MiniBarChart data={leadSeries} title={translateCopy("Son 14 gün · getirdiğin talep", language)} totalLabel={`${myBroughtLeads.length} ${translateCopy("talep", language)}`} />
      ) : null}

      {/* Ortak seviyesi/ilerleme kartı — eskiden yalnız masaüstü sidebar'da vardı; mobil
          ortak kendi seviyesini göremiyordu (parite açığı). Aynı bileşen mobilde de. */}
      <PartnerTier sales={mySales} />

      <PartnerLeaderboard users={users} partnerships={partnerships} sales={sales} highlightUserId={currentUser.id} />

      {/* Liderlik yalnız top-N gösterir → aranabilir tam dizine köprü (kategori/performans filtresi). */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: -4 }}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <PrimaryButton href={"/ortaklar" as Href} tone="secondary" icon="account-star">{translateCopy("Tüm uzman ortakları gör", language)}</PrimaryButton>
        </View>
        <View style={{ flex: 1, minWidth: 200 }}>
          <PrimaryButton href={"/ortak-araniyor" as Href} tone="secondary" icon="bullhorn-variant">{translateCopy("Ortak aranıyor ilanları", language)}</PrimaryButton>
        </View>
      </View>

      {funnelCard}

      {/* Herkese açık ortak vitrini — MOBİLDE erişimi yoktu (yalnız masaüstü "links" tabında).
          Ortak, önerdiği tüm ürünlerin tek sayfasını (vitrin) telefondan açıp paylaşamıyordu. */}
      {activePartnerships.length > 0 ? (
        <View style={{ backgroundColor: colors.primarySoft, borderColor: colors.primary, borderRadius: 14, borderWidth: 1, gap: 8, padding: 14 }}>
          <View style={{ alignItems: "center", flexDirection: "row", gap: 7 }}>
            <MaterialCommunityIcons name="storefront-outline" size={17} color={colors.primaryDark} />
            <Text style={{ color: colors.primaryDark, flex: 1, fontSize: 14, fontWeight: "900" }}>{translateCopy("Herkese açık vitrinim", language)}</Text>
          </View>
          <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "600", lineHeight: 17 }}>{translateCopy("Önerdiğin tüm ilanlar tek sayfada. Bu bağlantıyı paylaş; buradan gelen talep/işlemler sana yazılır.", language)}</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable onPress={() => router.push({ pathname: "/ortak/[id]", params: { id: currentUser.id } })} accessibilityRole="button" style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.primary, borderRadius: 10, flex: 1, flexDirection: "row", gap: 6, justifyContent: "center", opacity: pressed ? 0.85 : 1, paddingVertical: 11 })}>
              <MaterialCommunityIcons name="open-in-new" size={15} color="#FFFFFF" />
              <Text style={{ color: "#FFFFFF", fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Vitrini aç", language)}</Text>
            </Pressable>
            <Pressable onPress={() => void copyText("Vitrin", `https://www.ortaksat.com/ortak/${currentUser.id}`)} accessibilityRole="button" style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.primary, borderRadius: 10, borderWidth: 1, flex: 1, flexDirection: "row", gap: 6, justifyContent: "center", opacity: pressed ? 0.85 : 1, paddingVertical: 11 })}>
              <MaterialCommunityIcons name="link-variant" size={15} color={colors.primaryDark} />
              <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Bağlantıyı kopyala", language)}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <Card>
        <SectionTitle title={t("myPartnerships")} action={`${visiblePartnerships.length}`} />
        <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 8, borderWidth: 1, flexDirection: "row", gap: 10, minHeight: 48, paddingHorizontal: 12 }}>
          <MaterialCommunityIcons name="magnify" size={21} color={colors.info} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t("partnerSearchPlaceholder")}
            placeholderTextColor={colors.muted}
            style={{ color: colors.ink, flex: 1, fontSize: 15, minHeight: 46, paddingVertical: 8 }}
          />
          {query ? (
            <Pressable onPress={() => setQuery("")} hitSlop={10} accessibilityRole="button" accessibilityLabel={translateCopy("Aramayı temizle", language)}>
              <MaterialCommunityIcons name="close-circle" size={19} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
        <HorizontalScroll  showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
          <PanelFilterChip active={filter === "all"} icon="view-grid" label="Tümü" onPress={() => setFilter("all")} />
          <PanelFilterChip active={filter === "active"} icon="handshake-outline" label="Aktif" onPress={() => setFilter("active")} />
          <PanelFilterChip active={filter === "pending"} icon="clock-outline" label="Bekleyen" onPress={() => setFilter("pending")} />
          <PanelFilterChip active={filter === "earning"} icon="cash-multiple" label="Komisyonlu" onPress={() => setFilter("earning")} />
        </HorizontalScroll>
      </Card>

      {myPartnerships.length === 0 ? <QuickStart role="partner" /> : null}
      {myPartnerships.length > 0 && visiblePartnerships.length === 0 ? <EmptyState title={t("noResults")} body={t("partnerNoResultBody")} mascot="thinking" /> : null}

      {visiblePartnerships.map(renderPartnershipCard)}
      </WebContainer>
      <DisputeModal
        visible={disputeSaleId !== null}
        onClose={() => setDisputeSaleId(null)}
        onSubmit={(reason) => { if (disputeSaleId) updateSaleStatus(disputeSaleId, "disputed", reason); setDisputeSaleId(null); }}
      />
      {!isWideWeb && <CompactFooter />}
    </ScrollView>
  );
}

type PartnershipCardActions = {
  copy: (label: string, text: string) => void;
  whatsapp: (listingId: string, refCode: string) => void;
  share: (listingId: string, refCode: string) => void;
  messageSeller: (listingId: string, sellerId: string, title: string) => void;
  claimSale: (listingId: string, sellerId: string, title: string) => void;
  updateLeadStatus: (leadId: string, status: LeadStatus) => void;
  updateSaleStatus: (saleId: string, status: SaleStatus, reason?: string) => void;
  dispute: (saleId: string) => void;
  reapply: (listingId: string) => void;
  leave: (partnershipId: string, title: string) => void;
  withdraw: (partnershipId: string, title: string) => void;
};

// Ortak ortaklık kartı — hem mobil liste hem masaüstü "Aktif/Bekleyen" sekmesinde
// AYNI zengin araç seti (paylaşım linki, WhatsApp/IG/TikTok şablonları, satıcıya mesaj,
// "sattım bildir", performans metrikleri, gelen talepler, komisyon defteri). Masaüstünde
// eskiden yalnız minik satır (OppMiniRow) vardı — parite sağlandı.
function PartnershipCard({ listing, partnership, listingLeads, listingSales, clickCount, canReviewSale, createSaleReview, actions }: {
  listing: Listing;
  partnership: Partnership;
  listingLeads: Lead[];
  listingSales: Sale[];
  clickCount: number;
  canReviewSale: (saleId: string) => boolean;
  createSaleReview: (saleId: string, rating: number, comment: string) => unknown;
  actions: PartnershipCardActions;
}) {
  const { language, t } = useLanguage();
  const url = productUrl(listing);
  const { currentUser, findUser } = useStore();
  const sellerName = findUser(listing.ownerId)?.name;
  // Ortak paylaşımı: hazır metinlerin başında zorunlu reklam bildirimi ("#Reklam · Satıcı: …").
  const templates = listingShareTemplates(listing, url, undefined, adDisclosureLine(sellerName)); // düz ürün linki (referans/takip yok)
  // Kazanç iptalleri SAYMAZ; "Ödenen" = gerçekten kapanmış (paid) satış sayısı. Eskiden "Ödenen"
  // seller_paid (ortak onayı bekleyen) sayısını gösteriyor, ödenmişleri hiç saymıyordu.
  const earned = listingSales.filter(isCountedSale).reduce((sum, sale) => sum + sale.commissionAmount, 0);
  const sellerPaidCount = listingSales.filter((sale) => sale.status === "seller_paid").length;
  const paidCount = listingSales.filter((sale) => sale.status === "paid").length;
  // Kademeli oran ve kalan bonus için: bu ortağın bu ilandaki iptal olmayan satış sayısı.
  const priorSales = listingSales.filter((sale) => sale.status !== "cancelled").length;
  return (
    <Card>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Image source={{ uri: listing.image }} contentFit="cover" style={{ backgroundColor: colors.line, borderRadius: 8, height: 74, width: 74 }} />
        <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
          <Text selectable numberOfLines={2} style={{ color: colors.ink, fontSize: 16, fontWeight: "900", lineHeight: 21 }}>{displayListingTitle(listing.title)}</Text>
          <Text selectable numberOfLines={2} style={{ color: colors.muted, fontSize: 12, lineHeight: 17 }}>
            {/* Başvuru formu kaldırıldı → kanal/erişim yok. Kategori (+varsa eski kanal bilgisi) göster. */}
            {[listing.category, partnership.shareChannel].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <StatusPill
          label={partnership.status === "active" ? "Aktif" : partnership.status === "pending" ? "Bekliyor" : partnership.status === "rejected" ? "Reddedildi" : partnership.status === "blocked" ? "Kapatıldı" : partnership.status === "completed" ? "Tamamlandı" : "Sonlandırıldı"}
          tone={partnership.status === "active" ? "success" : partnership.status === "pending" ? "warning" : partnership.status === "rejected" || partnership.status === "blocked" ? "danger" : "neutral"}
        />
      </View>

      {/* TEK ANLAŞMA GÖRÜNÜMÜ: komisyon (anlaşılan + varsa sana özel artırım), bonus, iade süresi, ödeme vadesi,
          anlaşmanın geçmişi ve durum — her durumda (bekleyen, aktif, reddedilen, biten) aynı kart. Satıcı da
          kendi panelinde aynı kartı görür. */}
      <AgreementCard listing={listing} partnership={partnership} viewer="partner" showProduct={false} priorSales={priorSales} embedded />

      {partnership.status === "active" ? (
        <>
          <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>{translateCopy("Ürünü kendi yönteminle tanıt — istersen ürün sayfasını paylaş (referans/takip yok):", language)}</Text>
          <Text selectable style={{ color: colors.info, fontSize: 13, lineHeight: 19 }}>{url}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <View style={{ flexBasis: "31%", flexGrow: 1 }}><PrimaryButton tone="secondary" onPress={() => actions.copy("Ürün bağlantısı", url)}>Kopyala</PrimaryButton></View>
            <View style={{ flexBasis: "31%", flexGrow: 1 }}><PrimaryButton tone="soft" onPress={() => actions.whatsapp(listing.id, partnership.refCode)}>WhatsApp</PrimaryButton></View>
            <View style={{ flexBasis: "31%", flexGrow: 1 }}><PrimaryButton onPress={() => actions.share(listing.id, partnership.refCode)}>Paylaş</PrimaryButton></View>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <View style={{ flexBasis: "48%", flexGrow: 1 }}><PrimaryButton tone="secondary" onPress={() => actions.copy("Instagram açıklaması", templates.instagram)}>Instagram Metni</PrimaryButton></View>
            <View style={{ flexBasis: "48%", flexGrow: 1 }}><PrimaryButton tone="secondary" onPress={() => actions.copy("TikTok açıklaması", templates.tiktok)}>TikTok Metni</PrimaryButton></View>
          </View>
          {/* Reklam bildirimi hatırlatması: komisyon karşılığı paylaşımda yasal zorunluluk (Ortak Sözleşmesi md. 13). */}
          <View style={{ alignItems: "flex-start", backgroundColor: colors.surfaceAlt, borderRadius: 8, flexDirection: "row", gap: 6, paddingHorizontal: 9, paddingVertical: 7 }}>
            <MaterialCommunityIcons name="bullhorn-outline" size={14} color={colors.primaryDark} />
            <Text style={{ color: colors.muted, flex: 1, fontSize: 11.5, fontWeight: "600", lineHeight: 16 }}>
              {translateCopy("Komisyon karşılığı paylaşımlarda “Reklam” ibaresi ve satıcının adı yasal olarak zorunludur. Hazır metinlerin başına eklendi; kendi metnini yazarsan sen de en başa ekle.", language)}
            </Text>
          </View>
          <PrimaryButton tone="secondary" icon="message-text-outline" onPress={() => actions.messageSeller(listing.id, listing.ownerId, listing.title)}>Satıcıya mesaj yaz</PrimaryButton>
          <PrimaryButton tone="soft" icon="cash-check" onPress={() => actions.claimSale(listing.id, listing.ownerId, listing.title)}>Sattım — satıcıya bildir</PrimaryButton>
          <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600", lineHeight: 16 }}>{translateCopy("Satışını satıcı sisteme ekleyince komisyonun başlar. Kendi yönteminle bir satış yaptıysan buradan satıcıya bildir.", language)}</Text>
          <Pressable accessibilityRole="button" onPress={() => actions.leave(partnership.id, listing.title)} style={({ pressed }) => ({ alignItems: "center", flexDirection: "row", gap: 6, justifyContent: "center", opacity: pressed ? 0.6 : 1, paddingVertical: 6 })}>
            <MaterialCommunityIcons name="exit-to-app" size={15} color={colors.muted} />
            <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Ortaklıktan ayrıl", language)}</Text>
          </Pressable>
        </>
      ) : partnership.status === "rejected" ? (
        <View style={{ gap: 8 }}>
          <View style={{ backgroundColor: colors.warningSoft, borderColor: colors.line, borderRadius: 10, borderWidth: 1, gap: 4, padding: 12 }}>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
              <MaterialCommunityIcons name="account-cancel-outline" size={16} color={colors.warning} />
              <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>{translateCopy("Başvuru reddedildi", language)}</Text>
            </View>
            <Text selectable style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>{displayText(partnership.rejectionReason || "Satıcı bu başvuruyu uygun görmedi.")}</Text>
          </View>
          <PrimaryButton icon="refresh" onPress={() => actions.reapply(listing.id)}>{translateCopy("Tekrar başvur", language)}</PrimaryButton>
          <PrimaryButton tone="secondary" icon="message-text-outline" onPress={() => actions.messageSeller(listing.id, listing.ownerId, listing.title)}>Satıcıya mesaj yaz</PrimaryButton>
        </View>
      ) : partnership.status === "pending" ? (
        <View style={{ gap: 8 }}>
          <Text selectable style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>{t("partnerApprovalPendingNote")}{partnership.note ? ` “${partnership.note}”` : ""}</Text>
          <PrimaryButton tone="secondary" icon="message-text-outline" onPress={() => actions.messageSeller(listing.id, listing.ownerId, listing.title)}>Satıcıya mesaj yaz</PrimaryButton>
          <Pressable accessibilityRole="button" onPress={() => actions.withdraw(partnership.id, displayListingTitle(listing.title))} style={({ pressed }) => ({ alignItems: "center", flexDirection: "row", gap: 6, justifyContent: "center", opacity: pressed ? 0.6 : 1, paddingVertical: 6 })}>
            <MaterialCommunityIcons name="undo-variant" size={15} color={colors.muted} />
            <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Başvuruyu geri çek", language)}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <View style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 10, borderWidth: 1, gap: 4, padding: 12 }}>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
              <MaterialCommunityIcons name="account-off-outline" size={16} color={colors.muted} />
              <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>{translateCopy(partnership.status === "blocked" ? "Ortaklık kapatıldı" : partnership.status === "completed" ? "Ortaklık tamamlandı" : "Ortaklık sonlandırıldı", language)}</Text>
            </View>
            <Text selectable style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>{translateCopy(partnership.status === "blocked" ? "Bu ortaklık satıcı tarafından kapatıldı; bu ürünü artık ortak olarak tanıtamazsın." : "Bu ortaklık sona erdi; bu ürünü artık ortak olarak tanıtamazsın.", language)}</Text>
          </View>
          <PrimaryButton tone="secondary" icon="message-text-outline" onPress={() => actions.messageSeller(listing.id, listing.ownerId, listing.title)}>Satıcıya mesaj yaz</PrimaryButton>
        </View>
      )}

      {/* Yalnız aktif/bekleyen ortaklıkta: reddedilen/sonlandırılan kartta da "Sıradaki aksiyon:
          Satıcı onayı bekleniyor" yazıyordu (yanlış durum). */}
      {partnership.status === "active" || partnership.status === "pending" ? (
        <PartnerActionBand
          active={partnership.status === "active"}
          leadCount={listingLeads.length}
          sellerPaidCount={sellerPaidCount}
          onCopy={() => actions.copy("Satış bağlantısı", url)}
          onShare={() => actions.share(listing.id, partnership.refCode)}
        />
      ) : null}

      <SectionTitle title="Performans" />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Metric label="Talep" value={`${listingLeads.length}`} />
        <Metric label="Satış" value={`${listingSales.length}`} />
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Metric label="Kazanç" value={moneyIn(earned, listing.currency)} />
        <Metric label="Ödenen" value={`${paidCount}`} />
      </View>
      {/* Dönüşüm hunisi: talep → satış (link/tıklama takibi YOK — model gereği). */}
      {listingLeads.length > 0 ? (
        <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderRadius: 10, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 12, paddingVertical: 8 }}>
          <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "800" }}>{listingLeads.length} {translateCopy("talep", language)}</Text>
          <MaterialCommunityIcons name="chevron-right" size={14} color={colors.subtle} />
          <Text style={{ color: colors.primaryDark, fontSize: 11.5, fontWeight: "900" }}>{listingSales.length} {translateCopy("satış", language)}{listingLeads.length > 0 ? ` (%${Math.min(100, Math.round((listingSales.length / listingLeads.length) * 100))})` : ""}</Text>
        </View>
      ) : null}

      {listingLeads.length > 0 ? <SectionTitle title="Gelen talepler" action="Benim bağlantım" /> : null}
      {listingLeads.map((lead) => (
        <View key={lead.id} style={{ backgroundColor: colors.surfaceAlt, borderRadius: 8, gap: 6, padding: 12 }}>
          <Text selectable style={{ color: colors.ink, fontSize: 15, fontWeight: "900" }}>{[lead.buyerName, lead.buyerPhone].filter(Boolean).join(" · ")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <StatusPill label={lead.status === "converted" ? "Satışa döndü" : lead.status === "interested" ? "İlgileniyor" : lead.status === "contacted" ? "İletişimde" : lead.status === "lost" ? "Kayıp" : "Yeni"} tone={lead.status === "converted" ? "success" : "info"} />
            <StatusPill label={sourceLabels[lead.source]} />
            <StatusPill label={intentLabels[lead.intent]} tone={lead.intent === "hot" ? "warning" : "info"} />
          </View>
          <Text selectable style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>{lead.note}</Text>
          {lead.status !== "converted" ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {([["contacted", "İletişimde"], ["interested", "İlgileniyor"], ["lost", "Kayıp"]] as const).map(([st, lbl]) => {
                const on = lead.status === st;
                return (
                  <Pressable key={st} onPress={() => actions.updateLeadStatus(lead.id, st)} style={{ backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, justifyContent: "center", minHeight: 40, paddingHorizontal: 12, paddingVertical: 6 }}>
                    <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 11.5, fontWeight: "800" }}>{translateCopy(lbl, language)}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      ))}

      {listingSales.length > 0 ? <SectionTitle title="Komisyonlar" /> : null}
      {listingSales.map((sale) => (
        <View key={sale.id} style={{ borderTopColor: colors.line, borderTopWidth: 1, gap: 10, paddingTop: 12 }}>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Metric label="Satış" value={moneyIn(sale.amount, listing.currency)} />
            <Metric label="Komisyon" value={moneyIn(sale.commissionAmount, listing.currency)} />
          </View>
          {sale.bonusApplied ? <StatusPill label={`${translateCopy("Bonus dahil", language)} +${moneyIn(sale.bonusApplied, listing.currency)}`} tone="success" /> : null}
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Metric label="Adet" value={`${sale.quantity ?? 1}`} />
            <Metric label="İade sonu" value={sale.returnUntil ?? "-"} />
          </View>
          <StatusPill label={saleLabels[sale.status]} tone={sale.status === "paid" ? "success" : sale.status === "disputed" ? "danger" : sale.status === "cancelled" ? "neutral" : "warning"} />
          {/* Faz 2: alıcı doğrulama durumu (güven sinyali). */}
          {sale.buyerConfirmedAt || sale.buyerConfirmStatus === "confirmed" ? (
            <StatusPill label={translateCopy("Alıcı onayladı ✓", language)} tone="success" />
          ) : sale.buyerConfirmStatus === "disputed" ? (
            <StatusPill label={translateCopy("Alıcı itiraz etti", language)} tone="warning" />
          ) : sale.buyerConfirmToken ? (
            <StatusPill label={translateCopy("Alıcı onayı bekleniyor", language)} tone="warning" />
          ) : null}
          {/* Anlaşmazlıkta not = gerekçe; aynı metin iki kez yazılmasın → gerekçe kutusu gösterilir. */}
          {sale.payoutNote && sale.status !== "disputed" ? <Text selectable style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>{sale.payoutNote}</Text> : null}
          <DisputeNote sale={sale} partnerId={partnership.partnerId} sellerId={listing.ownerId} currentUserId={currentUser.id} />
          {sale.status === "seller_paid" || sale.status === "disputed" ? <PrimaryButton tone="soft" onPress={() => actions.updateSaleStatus(sale.id, "paid")}>{sale.status === "disputed" ? "Çözüldü · Ödemeyi Aldım" : "Ödemeyi Aldım"}</PrimaryButton> : null}
          {sale.status !== "paid" && sale.status !== "cancelled" && sale.status !== "disputed" ? <PrimaryButton tone="secondary" onPress={() => actions.dispute(sale.id)}>Anlaşmazlık Bildir</PrimaryButton> : null}
          <ReviewPrompt sale={sale} canReviewSale={canReviewSale} createSaleReview={createSaleReview} />
        </View>
      ))}
    </Card>
  );
}

function ReviewPrompt({
  canReviewSale,
  createSaleReview,
  sale
}: {
  canReviewSale: (saleId: string) => boolean;
  createSaleReview: (saleId: string, rating: number, comment: string) => unknown;
  sale: Sale;
}) {
  const { language } = useLanguage();
  // Paylaşılan form: puan önceden seçili gelmez, çift gönderim kilidi, en az 10 karakter, hata/başarı geri bildirimi.
  return (
    <SaleReviewForm
      saleId={sale.id}
      title={translateCopy("Satıcıyı değerlendir", language)}
      placeholder={language === "en" ? "How was the sales process, communication, and product information?" : "Satış süreci, iletişim ve ürün bilgisi nasıldı?"}
      canReviewSale={canReviewSale}
      createSaleReview={createSaleReview}
    />
  );
}

function PartnerActionBand({
  active,
  leadCount,
  onCopy,
  onShare,
  sellerPaidCount
}: {
  active: boolean;
  leadCount: number;
  onCopy: () => void;
  onShare: () => void;
  sellerPaidCount: number;
}) {
  const { language } = useLanguage();
  const label = !active
    ? "Satıcı onayı bekleniyor"
    : sellerPaidCount > 0
      ? "Ödeme onayı ver"
      : leadCount > 0
        ? "Talepleri takip et"
        : "Ürünü tanıt";
  const body = !active
    ? "Onaylanınca ortak olursun; ürünü kendi yönteminle tanıtırsın."
    : sellerPaidCount > 0
      ? "Satıcı ödeme bildirdi; aldıysan komisyonu kapat."
      : leadCount > 0
        ? "Müşterilerin durumunu ve satışa dönüşünü izle."
        : "İlk müşteriyi getirmek için bağlantını paylaş.";

  return (
    <View style={{ backgroundColor: active ? colors.infoSoft : colors.warningSoft, borderColor: colors.line, borderRadius: 8, borderWidth: 1, gap: 9, padding: 10 }}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
        <MaterialCommunityIcons name={active ? "rocket-launch-outline" : "clock-outline"} size={20} color={active ? colors.info : colors.warning} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} selectable style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>
            {translateCopy("Sıradaki aksiyon", language)}: {translateCopy(label, language)}
          </Text>
          <Text numberOfLines={2} selectable style={{ color: colors.muted, fontSize: 11, fontWeight: "800", lineHeight: 15 }}>
            {translateCopy(body, language)}
          </Text>
        </View>
      </View>
      {active ? (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <PrimaryButton tone="secondary" icon="content-copy" onPress={onCopy}>Bağlantıyı Kopyala</PrimaryButton>
          </View>
          <View style={{ flex: 1 }}>
            <PrimaryButton tone="soft" icon="share-variant-outline" onPress={onShare}>Paylaş</PrimaryButton>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function PanelFilterChip({ active, icon, label, onPress }: { active?: boolean; icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; onPress: () => void }) {
  const { language } = useLanguage();
  const translatedLabel = translateCopy(label, language);
  const width = Math.min(142, Math.max(82, translatedLabel.length * 8 + 42));

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: active ? colors.info : colors.surface,
        borderColor: active ? colors.info : colors.line,
        borderRadius: 999,
        borderWidth: 1,
        flexDirection: "row",
        gap: 6,
        justifyContent: "center",
        minHeight: 38,
        opacity: pressed ? 0.72 : 1,
        paddingHorizontal: 10,
        width
      })}
    >
      <MaterialCommunityIcons name={icon} size={15} color={active ? "#FFFFFF" : colors.info} />
      <Text adjustsFontSizeToFit minimumFontScale={0.84} numberOfLines={1} style={{ color: active ? "#FFFFFF" : colors.ink, flex: 1, fontSize: 13, fontWeight: "900" }}>
        {translatedLabel}
      </Text>
    </Pressable>
  );
}

function GuvenBadge({ rating }: { rating: number }) {
  const { language } = useLanguage();
  // Puanı olmayan satıcı "Düşük güven" DEĞİL "Yeni"dir (yeni/demo satıcıya haksız damga vurmayı önler).
  const level = rating <= 0 ? { label: "Yeni", color: colors.primaryDark, bg: colors.primarySoft } : rating >= 4.7 ? { label: "Yüksek", color: colors.success, bg: colors.successSoft } : rating >= 4.3 ? { label: "Orta", color: colors.gold, bg: colors.goldSoft } : { label: "Düşük", color: colors.muted, bg: colors.surfaceAlt };
  const icon = rating <= 0 ? "sprout-outline" as const : "shield-check" as const;
  return (
    <View style={{ alignItems: "center", alignSelf: "flex-start", backgroundColor: level.bg, borderRadius: 999, flexDirection: "row", gap: 4, paddingHorizontal: 8, paddingVertical: 3 }}>
      <MaterialCommunityIcons name={icon} size={12} color={level.color} />
      <Text style={{ color: level.color, fontSize: 11, fontWeight: "900" }}>{translateCopy(level.label, language)}</Text>
    </View>
  );
}


// Gerçek (ortaklığa açık) ürün yokken dürüst boş-durum — çıkmaz veren örnek ilanlar yerine.
function NoOpportunities({ language }: { language: "tr" | "en" }) {
  return (
    <View style={{ alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 20 }}>
      <Mascot name="thinking" size={150} />
      <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900", textAlign: "center" }}>{translateCopy("Şu an ortaklığa açık ürün yok", language)}</Text>
      <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600", lineHeight: 19, maxWidth: 460, textAlign: "center" }}>{translateCopy("Platform yeni büyüyor. Satıcılar ürünlerini ortak satışa açtıkça buraya gerçek fırsatlar düşer ve tek tıkla ortak olabilirsin. Sen de kendi ürününü ekleyip ortaklara açabilirsin.", language)}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "center" }}>
        <PrimaryButton href="/explore" icon="compass-outline">{translateCopy("Ürünleri keşfet", language)}</PrimaryButton>
        <PrimaryButton href="/create" tone="secondary" icon="store-plus-outline">{translateCopy("Kendi ürününü ekle", language)}</PrimaryButton>
      </View>
    </View>
  );
}

function OppRow({ listing, owner, joined: joinedAs, nearMe, onJoin, onDetail }: { listing: Listing; owner?: User; joined?: Partnership["status"]; nearMe?: boolean; onJoin: () => void; onDetail: () => void }) {
  const { language } = useLanguage();
  const joined = Boolean(joinedAs);
  return (
    <View style={{ alignItems: "center", borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: "row", paddingVertical: 12 }}>
      <View style={{ alignItems: "center", flex: 2.4, flexDirection: "row", gap: 10, minWidth: 0 }}>
        <View style={{ backgroundColor: colors.line, borderRadius: 10, height: 46, overflow: "hidden", width: 46 }}>
          <SafeRemoteImage uri={listing.image} accessibilityLabel={displayListingTitle(listing.title)} style={{ height: "100%", width: "100%" }} contentFit="cover" transition={120} />
        </View>
        <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{displayListingTitle(listing.title)}</Text>
          <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, fontWeight: "600" }}>{displayText(listing.category)}</Text>
        </View>
      </View>
      <View style={{ flex: 1.4, gap: 1, minWidth: 0 }}>
        <View style={{ alignItems: "center", flexDirection: "row", gap: 4 }}>
          <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 12, fontWeight: "800" }}>{owner?.name ?? translateCopy("Satıcı", language)}</Text>
          {owner?.verifiedPhone || owner?.verifiedIdentity ? <MaterialCommunityIcons name="check-decagram" size={12} color={colors.primary} /> : null}
        </View>
        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, fontWeight: "600" }}>{(owner?.rating ?? 0) > 0 ? `★ ${(owner?.rating ?? 0).toFixed(1)}` : translateCopy("Yeni satıcı", language)}</Text>
      </View>
      <View style={{ flex: 0.9 }}>
        <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "900" }}>{listing.commissionType === "rate" ? `%${listing.commissionValue}` : money(commissionAmount(listing))}</Text>
        <Text style={{ color: colors.subtle, fontSize: 10, fontWeight: "700" }}>{translateCopy("Kazanç", language)} {money(commissionAmount(listing))}</Text>
      </View>
      <View style={{ alignItems: "center", flex: 1, flexDirection: "row", gap: 3, minWidth: 0 }}>
        {nearMe ? <MaterialCommunityIcons name="map-marker" size={13} color={colors.primary} /> : null}
        <Text numberOfLines={1} style={{ color: nearMe ? colors.primaryDark : colors.ink, flexShrink: 1, fontSize: 12, fontWeight: nearMe ? "900" : "700" }}>{displayText(listing.location)}</Text>
      </View>
      <Text style={{ color: colors.ink, flex: 0.9, fontSize: 12, fontWeight: "700" }}>{listing.stockCount} {translateCopy("adet", language)}</Text>
      <View style={{ flex: 0.8 }}><GuvenBadge rating={owner?.rating ?? 0} /></View>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 6, width: 150 }}>
        <Pressable onPress={onJoin} disabled={joined} accessibilityRole="button" accessibilityState={{ disabled: joined }} style={({ pressed }) => ({ alignItems: "center", backgroundColor: joined ? colors.surfaceAlt : colors.primary, borderColor: joined ? colors.line : colors.primary, borderRadius: 8, borderWidth: 1, opacity: pressed ? 0.85 : 1, paddingHorizontal: 12, paddingVertical: 7 })}>
          <Text numberOfLines={1} style={{ color: joined ? colors.muted : "#FFFFFF", fontSize: 12, fontWeight: "900" }}>{translateCopy(joinedAs === "pending" ? "Bekliyor" : joinedAs === "blocked" ? "Kapalı" : joined ? "Ortak" : "Ortak ol", language)}</Text>
        </Pressable>
        <Pressable onPress={onDetail} style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 8, borderWidth: 1, opacity: pressed ? 0.85 : 1, paddingHorizontal: 10, paddingVertical: 7 })}>
          <Text style={{ color: colors.ink, fontSize: 12, fontWeight: "800" }}>{translateCopy("Detay", language)}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function OppMiniRow({ title, image, right, sub }: { title: string; image?: string; right: string; sub: string }) {
  const { language } = useLanguage();
  return (
    <View style={{ alignItems: "center", borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: "row", gap: 10, paddingVertical: 10 }}>
      <View style={{ backgroundColor: colors.line, borderRadius: 10, height: 44, overflow: "hidden", width: 44 }}>
        {image ? <SafeRemoteImage uri={image} accessibilityLabel={displayListingTitle(title)} style={{ height: "100%", width: "100%" }} contentFit="cover" transition={120} /> : null}
      </View>
      <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{displayListingTitle(title)}</Text>
        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, fontWeight: "600" }}>{translateCopy(sub, language)}</Text>
      </View>
      <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "900" }}>{right}</Text>
    </View>
  );
}

function ShareRow({ title, url, onCopy, compact, clicks, leads }: { title: string; url: string; onCopy: () => void; compact?: boolean; clicks?: number; leads?: number }) {
  const { language } = useLanguage();
  const showPerf = clicks !== undefined || leads !== undefined;
  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
      <MaterialCommunityIcons name="link-variant" size={18} color={colors.primary} />
      <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{displayListingTitle(title)}</Text>
        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: compact ? 10 : 11, fontWeight: "600" }}>{url}</Text>
        {/* Link başına performans: hangi linkin tıklama/talep getirdiği ortağa görünür. */}
        {showPerf ? (
          <View style={{ alignItems: "center", flexDirection: "row", gap: 12, marginTop: 1 }}>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 3 }}>
              <MaterialCommunityIcons name="cursor-default-click-outline" size={11} color={(clicks ?? 0) > 0 ? colors.primaryDark : colors.subtle} />
              <Text style={{ color: (clicks ?? 0) > 0 ? colors.primaryDark : colors.subtle, fontSize: 10.5, fontWeight: "800" }}>{clicks ?? 0} {translateCopy("tıklama", language)}</Text>
            </View>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 3 }}>
              <MaterialCommunityIcons name="phone-in-talk-outline" size={11} color={(leads ?? 0) > 0 ? colors.success : colors.subtle} />
              <Text style={{ color: (leads ?? 0) > 0 ? colors.success : colors.subtle, fontSize: 10.5, fontWeight: "800" }}>{leads ?? 0} {translateCopy("talep", language)}</Text>
            </View>
          </View>
        ) : null}
      </View>
      <Pressable onPress={onCopy} hitSlop={8} accessibilityRole="button" accessibilityLabel={translateCopy("Bağlantıyı kopyala", language)} style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 8, borderWidth: 1, height: 32, justifyContent: "center", opacity: pressed ? 0.7 : 1, width: 32 })}>
        <MaterialCommunityIcons name="content-copy" size={15} color={colors.primaryDark} />
      </Pressable>
    </View>
  );
}

function PerfMetric({ icon, label, value }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; value: string }) {
  const { language } = useLanguage();
  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
      <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 10, height: 38, justifyContent: "center", width: 38 }}>
        <MaterialCommunityIcons name={icon} size={18} color={colors.primaryDark} />
      </View>
      <View style={{ gap: 1 }}>
        <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900" }}>{value}</Text>
        <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "700" }}>{translateCopy(label, language)}</Text>
      </View>
    </View>
  );
}

function PanelDropdown({ label, value, options, onSelect }: { label: string; value: string | number; options: Array<{ label: string; value: string | number }>; onSelect: (v: string | number) => void }) {
  const { language } = useLanguage();
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);
  const active = value !== "" && value !== 0;
  // ÇAPALI KATMAN: ebeveyne-absolute liste `overflow:hidden` kart içinde kırpılıyor,
  // kart alttaysa ekran dışına taşıyordu. Artık portal + tetikleyiciye çapalı.
  const { ref: anchorRef, rect: anchorRect, measure } = useAnchor(open);
  return (
    <View>
      <View ref={anchorRef} collapsable={false} onLayout={measure}>
        <Pressable onPress={() => { if (open) { setOpen(false); return; } measure(); setOpen(true); }} style={{ alignItems: "center", backgroundColor: active ? colors.primarySoft : colors.surfaceAlt, borderColor: active ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 12, paddingVertical: 7 }}>
          <Text style={{ color: active ? colors.primaryDark : colors.ink, fontSize: 12, fontWeight: active ? "900" : "700" }}>{translateCopy(active && selected ? selected.label : label, language)}</Text>
          <MaterialCommunityIcons name={open ? "chevron-up" : "chevron-down"} size={14} color={colors.muted} />
        </Pressable>
      </View>
      <AnchoredDropdown visible={open} anchor={anchorRect} onClose={() => setOpen(false)} maxHeight={300} minWidth={190}>
        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
          {options.map((opt) => {
            const isSel = opt.value === value;
            return (
              <Pressable key={`${opt.value}`} onPress={() => { onSelect(opt.value); setOpen(false); }} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.surfaceAlt : "transparent", flexDirection: "row", gap: 8, paddingHorizontal: 14, paddingVertical: 9 })}>
                <MaterialCommunityIcons name={isSel ? "check-circle" : "circle-outline"} size={15} color={isSel ? colors.primary : colors.subtle} />
                <Text style={{ color: colors.ink, fontSize: 13, fontWeight: isSel ? "900" : "600" }}>{translateCopy(opt.label, language)}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </AnchoredDropdown>
    </View>
  );
}
