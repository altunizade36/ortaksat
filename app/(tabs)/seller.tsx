import { ListingStrengthCard } from "@/components/listing-strength";
import { OfferHistory } from "@/components/offer-history";
import { Fact, HeaderAction, InlineNote, ListingStatusBadge, PanelLabel, RowAction, SmallButton, StatusTab, StripStat } from "@/components/panel-kit";
import { UserAvatar } from "@/components/user-avatar";
import { ListingQuotaBar, useListingQuota } from "@/components/listing-limit";
import { HorizontalScroll } from "@/components/horizontal-scroll";
import { listingCategoryTrail } from "@/lib/mobile-catalog";
import { CompactFooter } from "@/components/compact-footer";
import { displayListingTitle } from "@/lib/listing-title";
import { isMobileApp } from "@/lib/mobile-app";
import { MobileMyListings } from "@/components/mobile/my-listings";
import { MaterialCommunityIcons } from "@/components/icons";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from "react-native";

import { Alert } from "@/lib/alert";

import { colors } from "@/components/colors";
import { SaleReviewForm } from "@/components/reviews/sale-review-form";
import { ReasonModal } from "@/components/reason-modal";
import { RecordSaleModal } from "@/components/record-sale-modal";
import { CommissionOverrideModal } from "@/components/commission-override-modal";
import { AgreementCard, DisputeNote } from "@/components/agreement-card";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { useIsWideWeb, useMounted } from "@/lib/layout";
import { QuickStart } from "@/components/quick-start";
import { MiniBarChart } from "@/components/mini-bar-chart";
import { Card, EmptyState, Metric, PrimaryButton, SectionTitle, StatusPill } from "@/components/ui";
import { commissionAmount, commissionValueLabel, effectiveCommissionAmount, moneyGrouped, moneyIn, partnershipBonusFor, partnershipProposal, partnershipTerms } from "@/lib/format";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { haptic } from "@/lib/haptics";
import { shareOrCopy } from "@/lib/share";
import { categoryConversion } from "@/lib/conversion";
import { useNativeRefresh } from "@/lib/use-native-refresh";
import { loadClickCounts } from "@/lib/live-service";
import { searchKey } from "@/lib/locale";
import { parseTrPrice } from "@/lib/validation";
import { matchesQuery } from "@/lib/search";
import { displayText } from "@/lib/text";
import { calculateUserTrustScores } from "@/lib/trust-score";
import type { Lead, LeadSource, Listing, Partnership, PurchaseIntent, Sale, SaleStatus } from "@/lib/types";
import { useStore } from "@/lib/use-store";
import { saleStatusLabels } from "@/lib/status-labels";
import { isDisputedSale, isOpenSale } from "@/lib/commission-buckets";
import { listingStatusLabels } from "@/lib/mobile-listing";
import { setChatDraft } from "@/lib/chat-starters";
import { showToast } from "@/lib/toast";
import { DisputeModal } from "@/components/dispute-modal";
import { NativeAdvancedFrame } from "@/components/mobile/advanced-frame";
import { WebContainer } from "@/components/web-container";
import { leadLabel } from "@/lib/lead-status";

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

type SellerFilter = "all" | "needsAction" | "active" | "pending" | "paused" | "sold" | "withLeads" | "applications" | "payments" | "lowStock";

// Komisyonu satıcıdan hâlâ "beklenen" satış: ödenmemiş, iptal ve anlaşmazlık hariç.
// (İptal/anlaşmazlık "bekleyen ödeme" sayılmamalı — aksi hâlde sonsuza dek nag eder.)
// Tek tanım: lib/commission-buckets.ts (Kazançlarım ve Ortaklık merkezi de aynı kümeyi kullanır).
const saleIsOwed = isOpenSale;

export default function SellerScreen() {
  // Hidrasyon-gate (#418): SSG-verisiz ↔ istemci-veri uyuşmazlığı için mount'a
  // kadar iskelet.
  const mounted = useMounted();
  const params = useLocalSearchParams<{ view?: string }>();
  if (!mounted) return <ScreenSkeleton />;
  if (isMobileApp && params.view !== "advanced") return <MobileMyListings />;
  // Native ayrıntılı panel: başlık geçmişe bağlı kalmasın (bkz. NativeAdvancedFrame).
  if (isMobileApp) return <NativeAdvancedFrame title="Satış ve Ödeme Yönetimi" hubParams><SellerScreenInner /></NativeAdvancedFrame>;
  return <SellerScreenInner />;
}

function SellerScreenInner() {
  const { language, t } = useLanguage();
  const router = useRouter();
  const {
    approvePartnership,
    endPartnership,
    unblockPartnership,
    canReviewSale,
    createSaleReview,
    createSaleFromLead,
    recordSaleForPartner,
    currentUser,
    categoryTree,
    findUser,
    leads,
    listings,
    partnerships,
    rejectPartnership,
    reports,
    reviews,
    sales,
    startConversation,
    updateLeadStatus,
    updateListingStatus,
    removeListing,
    updateListingInventory,
    updateSaleStatus,
    recordBatchPayout,
    setPartnershipCommission,
    refreshMarketplace,
    refreshUserData,
    offers,
    sellerRespondOffer
  } = useStore();
  const { quota: listingQuota } = useListingQuota();
  const { refreshing, onRefresh } = useNativeRefresh(() => Promise.all([refreshMarketplace(), refreshUserData()]));
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<SellerFilter>("all");
  // Sekmeler: İlanlar (varsayılan) / Gelen teklifler. "Özet" sekmesi 2026-12-05'te kaldırıldı: bekleyen
  // işler başlık altında çip, rakamlar tek şerit oldu; sahte ilerleme çubuklu "Satış hattı" anlamsızdı.
  const [panelTab, setPanelTab] = useState<"ilanlar" | "teklifler">("ilanlar");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // Kullanıcının ELLE kapattığı ilanlar (oto-açılmayı ezer).
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  // Toplu işlem: seçili ilan kimlikleri (Trendyol tarzı çoklu seçim).
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const isWideWeb = useIsWideWeb();
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [saleTarget, setSaleTarget] = useState<{ partnershipId: string; listingId: string; partnerName: string; price: number; currency?: string; commissionType: "rate" | "fixed"; commissionValue: number; leadId?: string } | null>(null);
  const [commissionTarget, setCommissionTarget] = useState<{ partnershipId: string; partnerName: string; currency?: string; defaultLabel: string; currentType?: "rate" | "fixed"; currentValue?: number; floorType?: "rate" | "fixed"; floorValue?: number } | null>(null);
  // Ortak satırında anlaşma kartı (şartlar + geçmiş) açık olan ortaklık.
  const [agreementOpenId, setAgreementOpenId] = useState<string | null>(null);
  const [clickCounts, setClickCounts] = useState<Record<string, number>>({});
  // Grafik yalnız istemcide (new Date) render edilsin — SSG hydration uyuşmazlığı olmasın.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Bildirim derin-linki (?focus=<listingId>): ilgili ilanın talep/ödeme yönetimini aç,
  // filtreleri temizle ve listede en üste al.
  const params = useLocalSearchParams<{ focus?: string; tab?: string }>();
  const focusId = Array.isArray(params.focus) ? params.focus[0] : params.focus;
  const tabParam = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  useEffect(() => {
    if (focusId) { setExpandedId(focusId); setFilter("all"); setQuery(""); }
    // Sekme hedefi: açık ?tab= varsa ona git; yoksa odaklı ilan varsa "İlanlarım" sekmesini aç.
    // KRİTİK: odaklanan ilan YALNIZ "İlanlarım" sekmesinde render olur → eskiden satış/ödeme/
    // lead/başvuru bildirimleri (tab'sız ?focus=) özet sekmesinde kalıp hedef ilan GÖRÜNMÜYORDU.
    if (tabParam === "teklifler" || tabParam === "ilanlar") setPanelTab(tabParam);
    else if (tabParam === "ozet") setPanelTab("ilanlar");
    else if (focusId) setPanelTab("ilanlar");
  }, [focusId, tabParam]);

  const myListings = listings.filter((listing) => listing.ownerId === currentUser.id && listing.status !== "rejected" && listing.status !== "archived");
  // Reddedilen ilanlar myListings'ten çıkarılır ama SATICI onları görmeli (eskiden sessizce
  // yok oluyorlardı — neden/düzenle/yeniden-gönder yoktu). Ayrı bir uyarı bölümünde gösterilir.
  const rejectedListings = listings.filter((listing) => listing.ownerId === currentUser.id && listing.status === "rejected");
  const myListingIds = new Set(myListings.map((listing) => listing.id));
  const myPartnershipIds = partnerships.filter((partnership) => myListingIds.has(partnership.listingId)).map((partnership) => partnership.id);
  const partnershipIdsKey = myPartnershipIds.join(",");

  // Y12: tıklama (referral_clicks) verisi GERİ AÇILDI. K1, tıklamayı KURCALANAMAZ + ilan-sahibi
  // okunur yaptı ("rc partner or owner reads clicks" RLS). Satıcı, ortaklarının GERÇEK tık
  // performansını (ilan başına) görür. loadClickCounts yalnız satıcının ilanlarına ait
  // partnership'leri okur (RLS ile korunur).
  useEffect(() => {
    const ids = partnershipIdsKey ? partnershipIdsKey.split(",") : [];
    if (ids.length === 0) { setClickCounts({}); return; }
    let alive = true;
    void loadClickCounts(ids).then((c) => { if (alive) setClickCounts(c); });
    return () => { alive = false; };
  }, [partnershipIdsKey]);
  // useMemo: her render yeni referans, activitySeries chart'ını boşa tetikliyordu. Stable store-dep.
  const myLeads = useMemo(() => {
    const ids = new Set(listings.filter((l) => l.ownerId === currentUser.id && l.status !== "rejected" && l.status !== "archived").map((l) => l.id));
    return leads.filter((lead) => ids.has(lead.listingId));
  }, [leads, listings, currentUser.id]);
  // Yanıt bekleyen teklifler (en yenisi üstte) — satıcının en aksiyon-gerektiren işi.
  const [counterFor, setCounterFor] = useState<string | null>(null);
  const [counterAmount, setCounterAmount] = useState("");
  const [counterErr, setCounterErr] = useState<string | null>(null);
  const pendingOffers = offers
    .filter((o) => o.sellerId === currentUser.id && o.status === "pending")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // Kabul edilenler "Anlaşmalar" bölümünde kalır — yoksa kabul ettiğin an gözden kayboluyordu.
  const acceptedOffers = useMemo(
    () => offers
      .filter((o) => o.sellerId === currentUser.id && o.status === "accepted")
      .sort((a, b) => (b.respondedAt ?? b.createdAt).localeCompare(a.respondedAt ?? a.createdAt))
      .slice(0, 20),
    [offers, currentUser.id]
  );
  function messageBuyer(listingId: string, buyerId: string) {
    // Otomatik mesaj gönderilmez: sohbet boş açılır, mesajı kullanıcı yazar (bkz. lib/chat-starters.ts).
    const c = startConversation(listingId, buyerId, "");
    if (c) router.push({ pathname: "/chat/[id]", params: { id: c.id } });
  }
  // Son 14 gün gelen talep serisi (gerçek createdAt; istemci tarafında hesaplanır).
  const activitySeries = useMemo(() => {
    const now = new Date();
    const out: Array<{ label: string; value: number }> = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const value = myLeads.filter((l) => (l.createdAt ?? "").slice(0, 10) === key).length;
      out.push({ label: `${d.getDate()}.${d.getMonth() + 1}`, value });
    }
    return out;
  }, [myLeads]);
  // Satıcının TÜM satışları — arşivlenen ilanlarınkiler DAHİL. Eskiden arşivlenen ilanın açık
  // komisyonları panelden tamamen düşüyordu ve "Ödendi Bildir" yalnız ilan satırında olduğu için
  // satıcı o komisyonu hiç kapatamıyordu (para akışı takılıyordu).
  const ownedSales = sales.filter((sale) => {
    const owner = listings.find((l) => l.id === sale.listingId)?.ownerId;
    if (owner) return owner === currentUser.id;
    const partnership = partnerships.find((p) => p.id === sale.partnershipId);
    return partnership ? partnership.partnerId !== currentUser.id : false;
  });
  const mySales = ownedSales;
  const archivedOpenSales = ownedSales.filter((sale) => !myListingIds.has(sale.listingId) && (isOpenSale(sale) || isDisputedSale(sale)));
  const myApplications = partnerships.filter((partnership) => myListingIds.has(partnership.listingId) && partnership.status === "pending");
  // "Açık/ödenecek" komisyon = henüz ödenmemiş AMA iptal/anlaşmazlık DIŞI satışlar.
  // cancelled (iptal) hiç ödenmez; disputed (çözülene dek) limbo — ikisi de "açık
  // komisyon" ve "panel temiz" sinyalini kalıcı bozmasın.
  const isOwedSale = saleIsOwed;
  const openCommission = mySales.filter(isOwedSale).reduce((sum, sale) => sum + sale.commissionAmount, 0);
  // Anlaşmazlıktaki (disputed) komisyonlar "açık"tan düşülür ama gizlenmemeli — ayrı tile.
  const disputedCommission = mySales.filter((sale) => sale.status === "disputed").reduce((sum, sale) => sum + sale.commissionAmount, 0);
  const newLeads = myLeads.filter((lead) => lead.status === "new");
  const convertedLeads = myLeads.filter((lead) => lead.status === "converted");
  const unpaidSales = mySales.filter(isOwedSale);
  const lowStockListings = myListings.filter((listing) => listing.status === "active" && listing.stockCount <= 3);
  const activePartnerCount = partnerships.filter((partnership) => myListingIds.has(partnership.listingId) && partnership.status === "active").length;
  const totalActionCount = newLeads.length + myApplications.length + unpaidSales.length + lowStockListings.length;
  const totalConversionRate = myLeads.length > 0 ? Math.round((convertedLeads.length / myLeads.length) * 100) : 0;
  const sellerHealth =
    totalActionCount === 0
      ? { label: "Panel temiz", tone: "success" as const, detail: "Yeni aksiyon yok; ilan ve ortak performansını izlemeye devam et." }
      : { label: "Aksiyon gerekli", tone: "warning" as const, detail: "Başvuru, talep, ödeme veya stok bekleyen işleri sırayla kapat." };
  const tokens = searchKey(query).split(" ").filter(Boolean);
  const visibleListings = myListings.filter((listing) => {
    const listingLeads = myLeads.filter((lead) => lead.listingId === listing.id);
    const listingSales = mySales.filter((sale) => sale.listingId === listing.id);
    const pendingApplications = partnerships.filter((partnership) => partnership.listingId === listing.id && partnership.status === "pending");
    const listingNeedsAction =
      listingLeads.some((lead) => lead.status === "new") ||
      listingSales.some(saleIsOwed) ||
      listing.stockCount <= 3 ||
      pendingApplications.length > 0;
    if (filter === "needsAction" && !listingNeedsAction) return false;
    if (filter === "active" && listing.status !== "active") return false;
    if (filter === "paused" && listing.status !== "paused") return false;
    if (filter === "pending" && listing.status !== "pending_review" && listing.status !== "draft") return false;
    if (filter === "sold" && listing.status !== "sold") return false;
    if (filter === "withLeads" && listingLeads.length === 0) return false;
    if (filter === "applications" && pendingApplications.length === 0) return false;
    if (filter === "payments" && !listingSales.some((sale) => saleIsOwed(sale) || sale.status === "disputed")) return false;
    if (filter === "lowStock" && !(listing.status === "active" && listing.stockCount <= 3)) return false;
    if (tokens.length === 0) return true;
    if (matchesQuery(listing, undefined, tokens)) return true;
    // Satıcının KENDİ kataloğu: harici ürün kodu (SKU) ile de ara — yüzlerce toplu-yüklü
    // ilanda ürünü koddan bulmak şart (genel site aramasına SKU eklenmez, satıcıya özel).
    const skuKey = searchKey(listing.externalId ?? "");
    return skuKey.length > 0 && tokens.every((tk) => skuKey.includes(tk));
  }).sort((a, b) => {
    // Derin-linkten gelen ilan her zaman en üstte.
    if (focusId) { if (a.id === focusId) return -1; if (b.id === focusId) return 1; }
    return sellerPriority(b, myLeads, mySales, partnerships) - sellerPriority(a, myLeads, mySales, partnerships);
  });


  function confirmRejectPartnership(partnershipId: string) {
    setRejectTargetId(partnershipId);
  }

  function confirmPaidSale(saleId: string) {
    Alert.alert(t("commissionPaidQuestion"), t("commissionPaidQuestionBody"), [
      { text: t("cancel"), style: "cancel" },
      { text: translateCopy("Ödendi Bildir", language), onPress: () => updateSaleStatus(saleId, "seller_paid") }
    ]);
  }

  function confirmRemoveListing(listingId: string) {
    // Tek net eylem: SİL. (Geçici gizleme için ayrı "Pasife Al" butonu zaten var — eskiden
    // aynı diyalogda iki seçenek web'de sıralı confirm'e dönüşüp kafa karıştırıyordu.)
    // removeListing: geçmişi olan ilanı ARŞİVLER (para/lead korunur), temiz ilanı GERÇEKTEN siler.
    const listing = listings.find((l) => l.id === listingId);
    const hasHistory = listing
      ? partnerships.some((p) => p.listingId === listingId) || leads.some((l) => l.listingId === listingId) || sales.some((s) => s.listingId === listingId)
      : false;
    Alert.alert(
      translateCopy("İlanı sil", language),
      hasHistory
        ? translateCopy("Bu ilanın talep/ortaklık/satış geçmişi var. İlan listenden kaldırılır ve arşivlenir; komisyon ve satış kayıtların korunur. Geçici gizlemek istersen bunun yerine \"Pasife Al\" kullan.", language)
        : translateCopy("İlan kalıcı olarak silinir. Geçici olarak gizlemek istersen bunun yerine \"Pasife Al\" kullanabilirsin.", language),
      [
        { text: t("cancel"), style: "cancel" },
        { text: translateCopy(hasHistory ? "Kaldır ve arşivle" : "Kalıcı sil", language), style: "destructive", onPress: () => removeListing(listingId) }
      ]
    );
  }

  // OTOMATİK MESAJ YOK (kural, bkz. lib/chat-starters.ts): sohbet boş açılır; öneri metni yalnız
  // yazı kutusuna TASLAK olarak konur, kullanıcı düzenleyip kendisi gönderir. Eskiden bu metin
  // tek dokunuşla karşı tarafa gidiyordu (talep satırında ham durum kodu "durum: new" dahil).
  function openConversation(listingId: string, receiverId: string | undefined, draft?: string) {
    if (!receiverId) return;
    const conversation = startConversation(listingId, receiverId, "");
    if (!conversation) return;
    if (draft) setChatDraft(conversation.id, draft);
    router.push({ pathname: "/chat/[id]", params: { id: conversation.id } });
  }
  const [disputeSaleId, setDisputeSaleId] = useState<string | null>(null);

  // Platform dışı satışını yapan satıcı ilanı tek tuşla "Satıldı" işaretler (yayından kalkar,
  // istenirse tekrar aktifleştirilir). Talep/satış varsa uyarır ama engellemez.
  function confirmMarkSold(listingId: string) {
    Alert.alert(
      translateCopy("Satıldı olarak işaretle", language),
      translateCopy("İlan \"Satıldı\" olarak işaretlenir ve yayından kaldırılır. İstediğinde tek tuşla tekrar aktifleştirebilirsin.", language),
      [
        { text: t("cancel"), style: "cancel" },
        { text: translateCopy("Satıldı", language), onPress: () => updateListingStatus(listingId, "sold") }
      ]
    );
  }

  function confirmEndPartnership(partnershipId: string, partnerName: string) {
    Alert.alert(
      translateCopy("Ortaklığı sonlandır", language),
      `${partnerName} ${translateCopy("ile ortaklığı sonlandırmak istiyor musun? Paylaşım linki artık lead getirmez. Kötüye kullanım varsa Engelle'yi seç.", language)}`,
      [
        { text: t("cancel"), style: "cancel" },
        { text: translateCopy("Sonlandır", language), onPress: () => endPartnership(partnershipId, "cancelled") },
        { text: translateCopy("Engelle", language), style: "destructive", onPress: () => endPartnership(partnershipId, "blocked") }
      ]
    );
  }

  // Engeli kaldır: blocked → cancelled. Ortaklık yeniden başlamaz; ortak isterse yeniden başvurur.
  function confirmUnblockPartnership(partnershipId: string, partnerName: string) {
    Alert.alert(
      translateCopy("Engeli kaldır", language),
      `${partnerName} ${translateCopy("için engeli kaldırmak istiyor musun? Ortaklık kendiliğinden yeniden başlamaz; ortak isterse bu ilana yeniden başvurabilir.", language)}`,
      [
        { text: t("cancel"), style: "cancel" },
        { text: translateCopy("Engeli kaldır", language), onPress: () => { void unblockPartnership(partnershipId); } }
      ]
    );
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  // Toplu işlem, yalnız seçili + o işleme uygun ilanlara uygulanır.
  // Moderasyon kaçağı yok: updateListingStatus, incelemedeki ilanı sahibin
  // "active" yapmasını zaten engeller.
  function bulkStatus(ids: string[], status: Listing["status"]) {
    ids.forEach((id) => updateListingStatus(id, status));
    clearSelection();
  }


  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
    <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, gap: 14, padding: 12, paddingBottom: 0 }} refreshControl={Platform.OS === "web" ? undefined : <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} />}>
      <WebContainer max={1280} padding={0} style={{ gap: 14 }}>
      {/* BAŞLIK (2026-12-05 yeniden tasarım): eski "Satıcı paneli" kartı 6 KPI kutusu (çoğu 0/%0), dev bir
          koyu buton ve iki tam genişlik şerit taşıyordu; menüden "İlanlarım"a gelen kullanıcı ilanlarını
          ikinci sekmede arıyordu. Şimdi: sade başlık + sağda eylemler, tek ince rakam şeridi (yalnız anlamlı
          değerler), bekleyen işler küçük çipler ve doğrudan ilan listesi. */}
      {/* Dar ekranda: başlık + "Yeni ilan" tek satır, ikincil eylemler altta kaydırılabilir tek sıra (eskiden 2 satıra taşıyordu). */}
      <View style={{ alignItems: "center", flexDirection: "row", gap: 12, paddingTop: isWideWeb ? 6 : 0 }}>
        <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
          <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: isWideWeb ? 26 : 22, fontWeight: "900", letterSpacing: -0.3 }}>{translateCopy("İlanlarım", language)}</Text>
          <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 13, fontWeight: "600" }}>
            {myListings.length === 0
              ? translateCopy("Henüz ilanın yok. İlk ilanını vererek başla.", language)
              : `${myListings.length} ${translateCopy("ilan", language)} · ${myListings.filter((l) => l.status === "active").length} ${translateCopy("yayında", language)}${myListings.filter((l) => l.status === "pending_review").length ? ` · ${myListings.filter((l) => l.status === "pending_review").length} ${translateCopy("incelemede", language)}` : ""}`}
          </Text>
        </View>
        {isWideWeb ? (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <HeaderAction icon="file-upload-outline" label="Toplu yükle" onPress={() => router.push("/toplu-ilan")} />
            <HeaderAction icon="swap-vertical" label="Mağaza sırası" onPress={() => router.push("/magaza-sirasi")} />
            <HeaderAction icon="storefront-outline" label="Mağazam" onPress={() => router.push({ pathname: "/store/[id]", params: { id: currentUser.id } })} />
            <HeaderAction primary icon="plus" label="Yeni ilan" onPress={() => router.push("/create")} />
          </View>
        ) : (
          <HeaderAction primary icon="plus" label="Yeni ilan" onPress={() => router.push("/create")} />
        )}
      </View>
      {!isWideWeb ? (
        <HorizontalScroll showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
          <HeaderAction icon="storefront-outline" label="Mağazam" onPress={() => router.push({ pathname: "/store/[id]", params: { id: currentUser.id } })} />
          <HeaderAction icon="swap-vertical" label="Mağaza sırası" onPress={() => router.push("/magaza-sirasi")} />
          <HeaderAction icon="file-upload-outline" label="Toplu yükle" onPress={() => router.push("/toplu-ilan")} />
        </HorizontalScroll>
      ) : null}

      {/* RAKAM ŞERİDİ: yalnız ilanı olan satıcıya; sıfır olan ikincil değerler gösterilmez. */}
      {myListings.length > 0 ? (
        <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 14, borderWidth: 1, flexDirection: "row", flexWrap: "wrap", overflow: "hidden" }}>
          <StripStat first wide={isWideWeb} label="Yayında" value={`${myListings.filter((l) => l.status === "active").length}`} hint={`${myListings.length} ${translateCopy("ilanın", language)}`} />
          <StripStat wide={isWideWeb} label="Aktif ortak" value={`${activePartnerCount}`} hint={myApplications.length ? `${myApplications.length} ${translateCopy("başvuru bekliyor", language)}` : translateCopy("ilanlarını paylaşanlar", language)} hintWarn={myApplications.length > 0} />
          <StripStat wide={isWideWeb} label="Ortakla satış" value={`${mySales.filter((sale) => sale.status !== "cancelled").length}`} hint={translateCopy("ortakların getirdi", language)} />
          <StripStat wide={isWideWeb} label="Bekleyen komisyon" value={openCommission > 0 ? moneyGrouped(mySales.filter(isOwedSale).map((sale) => ({ value: sale.commissionAmount, currency: listings.find((l) => l.id === sale.listingId)?.currency }))) : "—"} hint={mySales.some((sale) => sale.status === "paid") ? `${moneyGrouped(mySales.filter((sale) => sale.status === "paid").map((sale) => ({ value: sale.commissionAmount, currency: listings.find((l) => l.id === sale.listingId)?.currency })))} ${translateCopy("ödendi", language)}` : translateCopy("ortaklarına ödenecek", language)} warn={openCommission > 0} />
          {disputedCommission > 0 ? <StripStat wide={isWideWeb} label="İhtilaflı" value={moneyGrouped(mySales.filter((sale) => sale.status === "disputed").map((sale) => ({ value: sale.commissionAmount, currency: listings.find((l) => l.id === sale.listingId)?.currency })))} hint={translateCopy("çözüm bekliyor", language)} warn /> : null}
        </View>
      ) : null}

      {/* İlan sınırı (yalnız sınır tanımlı hesaplarda görünür). */}
      <ListingQuotaBar quota={listingQuota} />

      {/* BEKLEYEN İŞLER: yalnız sıfırdan büyük olanlar, tıklayınca listeyi o işe göre süzer. */}
      {(() => {
        const tasks = [
          { key: "applications", icon: "account-plus-outline", label: "ortak başvurusu", count: myApplications.length, go: () => { setPanelTab("ilanlar"); setFilter("applications"); } },
          { key: "offers", icon: "tag-outline", label: "yanıt bekleyen teklif", count: pendingOffers.length, go: () => setPanelTab("teklifler") },
          { key: "leads", icon: "account-clock-outline", label: "yeni müşteri talebi", count: newLeads.length, go: () => { setPanelTab("ilanlar"); setFilter("withLeads"); } },
          { key: "payments", icon: "cash-clock", label: "ödeme bekleyen komisyon", count: unpaidSales.length, go: () => { setPanelTab("ilanlar"); setFilter("payments"); } },
          { key: "stock", icon: "package-variant", label: lowStockListings.every((l) => l.stockCount <= 0) ? "stoku biten ilan" : "az stoklu ilan", count: lowStockListings.length, go: () => { setPanelTab("ilanlar"); setFilter("lowStock"); } }
        ].filter((tk) => tk.count > 0);
        if (!tasks.length) return null;
        return (
          <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800", marginRight: 2 }}>{translateCopy("Bekleyen işler", language)}</Text>
            {tasks.map((tk) => (
              <Pressable key={tk.key} onPress={tk.go} accessibilityRole="button" style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? colors.warningSoft : colors.surface, borderColor: "#F2D7A6", borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 6, paddingHorizontal: 11, paddingVertical: 6 })}>
                <MaterialCommunityIcons name={tk.icon as keyof typeof MaterialCommunityIcons.glyphMap} size={14} color={colors.warning} />
                <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "700" }}>
                  <Text style={{ fontVariant: ["tabular-nums"], fontWeight: "900" }}>{tk.count}</Text> {translateCopy(tk.label, language)}
                </Text>
                <MaterialCommunityIcons name="chevron-right" size={14} color={colors.subtle} />
              </Pressable>
            ))}
          </View>
        );
      })()}

      {/* SEKMELER: alt çizgili (kalın mavi kutu yerine), İlanlarım ilk ve varsayılan. */}
      <View style={{ borderBottomColor: colors.line, borderBottomWidth: 1, flexDirection: "row", gap: 22 }}>
        {[
          { key: "ilanlar" as const, label: "İlanlar", count: myListings.length },
          { key: "teklifler" as const, label: "Gelen teklifler", count: pendingOffers.length }
        ].map((tb) => {
          const on = panelTab === tb.key;
          return (
            <Pressable key={tb.key} onPress={() => setPanelTab(tb.key)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={{ alignItems: "center", borderBottomColor: on ? colors.primary : "transparent", borderBottomWidth: 2, flexDirection: "row", gap: 6, marginBottom: -1, paddingBottom: 10, paddingTop: 4 }}>
              <Text style={{ color: on ? colors.ink : colors.muted, fontSize: 14.5, fontWeight: on ? "900" : "700" }}>{translateCopy(tb.label, language)}</Text>
              {tb.count > 0 ? (
                <View style={{ backgroundColor: on ? colors.primary : colors.surfaceAlt, borderRadius: 999, minWidth: 20, paddingHorizontal: 6, paddingVertical: 1 }}>
                  <Text style={{ color: on ? "#FFFFFF" : colors.muted, fontSize: 11, fontVariant: ["tabular-nums"], fontWeight: "900", textAlign: "center" }}>{tb.count}</Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>

      {/* ===== TEKLİFLER SEKMESİ ===== */}
      {panelTab === "teklifler" && pendingOffers.length === 0 && acceptedOffers.length === 0 ? (
        <Card><EmptyState title={translateCopy("Henüz teklif yok", language)} body={translateCopy("Alıcılar ilanlarına teklif verdikçe burada görünür; kabul/karşı-teklif/ret edebilirsin.", language)} mascot="thinking" /></Card>
      ) : null}

      {/* GELEN TEKLİFLER — eskiden teklif yalnız sohbete serbest metin olarak geliyordu;
          satıcı takip edemiyor, kabul/ret edemiyor, mesaj geçmişinde kayboluyordu. */}
      {panelTab === "teklifler" && pendingOffers.length > 0 ? (
        <Card>
          <SectionTitle title="Gelen teklifler" action={`${pendingOffers.length}`} />
          <View style={{ gap: 10 }}>
            {pendingOffers.map((o) => {
              const l = myListings.find((x) => x.id === o.listingId);
              const buyer = findUser(o.buyerId);
              return (
                <View key={o.id} style={{ backgroundColor: colors.goldSoft, borderColor: colors.gold, borderRadius: 12, borderWidth: 1, gap: 8, padding: 12 }}>
                  <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                    <MaterialCommunityIcons name="handshake" size={17} color={colors.goldInk} />
                    <Text numberOfLines={1} style={{ color: colors.ink, flex: 1, fontSize: 13.5, fontWeight: "900" }}>{displayListingTitle(l?.title, translateCopy("İlan", language))}</Text>
                    <Text style={{ color: colors.goldInk, fontSize: 15, fontWeight: "900" }}>{moneyIn(o.amount, l?.currency)}</Text>
                  </View>
                  <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "700" }}>
                    {buyer?.name ?? translateCopy("Alıcı", language)}
                    {l ? ` · ${translateCopy("liste", language)}: ${moneyIn(l.price, l.currency)}` : ""}
                  </Text>
                  {o.note ? <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "600", lineHeight: 18 }}>“{o.note}”</Text> : null}
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => Alert.alert(
                        translateCopy("Teklifi kabul et", language),
                        `${moneyIn(o.amount, l?.currency)} ${translateCopy("teklifini kabul ediyorsun. Alıcı bilgilendirilecek; ödeme ve teslimatı onunla doğrudan yaparsın.", language)}`,
                        [
                          { text: translateCopy("Vazgeç", language), style: "cancel" },
                          { text: translateCopy("Kabul Et", language), onPress: () => void sellerRespondOffer(o.id, "accepted") }
                        ]
                      )}
                      style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.success, borderRadius: 9, flexDirection: "row", gap: 6, minHeight: 40, opacity: pressed ? 0.85 : 1, paddingHorizontal: 14, paddingVertical: 9 })}
                    >
                      <MaterialCommunityIcons name="check" size={15} color="#FFFFFF" />
                      <Text style={{ color: "#FFFFFF", fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Kabul Et", language)}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => Alert.alert(
                        translateCopy("Teklifi reddet", language),
                        translateCopy("Bu teklifi reddediyorsun. Alıcı bilgilendirilecek; dilerse yeni teklif verebilir.", language),
                        [
                          { text: translateCopy("Vazgeç", language), style: "cancel" },
                          { text: translateCopy("Reddet", language), style: "destructive", onPress: () => void sellerRespondOffer(o.id, "rejected") }
                        ]
                      )}
                      style={({ pressed }) => ({ alignItems: "center", borderColor: colors.line, borderRadius: 9, borderWidth: 1, flexDirection: "row", gap: 6, minHeight: 40, opacity: pressed ? 0.85 : 1, paddingHorizontal: 14, paddingVertical: 9 })}
                    >
                      <MaterialCommunityIcons name="close" size={15} color={colors.muted} />
                      <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Reddet", language)}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => { setCounterFor(o.id); setCounterAmount(""); setCounterErr(null); }}
                      style={({ pressed }) => ({ alignItems: "center", borderColor: colors.primary, borderRadius: 9, borderWidth: 1, flexDirection: "row", gap: 6, minHeight: 40, opacity: pressed ? 0.85 : 1, paddingHorizontal: 14, paddingVertical: 9 })}
                    >
                      <MaterialCommunityIcons name="swap-horizontal" size={15} color={colors.primaryDark} />
                      <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Karşı Teklif", language)}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => messageBuyer(o.listingId, o.buyerId)}
                      style={({ pressed }) => ({ alignItems: "center", flexDirection: "row", gap: 5, minHeight: 40, opacity: pressed ? 0.7 : 1, paddingHorizontal: 6, paddingVertical: 9 })}
                    >
                      <MaterialCommunityIcons name="message-text-outline" size={15} color={colors.primaryDark} />
                      <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Mesaj", language)}</Text>
                    </Pressable>
                  </View>
                  <OfferHistory listingId={o.listingId} buyerId={o.buyerId} currency={l?.currency} viewer="seller" />
                  {counterFor === o.id ? (
                    <View style={{ borderTopColor: colors.line, borderTopWidth: 1, gap: 8, paddingTop: 10 }}>
                      <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "800" }}>{`${translateCopy("Karşı teklif tutarın", language)} (${({ USD: "$", EUR: "€" } as Record<string, string>)[l?.currency ?? "TRY"] ?? "₺"})`}</Text>
                      <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                        <TextInput
                          value={counterAmount}
                          onChangeText={(t) => { setCounterAmount(t.replace(/[^0-9.,]/g, "")); if (counterErr) setCounterErr(null); }}
                          keyboardType="numeric"
                          autoFocus
                          placeholder={l ? String(l.price) : "0"}
                          placeholderTextColor={colors.subtle}
                          style={{ backgroundColor: colors.surface, borderColor: counterErr ? colors.accent : colors.line, borderRadius: 9, borderWidth: 1, color: colors.ink, flex: 1, fontSize: 15, fontWeight: "800", minHeight: 42, paddingHorizontal: 10 }}
                        />
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            const amt = parseTrPrice(counterAmount);
                            // Boş/0 tutarda sessizce dönme (buton "ölü" görünüyordu) → satır-içi hata göster.
                            if (!(amt > 0)) { setCounterErr(translateCopy("Geçerli bir tutar gir.", language)); return; }
                            setCounterErr(null);
                            void sellerRespondOffer(o.id, "countered", amt).then(() => setCounterFor(null));
                          }}
                          style={({ pressed }) => ({ backgroundColor: colors.primary, borderRadius: 9, opacity: pressed ? 0.85 : 1, paddingHorizontal: 16, paddingVertical: 11 })}
                        >
                          <Text style={{ color: "#FFFFFF", fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Gönder", language)}</Text>
                        </Pressable>
                        <Pressable accessibilityRole="button" onPress={() => { setCounterFor(null); setCounterErr(null); }} hitSlop={6} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1, padding: 6 })}>
                          <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Vazgeç", language)}</Text>
                        </Pressable>
                      </View>
                      {counterErr ? <Text style={{ color: colors.accent, fontSize: 11.5, fontWeight: "800" }}>{counterErr}</Text> : null}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        </Card>
      ) : null}

      {/* ANLAŞMALAR — kabul edilen teklif "pending" listesinden düşünce satıcının elinde
          hiçbir şey kalmıyordu: anlaşma vardı ama takip edilecek yer yoktu. */}
      {panelTab === "teklifler" && acceptedOffers.length > 0 ? (
        <Card>
          <SectionTitle title="Anlaşmalar" action={`${acceptedOffers.length}`} />
          <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600", marginBottom: 8 }}>
            {translateCopy("Kabul ettiğin teklifler. Ödeme ve teslimatı alıcıyla doğrudan yaparsın — OrtakSat para tutmaz.", language)}
          </Text>
          <View style={{ gap: 10 }}>
            {acceptedOffers.map((o) => {
              const l = myListings.find((x) => x.id === o.listingId);
              const buyer = findUser(o.buyerId);
              return (
                <View key={o.id} style={{ backgroundColor: colors.successSoft, borderColor: colors.success, borderRadius: 12, borderWidth: 1, gap: 8, padding: 12 }}>
                  <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                    <MaterialCommunityIcons name="check-decagram" size={17} color={colors.success} />
                    <Text numberOfLines={1} style={{ color: colors.ink, flex: 1, fontSize: 13.5, fontWeight: "900" }}>{displayListingTitle(l?.title, translateCopy("İlan", language))}</Text>
                    <Text style={{ color: colors.success, fontSize: 15, fontWeight: "900" }}>{moneyIn(o.amount, l?.currency)}</Text>
                  </View>
                  <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "700" }}>
                    {translateCopy("Anlaşılan tutar", language)} · {buyer?.name ?? translateCopy("Alıcı", language)}
                  </Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => messageBuyer(o.listingId, o.buyerId)}
                      style={({ pressed }) => ({ alignItems: "center", backgroundColor: colors.primary, borderRadius: 9, flexDirection: "row", gap: 6, minHeight: 40, opacity: pressed ? 0.85 : 1, paddingHorizontal: 14, paddingVertical: 9 })}
                    >
                      <MaterialCommunityIcons name="message-text-outline" size={15} color="#FFFFFF" />
                      <Text style={{ color: "#FFFFFF", fontSize: 12.5, fontWeight: "900" }}>{translateCopy("Alıcıyla mesajlaş", language)}</Text>
                    </Pressable>
                    {l && l.status === "active" ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => confirmMarkSold(o.listingId)}
                        style={({ pressed }) => ({ alignItems: "center", borderColor: colors.line, borderRadius: 9, borderWidth: 1, flexDirection: "row", gap: 6, minHeight: 40, opacity: pressed ? 0.85 : 1, paddingHorizontal: 14, paddingVertical: 9 })}
                      >
                        <MaterialCommunityIcons name="check-circle-outline" size={15} color={colors.muted} />
                        <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Satıldı olarak işaretle", language)}</Text>
                      </Pressable>
                    ) : l && l.status === "sold" ? (
                      <View style={{ alignItems: "center", flexDirection: "row", gap: 5, paddingVertical: 9 }}>
                        <MaterialCommunityIcons name="check" size={14} color={colors.success} />
                        <Text style={{ color: colors.success, fontSize: 12, fontWeight: "800" }}>{translateCopy("İlan satıldı", language)}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </Card>
      ) : null}

      {/* ARŞİVLENEN İLANLARIN AÇIK KOMİSYONLARI — ilan listeden kalksa da borç/alacak kapanana dek burada. */}
      {panelTab === "ilanlar" && archivedOpenSales.length > 0 ? (
        <Card>
          <SectionTitle title={translateCopy("Arşivlenen ilanların açık komisyonları", language)} action={`${archivedOpenSales.length}`} />
          <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "600", lineHeight: 18 }}>{translateCopy("İlan yayından kalksa da ortağına olan komisyon kapanana kadar burada takip edilir.", language)}</Text>
          {archivedOpenSales.map((sale) => {
            const archivedListing = listings.find((l) => l.id === sale.listingId);
            const partner = findUser(partnerships.find((p) => p.id === sale.partnershipId)?.partnerId ?? "");
            return (
              <View key={sale.id} style={{ borderTopColor: colors.line, borderTopWidth: 1, gap: 8, paddingTop: 10 }}>
                <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                  <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                    <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13.5, fontWeight: "900" }}>{archivedListing ? displayListingTitle(archivedListing.title) : translateCopy("Arşivlenen ilan", language)}</Text>
                    <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>{partner?.name ?? translateCopy("Ortak", language)} · {moneyIn(sale.commissionAmount, archivedListing?.currency)}</Text>
                  </View>
                  <StatusPill label={saleLabels[sale.status]} tone={sale.status === "disputed" ? "warning" : "neutral"} />
                </View>
                {sale.status === "seller_paid" ? (
                  <Text style={{ color: colors.info, fontSize: 12, fontWeight: "800" }}>{translateCopy("Ortak onayı bekleniyor", language)}</Text>
                ) : (
                  <PrimaryButton tone="soft" onPress={() => confirmPaidSale(sale.id)}>{sale.status === "disputed" ? "Yeniden Ödedim" : "Ödendi Bildir"}</PrimaryButton>
                )}
              </View>
            );
          })}
        </Card>
      ) : null}

      {/* ===== İLANLARIM SEKMESİ ===== ilan yönetimi + başvurular + per-ilan talep/ortak/satış */}
      {panelTab === "ilanlar" ? (
      <>
      {/* ARAÇ ÇUBUĞU: durum sekmeleri (Sahibinden "İlanlarım" gibi) + arama; iş filtreleri yalnız sayısı varken. */}
      {myListings.length > 0 ? (
        <View style={{ gap: 10 }}>
          {rejectedListings.length > 0 ? (
            <Card>
          {rejectedListings.length > 0 ? (
            <View style={{ backgroundColor: colors.warningSoft, borderColor: colors.warning, borderRadius: 12, borderWidth: 1, gap: 10, padding: 12 }}>
              <View style={{ alignItems: "center", flexDirection: "row", gap: 7 }}>
                <MaterialCommunityIcons name="account-cancel-outline" size={17} color={colors.warning} />
                <Text style={{ color: colors.ink, flex: 1, fontSize: 13.5, fontWeight: "900" }}>{rejectedListings.length} {translateCopy("ilan yayına alınamadı", language)}</Text>
              </View>
              {rejectedListings.map((l) => (
                <View key={l.id} style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1, gap: 8, padding: 10 }}>
                  <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13.5, fontWeight: "800" }}>{displayListingTitle(l.title)}</Text>
                  <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "600", lineHeight: 17 }}>{displayText(l.rejectionReason || translateCopy("İncelemede uygun bulunmadı.", language))}</Text>
                  <PrimaryButton tone="secondary" icon="pencil-outline" href={`/listing-edit/${l.id}` as Href}>{translateCopy("Düzenle & yeniden gönder", language)}</PrimaryButton>
                </View>
              ))}
              <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600", lineHeight: 16 }}>{translateCopy("Düzenleyip kaydettiğinde ilan içeriği yeniden taranır; uygunsa yayına döner.", language)}</Text>
            </View>
          ) : null}
            </Card>
          ) : null}
          <View style={{ alignItems: isWideWeb ? "center" : "stretch", flexDirection: isWideWeb ? "row" : "column", gap: 10 }}>
            <HorizontalScroll showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 6 }}>
              {([
                { key: "all", label: "Tümü", n: myListings.length },
                { key: "active", label: "Yayında", n: myListings.filter((l) => l.status === "active").length },
                { key: "pending", label: "İncelemede", n: myListings.filter((l) => l.status === "pending_review" || l.status === "draft").length },
                { key: "paused", label: "Pasif", n: myListings.filter((l) => l.status === "paused").length },
                { key: "sold", label: "Satıldı", n: myListings.filter((l) => l.status === "sold").length }
              ] as Array<{ key: SellerFilter; label: string; n: number }>).filter((x) => x.key === "all" || x.n > 0).map((x) => (
                <StatusTab key={x.key} active={filter === x.key} label={x.label} count={x.n} onPress={() => setFilter(x.key)} />
              ))}
            </HorizontalScroll>
            <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 8, height: 40, marginLeft: isWideWeb ? "auto" : 0, paddingHorizontal: 11, width: isWideWeb ? 300 : undefined }}>
              <MaterialCommunityIcons name="magnify" size={18} color={colors.subtle} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={translateCopy("Başlık, kategori veya ürün kodu ara", language)}
                placeholderTextColor={colors.subtle}
                style={{ color: colors.ink, flex: 1, fontSize: Platform.OS === "web" ? 13.5 : 15, minWidth: 0, paddingVertical: 0 }}
              />
              {query ? (
                <Pressable onPress={() => setQuery("")} hitSlop={10} accessibilityRole="button" accessibilityLabel={translateCopy("Aramayı temizle", language)}>
                  <MaterialCommunityIcons name="close-circle" size={17} color={colors.subtle} />
                </Pressable>
              ) : null}
            </View>
          </View>
          {["needsAction", "withLeads", "applications", "payments", "lowStock"].includes(filter) ? (
            <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
              <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "700" }}>
                {translateCopy("Gösterilen", language)}: <Text style={{ color: colors.ink, fontWeight: "900" }}>{translateCopy(({ needsAction: "İş bekleyenler", withLeads: "Talebi olanlar", applications: "Ortak başvurusu olanlar", payments: "Ödeme bekleyenler", lowStock: "Az stoklu" } as Record<string, string>)[filter], language)}</Text> ({visibleListings.length})
              </Text>
              <Pressable onPress={() => setFilter("all")} accessibilityRole="button" hitSlop={8}>
                <Text style={{ color: colors.primary, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Filtreyi kaldır", language)}</Text>
              </Pressable>
            </View>
          ) : null}
          {visibleListings.length > 1 ? (() => {
            const visibleIds = visibleListings.map((item) => item.id);
            const selectedVisible = visibleIds.filter((id) => selectedIds.has(id));
            const allSelected = selectedVisible.length === visibleIds.length;
            return (
              <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8, minHeight: 30 }}>
                <Pressable onPress={() => (allSelected ? clearSelection() : setSelectedIds(new Set(visibleIds)))} accessibilityRole="button" style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
                  <MaterialCommunityIcons name={allSelected ? "checkbox-marked" : selectedVisible.length > 0 ? "minus-box" : "checkbox-blank-outline"} size={19} color={selectedVisible.length > 0 ? colors.primary : colors.subtle} />
                  <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "700" }}>{selectedVisible.length > 0 ? `${selectedVisible.length} ${translateCopy("seçili", language)}` : translateCopy("Tümünü seç", language)}</Text>
                </Pressable>
                {selectedVisible.length > 0 ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginLeft: "auto" }}>
                    <BulkActionBtn icon="play" label={translateCopy("Yayına al", language)} onPress={() => bulkStatus(selectedVisible, "active")} />
                    <BulkActionBtn icon="pause" label={translateCopy("Pasife al", language)} onPress={() => bulkStatus(selectedVisible, "paused")} />
                    <BulkActionBtn icon="close" label={translateCopy("Vazgeç", language)} onPress={clearSelection} />
                  </View>
                ) : null}
              </View>
            );
          })() : null}
        </View>
      ) : null}

      {/* ORTAK BAŞVURULARI: başvuru başına tek kompakt satır (eskiden 600 px: 3 dev kutu + tam anlaşma metni +
          tam genişlik düğmeler). Şartlar "Şartları gör" ile açılır; karar düğmeleri satırın sağında. */}
      {myApplications.length > 0 && (filter === "all" || filter === "applications") && !query ? (
        <View style={{ backgroundColor: colors.surface, borderColor: "#F2D7A6", borderRadius: 14, borderWidth: 1, overflow: "hidden" }}>
          <View style={{ alignItems: "center", backgroundColor: "#FFF8EB", borderBottomColor: "#F2D7A6", borderBottomWidth: 1, flexDirection: "row", gap: 8, paddingHorizontal: 14, paddingVertical: 10 }}>
            <MaterialCommunityIcons name="account-plus-outline" size={17} color="#B54708" />
            <Text style={{ color: colors.ink, flex: 1, fontSize: 14, fontWeight: "900" }}>{translateCopy("Ortaklık başvuruları", language)} ({myApplications.length})</Text>
            {isWideWeb ? <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "600" }}>{translateCopy("Kabul edersen ilanını kendi kitlesine paylaşır", language)}</Text> : null}
          </View>
          {myApplications.map((application, ai) => {
            const listing = listings.find((item) => item.id === application.listingId);
            const partner = findUser(application.partnerId);
            const partnerTrust = partner ? calculateUserTrustScores({ leads, listings, partnerships, reports, reviews, sales, user: partner }).partner : undefined;
            const proposal = listing ? partnershipProposal(listing, application) : null;
            const proposalLabel = listing && proposal ? commissionValueLabel(proposal.type, proposal.value, listing.currency) : "";
            const listingRateLabel = listing ? commissionValueLabel(application.agreedCommissionType ?? listing.commissionType, application.agreedCommissionValue ?? listing.commissionValue, listing.currency) : "";
            const termsOpen = agreementOpenId === application.id;
            return (
              <View key={application.id} style={{ borderTopColor: colors.line, borderTopWidth: ai === 0 ? 0 : 1, gap: 10, padding: 14 }}>
                <View style={{ alignItems: isWideWeb ? "center" : "flex-start", flexDirection: isWideWeb ? "row" : "column", gap: 12 }}>
                  <View style={{ alignItems: "center", flex: isWideWeb ? 1 : undefined, flexDirection: "row", gap: 11, minWidth: 0 }}>
                    <UserAvatar uri={partner?.avatar} name={partner?.name} size={40} />
                    <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 14, fontWeight: "900" }}>
                        {displayText(partner?.name, translateCopy("Kullanıcı", language))}
                        {partner?.verifiedIdentity || partner?.verifiedPhone ? <Text style={{ color: colors.success, fontSize: 12, fontWeight: "800" }}>{"  "}✓ {translateCopy(partner?.verifiedIdentity ? "Kimlik doğrulandı" : "Telefon doğrulandı", language)}</Text> : null}
                      </Text>
                      <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12.5, fontWeight: "600" }}>{displayListingTitle(listing?.title)}</Text>
                      <Text numberOfLines={1} style={{ color: colors.subtle, fontSize: 12, fontWeight: "600" }}>
                        {(partner?.successfulSales ?? 0) > 0 ? `${partner?.successfulSales} ${translateCopy("başarılı satış", language)}` : translateCopy("Henüz satışı yok", language)}
                        {(partner?.rating ?? 0) > 0 ? ` · ★ ${partner?.rating}` : ""}
                        {partnerTrust?.score != null ? ` · ${translateCopy("güven", language)} %${partnerTrust.score}` : ""}
                        {` · ${translateCopy("komisyon", language)} ${proposal ? proposalLabel : listingRateLabel}`}
                        {proposal ? ` (${translateCopy("öneri", language)})` : ""}
                      </Text>
                    </View>
                  </View>
                  <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                    <SmallButton primary icon="check" label={proposal ? `${translateCopy("Öneriyle kabul", language)} (${proposalLabel})` : "Kabul et"} onPress={() => { haptic.success(); void approvePartnership(application.id, !!proposal); }} />
                    {proposal ? <SmallButton icon="check" label={`${translateCopy("İlan oranıyla", language)} (${listingRateLabel})`} onPress={() => { haptic.success(); void approvePartnership(application.id); }} /> : null}
                    <SmallButton icon="close" label="Reddet" onPress={() => confirmRejectPartnership(application.id)} />
                    <SmallButton icon="message-text-outline" label="Mesaj" onPress={() => openConversation(application.listingId, application.partnerId, `${displayListingTitle(listing?.title)} ortaklık başvurun hakkında konuşalım.`)} />
                    <SmallButton icon={termsOpen ? "chevron-up" : "file-document-outline"} label={termsOpen ? "Şartları gizle" : "Şartları gör"} onPress={() => setAgreementOpenId(termsOpen ? null : application.id)} />
                  </View>
                </View>
                {application.note ? <Text style={{ color: colors.muted, fontSize: 12.5, fontStyle: "italic", lineHeight: 18 }}>“{application.note}”{application.audience ? ` · ${t("targetAudience")}: ${application.audience}` : ""}</Text> : null}
                {termsOpen && listing ? (
                  <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1 }}>
                    <AgreementCard listing={listing} partnership={application} viewer="seller" showProduct={false} embedded />
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {myListings.length === 0 ? <QuickStart role="seller" /> : null}
      {myListings.length > 0 && visibleListings.length === 0 ? (
        <EmptyState title={t("noResults")} body={t("sellerNoResultBody")} mascot="thinking" />
      ) : null}

      {visibleListings.map((listing) => {
        const listingPartnerships = partnerships.filter((partnership) => partnership.listingId === listing.id);
        const listingLeads = myLeads.filter((lead) => lead.listingId === listing.id);
        const listingSales = mySales.filter((sale) => sale.listingId === listing.id);
        const activePartners = listingPartnerships.filter((item) => item.status === "active").length;
        const pendingPartners = listingPartnerships.filter((item) => item.status === "pending").length;
        const unpaidListingSales = listingSales.filter(saleIsOwed);
        const convertedListingLeads = listingLeads.filter((lead) => lead.status === "converted").length;
        const conversionRate = listingLeads.length > 0 ? Math.round((convertedListingLeads / listingLeads.length) * 100) : 0;
        const listingClicks = listingPartnerships.reduce((sum, item) => sum + (clickCounts[item.id] ?? 0), 0);
        const nextAction = sellerNextAction(listing, listingLeads, listingSales, pendingPartners);
        const hasSaleForLead = (leadId: string) => listingSales.some((sale) => sale.leadId === leadId);

        // AKSİYON GEREKTİREN İLAN KENDİLİĞİNDEN AÇILIR.
        // Sorun: "Ortaklar" ve "Talep/randevu kaydet" (satış kaydetme) butonu bu KATLANIR
        // bölümün içindeydi ve varsayılan KAPALI idi → ortağı/talebi olan satıcı satışı nasıl
        // kaydedeceğini bulamıyordu (para akışının en kritik adımı görünmez kalıyordu).
        // Artık aktif ortak, gelen talep veya bekleyen başvuru varsa bölüm AÇIK gelir;
        // kullanıcı yine elle kapatabilir (expandedId ile açıkça kapatılmışsa ona saygı duyulur).
        // Yalnız GERÇEK iş bekleyen ilan kendiliğinden açılır (yeni talep, ortak başvurusu, ödenecek komisyon);
        // eskiden aktif ortağı olan her ilan açılıyordu → sayfa ilan başına ekranlarca uzuyordu.
        const needsAttention = listingLeads.some((lead) => lead.status === "new") || pendingPartners > 0 || unpaidListingSales.length > 0;
        // Yalnız tıklanan ilan açılır; dikkat isteyen ilanlar kendiliğinden AÇILMAZ (her biri açılınca sayfa
        // ekranlarca uzuyordu) — onun yerine kart üstünde uyarı hapları + vurgulu "Yönet" düğmesi durur.
        const isExpanded = !collapsedIds.has(listing.id) && expandedId === listing.id;
        const unpaidTotal = unpaidListingSales.reduce((sum, sale) => sum + sale.commissionAmount, 0);
        return (
          <View key={listing.id} style={{ backgroundColor: colors.surface, borderColor: focusId === listing.id ? colors.primary : colors.line, borderRadius: 14, borderWidth: 1, overflow: "hidden" }}>
            <View style={{ flexDirection: "row", gap: isWideWeb ? 16 : 11, padding: isWideWeb ? 14 : 12 }}>
              {visibleListings.length > 1 ? (
                <Pressable
                  onPress={() => toggleSelect(listing.id)}
                  hitSlop={8}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selectedIds.has(listing.id) }}
                  accessibilityLabel={translateCopy("Toplu işlem için seç", language)}
                  style={{ paddingTop: 2 }}
                >
                  <MaterialCommunityIcons name={selectedIds.has(listing.id) ? "checkbox-marked" : "checkbox-blank-outline"} size={20} color={selectedIds.has(listing.id) ? colors.primary : colors.subtle} />
                </Pressable>
              ) : null}
              <Pressable onPress={() => router.push(`/listing/${listing.id}` as Href)} accessibilityRole="link" accessibilityLabel={displayListingTitle(listing.title)}>
                <Image source={{ uri: listing.image }} contentFit="cover" style={{ backgroundColor: colors.surfaceAlt, borderRadius: 10, height: isWideWeb ? 104 : 78, opacity: listing.status === "active" ? 1 : 0.7, width: isWideWeb ? 104 : 78 }} />
              </Pressable>
              <View style={{ flex: 1, gap: 5, minWidth: 0 }}>
                <View style={{ alignItems: "flex-start", flexDirection: "row", gap: 10 }}>
                  <Text numberOfLines={2} style={{ color: colors.ink, flex: 1, fontSize: isWideWeb ? 15.5 : 14.5, fontWeight: "800", lineHeight: isWideWeb ? 21 : 19 }}>
                    {displayListingTitle(listing.title)}
                  </Text>
                  <ListingStatusBadge status={listing.status} soldOut={listing.status === "active" && listing.stockCount <= 0} />
                </View>
                <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, fontWeight: "600" }}>
                  {(() => { const trail = listingCategoryTrail(categoryTree, listing); return trail.length ? trail.slice(-2).map((n) => n.label).join(" › ") : translateCopy(displayText(listing.category), language); })()} · {displayText(listing.location)}{listing.externalId ? ` · ${listing.externalId}` : ""}
                </Text>
                <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 1 }}>
                  <Text style={{ color: colors.ink, fontSize: isWideWeb ? 18 : 16.5, fontVariant: ["tabular-nums"], fontWeight: "900" }}>{moneyIn(listing.price, listing.currency)}</Text>
                  {listing.partnershipMode !== "none" ? (
                    <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "800" }}>
                      {translateCopy("Ortak kazancı", language)} {moneyIn(commissionAmount(listing), listing.currency)}{listing.commissionType === "rate" ? ` (%${listing.commissionValue})` : ""}
                    </Text>
                  ) : null}
                </View>
                {/* Kısa olgu satırı: yalnız sıfırdan büyük değerler (stok hep). */}
                <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 2 }}>
                  <Fact icon="package-variant-closed" text={listing.stockCount > 0 ? `${listing.stockCount} ${translateCopy("stok", language)}` : translateCopy("Stok yok", language)} warn={listing.status === "active" && listing.stockCount <= 3} />
                  {activePartners > 0 ? <Fact icon="handshake-outline" text={`${activePartners} ${translateCopy("ortak", language)}`} /> : null}
                  {listingClicks > 0 ? <Fact icon="cursor-default-click-outline" text={`${listingClicks} ${translateCopy("tıklama", language)}`} /> : null}
                  {listing.favoriteCount > 0 ? <Fact icon="heart-outline" text={`${listing.favoriteCount} ${translateCopy("favori", language)}`} /> : null}
                  {listingLeads.length > 0 ? <Fact icon="account-clock-outline" text={`${listingLeads.length} ${translateCopy("talep", language)}${conversionRate > 0 ? ` · %${conversionRate}` : ""}`} /> : null}
                  {listingSales.length > 0 ? <Fact icon="cart-check" text={`${listingSales.length} ${translateCopy("satış", language)}`} /> : null}
                </View>
                {pendingPartners > 0 || unpaidListingSales.length > 0 || listingLeads.some((lead) => lead.status === "new") ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 }}>
                    {pendingPartners > 0 ? <StatusPill label={`${pendingPartners} ${translateCopy("ortak başvurusu", language)}`} tone="warning" /> : null}
                    {listingLeads.some((lead) => lead.status === "new") ? <StatusPill label={`${listingLeads.filter((lead) => lead.status === "new").length} ${translateCopy("yeni talep", language)}`} tone="warning" /> : null}
                    {unpaidListingSales.length > 0 ? <StatusPill label={`${moneyIn(unpaidTotal, listing.currency)} ${translateCopy("komisyon ödenecek", language)}`} tone="warning" /> : null}
                  </View>
                ) : null}
                {listing.status === "pending_review" ? (
                  <Text style={{ color: colors.info, fontSize: 12, fontWeight: "700" }}>{translateCopy("İnceleniyor — onaylanınca yayına girer.", language)}</Text>
                ) : listing.status === "paused" ? (
                  <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>{translateCopy("Yayında değil — alıcılar göremez.", language)}</Text>
                ) : null}
              </View>
            </View>

            {/* EYLEM ŞERİDİ: küçük metin-düğmeler; tehlikeli eylem (Sil) en sağda. */}
            <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderTopColor: colors.line, borderTopWidth: 1, flexDirection: "row", flexWrap: "wrap", gap: 2, paddingHorizontal: 6, paddingVertical: 4 }}>
              <RowAction icon="pencil-outline" label="Düzenle" onPress={() => router.push({ pathname: "/listing-edit/[id]", params: { id: listing.id } })} />
              {listing.status === "active" || listing.status === "paused" ? (
                <RowAction icon={listing.status === "active" ? "pause-circle-outline" : "play-circle-outline"} label={listing.status === "active" ? "Pasife al" : "Yayına al"} onPress={() => updateListingStatus(listing.id, listing.status === "active" ? "paused" : "active")} />
              ) : listing.status === "sold" ? (
                <RowAction icon="replay" label="Yeniden yayınla" onPress={() => updateListingStatus(listing.id, "active")} />
              ) : null}
              {listing.status === "active" || listing.status === "paused" ? <RowAction icon="check-circle-outline" label="Satıldı" onPress={() => confirmMarkSold(listing.id)} /> : null}
              <RowAction icon="eye-outline" label="Görüntüle" onPress={() => router.push(`/listing/${listing.id}` as Href)} />
              <RowAction
                icon={isExpanded ? "chevron-up" : "tune-variant"}
                label={isExpanded ? "Kapat" : listingPartnerships.length + listingLeads.length + listingSales.length > 0 ? `${translateCopy("Yönet", language)} · ${listingPartnerships.filter((x) => x.status === "active" || x.status === "pending").length} ${translateCopy("ortak", language)}${listingSales.length ? ` · ${listingSales.length} ${translateCopy("satış", language)}` : ""}` : "Stok, fiyat ve ilan gücü"}
                emphasized={needsAttention && !isExpanded}
                onPress={() => {
                  if (isExpanded) {
                    setCollapsedIds((s2) => new Set(s2).add(listing.id));
                    setExpandedId(null);
                  } else {
                    setCollapsedIds((s2) => { const n = new Set(s2); n.delete(listing.id); return n; });
                    setExpandedId(listing.id);
                  }
                }}
              />
              <View style={{ marginLeft: "auto" }}>
                <RowAction icon="trash-can-outline" label="Sil" danger onPress={() => confirmRemoveListing(listing.id)} />
              </View>
            </View>

            {isExpanded ? (
            <View style={{ borderTopColor: colors.line, borderTopWidth: 1, gap: 12, padding: isWideWeb ? 14 : 12 }}>
            {/* Hızlı stok/fiyat + ilan gücü artık yönetim bölümünde (kart başına ekranlarca yer kaplıyordu). */}
            <View style={{ alignItems: isWideWeb ? "flex-start" : "stretch", flexDirection: isWideWeb ? "row" : "column", gap: 16 }}>
              <View style={{ gap: 6, width: isWideWeb ? 400 : undefined }}>
                <PanelLabel title="Hızlı düzenle" />
                <QuickInventoryEditor stock={listing.stockCount} price={listing.price} currency={listing.currency} onSave={(patch) => updateListingInventory(listing.id, patch)} />
              </View>
              {["active", "draft", "paused"].includes(listing.status) ? (
                <View style={{ flex: isWideWeb ? 1 : undefined, gap: 6 }}>
                  <PanelLabel title="İlan gücü" />
                  <ListingStrengthCard listing={listing} onImprove={() => router.push({ pathname: "/listing-edit/[id]", params: { id: listing.id } })} />
                </View>
              ) : null}
            </View>
            {listingLeads.length > 0 ? (
              <View style={{ gap: 8 }}>
                <PanelLabel title="Gelen talepler" count={listingLeads.length} />
                {listingLeads
                  .slice()
                  .sort((a, b) => leadPriority(b) - leadPriority(a))
                  .map((lead) => {
                    const partnership = partnerships.find((item) => item.id === lead.partnershipId);
                    const partner = partnership ? findUser(partnership.partnerId) : undefined;
                    // Satışa dönmüş lead'de durum butonları (Arandı/İlgileniyor/Kayıp) gizlenir:
                    // "Kayıp" yanlış etiketler + dedup slotunu boşaltır (bkz updateLeadStatus kilidi). Mesaj kalır.
                    const converted = hasSaleForLead(lead.id);
                    const isConverted = lead.status === "converted" || converted;
                    // İlan pasif/tükendiyse createSaleFromLead reddeder → düğme yerine nedeni yazılır.
                    const canConvert = listing.status === "active" && listing.stockCount > 0;
                    const isNew = lead.status === "new";
                    return (
                      <View key={lead.id} style={{ backgroundColor: colors.surface, borderColor: isNew ? "#F7C98B" : colors.line, borderLeftColor: isNew ? "#B54708" : colors.line, borderLeftWidth: isNew ? 3 : 1, borderRadius: 10, borderWidth: 1, gap: 8, padding: 12 }}>
                        <View style={{ alignItems: "flex-start", flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "space-between" }}>
                          <View style={{ flexShrink: 1, gap: 2, minWidth: 0 }}>
                            <Text selectable numberOfLines={1} style={{ color: colors.ink, fontSize: 14, fontWeight: "800" }}>{lead.buyerName} <Text style={{ color: colors.muted, fontWeight: "700" }}>· {lead.buyerPhone}</Text></Text>
                            <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, fontWeight: "600" }}>{translateCopy("Getiren ortak", language)}: {partner?.name ?? translateCopy("Bilinmiyor", language)} · {sourceLabels[lead.source]}</Text>
                          </View>
                          <View style={{ flexDirection: "row", gap: 6 }}>
                            {lead.intent === "hot" ? <InlineNote icon="fire" text={intentLabels[lead.intent]} tone="warning" /> : null}
                            <InlineNote icon={isConverted ? "check-circle" : "account-clock-outline"} text={leadLabel(lead.status)} tone={isConverted ? "success" : isNew ? "warning" : "info"} />
                          </View>
                        </View>
                        {lead.note ? <Text selectable numberOfLines={3} style={{ color: colors.ink, fontSize: 13, lineHeight: 19 }}>{lead.note}</Text> : null}
                        <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                          {!isConverted && canConvert ? (
                            <SmallButton primary icon="cash-plus" label="Satışa çevir" onPress={() => setSaleTarget({ partnershipId: lead.partnershipId, listingId: listing.id, partnerName: partner?.name ?? translateCopy("Ortak", language), price: listing.price, currency: listing.currency, commissionType: listing.commissionType, commissionValue: listing.commissionValue, leadId: lead.id })} />
                          ) : null}
                          {!isConverted && lead.status !== "contacted" ? <SmallButton icon="phone-check-outline" label="Arandı" onPress={() => updateLeadStatus(lead.id, "contacted")} /> : null}
                          {!isConverted && lead.status !== "interested" ? <SmallButton icon="thumb-up-outline" label="İlgileniyor" onPress={() => updateLeadStatus(lead.id, "interested")} /> : null}
                          <SmallButton icon="message-text-outline" label="Mesaj" onPress={() => openConversation(listing.id, partnership?.partnerId, `${lead.buyerName} talebi hakkında konuşalım (kaynak: ${sourceLabels[lead.source]}).`)} />
                          {!isConverted ? <SmallButton icon="close" label="Kayıp" onPress={() => updateLeadStatus(lead.id, "lost")} /> : null}
                        </View>
                        {converted ? <InlineNote icon="check-circle" text="Satış kaydı var" tone="success" /> : !isConverted && !canConvert ? <InlineNote icon="alert-circle-outline" text={listing.stockCount <= 0 ? "Stok tükendi — satışa çevirmek için önce stok ekle" : "İlan pasif — satışa çevirmek için önce yayına al"} tone="warning" /> : null}
                      </View>
                    );
                  })}
              </View>
            ) : null}

            {(() => {
              const activeList = listingPartnerships.filter((item) => item.status === "active");
              if (activeList.length === 0) return null;
              const canSell = listing.status === "active" && listing.stockCount > 0;
              return (
                <View style={{ gap: 8 }}>
                  <PanelLabel title="Ortaklar" count={activeList.length} hint="Ortağın getirdiği alıcı site dışında (WhatsApp/elden) aldıysa satışı o ortağa ekle; komisyon başlasın." />
                  <View style={{ borderColor: colors.line, borderRadius: 10, borderWidth: 1, overflow: "hidden" }}>
                  {activeList.map((p, index) => {
                    const partner = findUser(p.partnerId);
                    // Bu ortağın bu ilandaki performansı + satıcının ona borcu.
                    const pLeads = listingLeads.filter((l) => l.partnershipId === p.id).length;
                    const pSales = listingSales.filter((s) => s.partnershipId === p.id);
                    const pOwed = pSales.filter(saleIsOwed).reduce((sum, s) => sum + s.commissionAmount, 0);
                    // Toplu ödeme YALNIZ return_pending/approved komisyonları kapatır (seller_paid
                    // hariç — o zaten ortağın onayını bekliyor). Buton/tutar bu ödenebilir kümeden.
                    const pPayable = pSales.filter((s) => s.status === "return_pending" || s.status === "approved").reduce((sum, s) => sum + s.commissionAmount, 0);
                    const partnerName = partner?.name ?? translateCopy("Ortak", language);
                    // Bu ortağa UYGULANAN komisyon: anlaşılan ile ortağa özel orandan yüksek olan (sunucuyla aynı kural).
                    const pTerms = partnershipTerms(listing, p, pSales.filter((s) => s.status !== "cancelled").length);
                    const agreementOpen = agreementOpenId === p.id;
                    const stats = [
                      partner?.rating ? `★ ${partner.rating}` : null,
                      pLeads > 0 ? `${pLeads} ${translateCopy("talep", language)}` : null,
                      pSales.length > 0 ? `${pSales.length} ${translateCopy("satış", language)}` : translateCopy("Henüz satış yok", language)
                    ].filter(Boolean).join(" · ");
                    return (
                      <View key={p.id} style={{ backgroundColor: colors.surface, borderTopColor: colors.line, borderTopWidth: index === 0 ? 0 : 1, gap: 10, padding: 12 }}>
                        <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
                          <UserAvatar uri={partner?.avatar} name={partner?.name} size={36} />
                          <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
                            <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 14, fontWeight: "800" }}>{partnerName}</Text>
                            <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, fontWeight: "600" }}>
                              {stats} · <Text style={{ color: colors.primaryDark, fontWeight: "800" }}>{commissionValueLabel(pTerms.type, pTerms.value, listing.currency)}</Text>{pTerms.overrideApplies ? ` (${translateCopy("ortağa özel", language)})` : ""}
                            </Text>
                          </View>
                          {pOwed > 0 ? (
                            <View style={{ alignItems: "flex-end" }}>
                              <Text style={{ color: "#B54708", fontSize: 14, fontVariant: ["tabular-nums"], fontWeight: "900" }}>{moneyIn(pOwed, listing.currency)}</Text>
                              <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "700" }}>{translateCopy("ödenecek", language)}</Text>
                            </View>
                          ) : null}
                        </View>
                        <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                          {canSell ? (
                            <SmallButton primary icon="cash-plus" label={categoryConversion(listing.category).sellerVerb} onPress={() => setSaleTarget({ partnershipId: p.id, listingId: listing.id, partnerName, price: listing.price, currency: listing.currency, commissionType: listing.commissionType, commissionValue: listing.commissionValue })} />
                          ) : null}
                          {pPayable > 0 ? (
                            <SmallButton icon="cash-check" label={`${translateCopy("Ödeme kaydet", language)} · ${moneyIn(pPayable, listing.currency)}`} onPress={() => Alert.alert(translateCopy("Toplu ödeme kaydet", language), `${partnerName} — ${moneyIn(pPayable, listing.currency)} ${translateCopy("tutarındaki borçlu komisyonları ödediğini kaydet? Ortak onayınca kapanır. OrtakSat para tutmaz; ödeme aranızda yapılır.", language)}`, [{ text: t("cancel"), style: "cancel" }, { text: translateCopy("Ödedim, kaydet", language), onPress: () => recordBatchPayout(p.partnerId, listing.id) }])} />
                          ) : null}
                          <SmallButton icon="message-text-outline" label="Mesaj" onPress={() => openConversation(listing.id, p.partnerId, `${displayListingTitle(listing.title)} ortaklığın hakkında konuşalım.`)} />
                          <SmallButton icon="cash-edit" label="Komisyon" onPress={() => setCommissionTarget({ partnershipId: p.id, partnerName, currency: listing.currency, defaultLabel: commissionValueLabel(p.agreedCommissionType ?? listing.commissionType, p.agreedCommissionValue ?? listing.commissionValue, listing.currency), currentType: p.commissionOverrideType, currentValue: p.commissionOverrideValue, floorType: p.agreedCommissionType, floorValue: p.agreedCommissionValue })} />
                          <SmallButton icon={agreementOpen ? "chevron-up" : "file-sign"} label={agreementOpen ? "Anlaşmayı gizle" : "Anlaşma"} onPress={() => setAgreementOpenId(agreementOpen ? null : p.id)} />
                          <View style={{ marginLeft: "auto" }}>
                            <RowAction icon="account-off-outline" label="Sonlandır" onPress={() => confirmEndPartnership(p.id, partnerName)} />
                          </View>
                        </View>
                        {!canSell ? <InlineNote icon="information-outline" text={listing.stockCount <= 0 ? "Stok yok — satış eklemek için stok gir" : "İlan pasif — satış eklemek için yayına al"} /> : null}
                        {/* TEK ANLAŞMA GÖRÜNÜMÜ: ortağın kendi panelinde gördüğü kartın aynısı (komisyon, bonus, iade, vade, geçmiş). */}
                        {agreementOpen ? (
                          <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1 }}>
                            <AgreementCard listing={listing} partnership={p} viewer="seller" showProduct={false} priorSales={pSales.filter((s) => s.status !== "cancelled").length} embedded />
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                  </View>
                </View>
              );
            })()}

            {/* ENGELLENEN ORTAKLAR: engel kalkmadan ortak bu ilana yeniden başvuramaz. Eskiden engelin geri dönüşü yoktu. */}
            {(() => {
              const blockedList = listingPartnerships.filter((item) => item.status === "blocked");
              if (blockedList.length === 0) return null;
              return (
                <View style={{ gap: 8 }}>
                  <PanelLabel title="Engellenen ortaklar" count={blockedList.length} hint="Engel kalkmadan bu ilana yeniden başvuramazlar." />
                  {blockedList.map((p) => {
                    const blocked = findUser(p.partnerId);
                    const partnerName = blocked?.name ?? translateCopy("Ortak", language);
                    return (
                      <View key={p.id} style={{ alignItems: "center", borderColor: colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 10, paddingHorizontal: 12, paddingVertical: 8 }}>
                        <UserAvatar uri={blocked?.avatar} name={blocked?.name} size={30} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13.5, fontWeight: "800" }}>{partnerName}</Text>
                          {p.endedAt ? <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600" }}>{translateCopy("Engellendi", language)} · {p.endedAt}</Text> : null}
                        </View>
                        <SmallButton icon="lock-open-variant-outline" label="Engeli kaldır" onPress={() => confirmUnblockPartnership(p.id, partnerName)} />
                      </View>
                    );
                  })}
                </View>
              );
            })()}

            {listingSales.length > 0 ? (
              <View style={{ gap: 8 }}>
                <PanelLabel title="Satışlar ve komisyonlar" count={listingSales.length} />
                <View style={{ borderColor: colors.line, borderRadius: 10, borderWidth: 1, overflow: "hidden" }}>
                {listingSales.map((sale, index) => {
                  const salePartner = findUser(partnerships.find((item) => item.id === sale.partnershipId)?.partnerId ?? "");
                  const delivery = sale.deliveryStatus === "delivered" ? translateCopy("Teslim edildi", language) : sale.deliveryStatus === "cancelled" ? translateCopy("Teslimat iptal", language) : translateCopy("Teslim bekliyor", language);
                  const tone = sale.status === "paid" ? "success" : sale.status === "cancelled" ? "muted" : sale.status === "disputed" ? "warning" : sale.status === "seller_paid" ? "info" : "warning";
                  return (
                    <View key={sale.id} style={{ backgroundColor: colors.surface, borderTopColor: colors.line, borderTopWidth: index === 0 ? 0 : 1, gap: 8, padding: 12 }}>
                      <View style={{ alignItems: "flex-start", flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "space-between" }}>
                        <View style={{ flexShrink: 1, gap: 2, minWidth: 0 }}>
                          <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 14, fontVariant: ["tabular-nums"], fontWeight: "800" }}>
                            {moneyIn(sale.amount, listing.currency)}
                            <Text style={{ color: colors.muted, fontWeight: "600" }}>  ·  {translateCopy("komisyon", language)} </Text>
                            <Text style={{ color: colors.primaryDark, fontWeight: "900" }}>{moneyIn(sale.commissionAmount, listing.currency)}</Text>
                          </Text>
                          <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 12, fontWeight: "600" }}>
                            {[salePartner?.name, `${sale.quantity ?? 1} ${translateCopy("adet", language)}`, delivery, sale.returnUntil ? `${translateCopy("iade sonu", language)} ${sale.returnUntil}` : null].filter(Boolean).join(" · ")}
                          </Text>
                        </View>
                        <InlineNote icon={sale.status === "paid" ? "check-circle" : sale.status === "cancelled" ? "close-circle-outline" : sale.status === "seller_paid" ? "timer-sand" : "clock-outline"} text={saleLabels[sale.status]} tone={tone} />
                      </View>
                      {/* Anlaşmazlıkta not = gerekçe; aynı metin iki kez yazılmasın → gerekçe kutusu gösterilir. */}
                      {sale.payoutNote && sale.status !== "disputed" ? <Text selectable style={{ color: colors.muted, fontSize: 12.5, lineHeight: 18 }}>{sale.payoutNote}</Text> : null}
                      <DisputeNote sale={sale} partnerId={partnerships.find((item) => item.id === sale.partnershipId)?.partnerId} sellerId={listing.ownerId} currentUserId={currentUser.id} />
                      {/* Faz 2: alıcı-taraflı satış doğrulaması. Alıcı hesabından ya da linkle onaylar. */}
                      {sale.buyerConfirmedAt || sale.buyerConfirmStatus === "confirmed" ? (
                        <InlineNote icon="check-decagram" text="Alıcı satışı onayladı" tone="success" />
                      ) : sale.buyerConfirmStatus === "disputed" ? (
                        <InlineNote icon="alert-circle-outline" text="Alıcı satışa itiraz etti" tone="warning" />
                      ) : null}
                      {sale.status === "disputed" ? (
                        // Y1: Satıcı, anlaşmazlıktaki (borçlu) komisyonu TEK TARAFLI İPTAL EDEMEZ — ortağın
                        // hakkı korunur. Çözüm ya ödeme ("Yeniden Ödedim") ya da tarafların anlaşmasıdır; yönetime
                        // bildirim gider (sunucu tetikleyicisi) ve taraflar çözemezse destek üzerinden incelenir.
                        // Sunucu (guard_commission_paid) tek taraflı iptali de engeller.
                        <InlineNote icon="shield-account-outline" text="Yönetim bilgilendirildi; taraflar çözemezse destek üzerinden incelenir. Ödemeyi yaptıysan “Yeniden ödedim” ile kapatabilirsin." tone="warning" />
                      ) : null}
                      <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                        {sale.status === "disputed" ? (
                          <SmallButton primary icon="cash-check" label="Yeniden ödedim" onPress={() => confirmPaidSale(sale.id)} />
                        ) : sale.status === "seller_paid" ? (
                          // Ortak hiç onaylamazsa satıcı sonsuza dek takılmasın — anlaşmazlık açabilsin.
                          <SmallButton icon="alert-outline" label="Ortak onaylamıyor mu? Anlaşmazlık aç" onPress={() => setDisputeSaleId(sale.id)} />
                        ) : sale.status !== "paid" && sale.status !== "cancelled" ? (
                          <>
                            <SmallButton primary icon="cash-check" label="Ödendi bildir" onPress={() => confirmPaidSale(sale.id)} />
                            {sale.status === "return_pending" || sale.status === "pending" ? <SmallButton icon="check" label="İade süresi bitti" onPress={() => updateSaleStatus(sale.id, "approved")} /> : null}
                          </>
                        ) : null}
                        {!sale.buyerConfirmedAt && sale.buyerConfirmStatus !== "confirmed" && sale.buyerConfirmStatus !== "disputed" && sale.buyerConfirmToken ? (
                          <SmallButton icon="share-variant-outline" label="Alıcı onay linki" onPress={() => void shareOrCopy({ title: translateCopy("OrtakSat satış onayı", language), message: translateCopy("Aldığın ürünü/hizmeti onayla:", language), url: `https://www.ortaksat.com/onay/${sale.buyerConfirmToken}` })} />
                        ) : null}
                        <ReviewPrompt sale={sale} canReviewSale={canReviewSale} createSaleReview={createSaleReview} />
                      </View>
                    </View>
                  );
                })}
                </View>
              </View>
            ) : null}
            </View>
            ) : null}
          </View>
        );
      })}
      </>
      ) : null}
      </WebContainer>
      <DisputeModal
        visible={disputeSaleId !== null}
        onClose={() => setDisputeSaleId(null)}
        onSubmit={(reason) => { if (disputeSaleId) updateSaleStatus(disputeSaleId, "disputed", reason); setDisputeSaleId(null); showToast(translateCopy("Anlaşmazlık açıldı; ortak ve yönetim bilgilendirildi.", language)); }}
      />
      <ReasonModal
        visible={rejectTargetId !== null}
        title="Başvuruyu reddet"
        intro="Ortağa iletilecek net bir gerekçe seç; başvurusu neden uygun bulunmadığını bilsin."
        reasons={["Kitle/kanal ürüne uygun değil", "Yetersiz erişim veya takipçi", "Eksik veya belirsiz başvuru bilgisi", "Şu an yeni ortak almıyorum", "Diğer"]}
        submitLabel="Reddet"
        icon="account-cancel-outline"
        onClose={() => setRejectTargetId(null)}
        onSubmit={(reason) => { if (rejectTargetId) rejectPartnership(rejectTargetId, reason); setRejectTargetId(null); }}
      />
      <CommissionOverrideModal
        visible={commissionTarget !== null}
        partnerName={commissionTarget?.partnerName ?? ""}
        currency={commissionTarget?.currency}
        defaultLabel={commissionTarget?.defaultLabel ?? ""}
        currentType={commissionTarget?.currentType}
        currentValue={commissionTarget?.currentValue}
        floorType={commissionTarget?.floorType}
        floorValue={commissionTarget?.floorValue}
        onClose={() => setCommissionTarget(null)}
        onSubmit={async(type,value,report)=>commissionTarget?await setPartnershipCommission(commissionTarget.partnershipId,type,value,report):false}
        onClear={async()=>commissionTarget?await setPartnershipCommission(commissionTarget.partnershipId):false}
      />
      <RecordSaleModal
        visible={saleTarget !== null}
        partnerName={saleTarget?.partnerName ?? ""}
        listPrice={saleTarget?.price ?? 0}
        currency={saleTarget?.currency}
        commissionType={saleTarget?.commissionType ?? "rate"}
        commissionValue={saleTarget?.commissionValue ?? 0}
        // Önizleme = kaydedilecek EFEKTİF komisyon (per-ortak override/kademe + başlangıç bonusu).
        // Eskiden ilan-baz oranı gösteriliyordu → override'lı ortakta görünen ≠ kaydedilen (para tutarsızlığı).
        computeCommission={(amount, quantity) => {
          if (!saleTarget) return 0;
          const l = listings.find((x) => x.id === saleTarget.listingId);
          if (!l) return 0;
          const pship = partnerships.find((x) => x.id === saleTarget.partnershipId);
          const prior = sales.filter((s) => s.partnershipId === saleTarget.partnershipId && s.status !== "cancelled").length;
          const base = effectiveCommissionAmount(l, pship, prior, amount, quantity);
          // Bonus anlaşmadan okunur (sunucu da öyle yapar); ilan sonradan değişse de önizleme = kaydedilen.
          return base + partnershipBonusFor(l, pship, prior);
        }}
        onClose={() => setSaleTarget(null)}
        onSubmit={(amount, quantity) => {
          if (!saleTarget) return;
          // Lead'den satış → miktar/tutar girilebilir (eskiden daima price×1 idi, yanlıştı).
          haptic.success();
          const sale = saleTarget.leadId
            ? createSaleFromLead(saleTarget.leadId, { amount, quantity })
            : recordSaleForPartner(saleTarget.partnershipId, { amount, quantity });
          const productTitle = listings.find((x) => x.id === saleTarget.listingId)?.title ?? "";
          setSaleTarget(null);
          // KRİTİK HANDOFF: satış kaydedildi → alıcı ONAY LİNKİNİ hemen gönder. Komisyon
          // doğrulaması alıcı onayına bağlı; link gönderilmezse akış "onay bekleniyor"da takılır
          // ("1. ödenen komisyon" = sistem çalışıyor kanıtı hiç gerçekleşmez). Kayıt anında yönlendir.
          if (sale?.buyerConfirmToken) {
            const token = sale.buyerConfirmToken;
            Alert.alert(
              translateCopy("Satış kaydedildi ✓", language),
              translateCopy("Şimdi alıcıya onay linkini gönder — aldığını onayladığında komisyon doğrulanır.", language),
              [
                { text: translateCopy("Sonra", language), style: "cancel" },
                { text: translateCopy("Onay linkini gönder", language), onPress: () => void shareOrCopy({ title: translateCopy("OrtakSat satış onayı", language), message: productTitle ? `"${productTitle}" siparişini onayla:` : translateCopy("Aldığın ürünü/hizmeti onayla:", language), url: `https://www.ortaksat.com/onay/${token}` }) }
              ]
            );
          }
        }}
      />
      {!isWideWeb && <CompactFooter />}
    </ScrollView>
    </KeyboardAvoidingView>
  );
}




// KPI kartı (Trendyol Satıcı Merkezi dashboard başlığı). tone: warn=aksiyon, ok=olumlu.
function KpiCard({ icon, label, value, tone }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; value: string; tone?: "warn" | "ok" }) {
  const color = tone === "warn" ? colors.accent : tone === "ok" ? colors.success : colors.primaryDark;
  const bg = tone === "warn" ? colors.accentSoft : tone === "ok" ? colors.successSoft : colors.primarySoft;
  return (
    <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 12, borderWidth: 1, flexBasis: 150, flexGrow: 1, gap: 6, minWidth: 132, padding: 12 }}>
      <View style={{ alignItems: "center", backgroundColor: bg, borderRadius: 8, height: 30, justifyContent: "center", width: 30 }}>
        <MaterialCommunityIcons name={icon} size={17} color={color} />
      </View>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={{ color: colors.ink, fontSize: 19, fontWeight: "900" }}>{value}</Text>
      <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11.5, fontWeight: "700" }}>{label}</Text>
    </View>
  );
}

function SellerStat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  const { language } = useLanguage();
  return (
    <View style={{ gap: 1, minWidth: 66 }}>
      <Text numberOfLines={1} style={{ color: warn ? colors.accent : colors.ink, fontSize: 14, fontWeight: "900" }}>{value}</Text>
      <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 10.5, fontWeight: "700" }}>{translateCopy(label, language)}</Text>
    </View>
  );
}

function BulkActionBtn({ icon, label, tone, onPress }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; tone?: "danger"; onPress: () => void }) {
  const danger = tone === "danger";
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={{ alignItems: "center", backgroundColor: danger ? colors.accentSoft : colors.primarySoft, borderRadius: 8, flexDirection: "row", gap: 5, paddingHorizontal: 10, paddingVertical: 7 }}
    >
      <MaterialCommunityIcons name={icon} size={15} color={danger ? colors.accent : colors.primary} />
      <Text style={{ color: danger ? colors.accent : colors.primary, fontSize: 12, fontWeight: "900" }}>{label}</Text>
    </Pressable>
  );
}

// Satır-içi stok/fiyat hızlı düzenleme. ±: anında kaydeder; sayı girişi Kaydet ile.
// Prop değişince taslak senkronlanır (dış güncelleme/rollback yansısın).
function QuickInventoryEditor({ stock, price, currency, onSave }: { stock: number; price: number; currency?: string; onSave: (patch: { stockCount?: number; price?: number }) => void }) {
  const { language } = useLanguage();
  const [stockDraft, setStockDraft] = useState(String(stock));
  const [priceDraft, setPriceDraft] = useState(String(price));
  useEffect(() => { setStockDraft(String(stock)); }, [stock]);
  useEffect(() => { setPriceDraft(String(price)); }, [price]);
  const parsedStock = Math.max(0, Math.floor(Number(stockDraft.replace(/[^0-9]/g, "")) || 0));
  // TR biçimli fiyat ("1.500.000") — parseTrPrice binlik ayıracını doğru çözer.
  // Number("1.500.000") → NaN → 0 idi (fiyatı sessizce sıfırlıyordu).
  const parsedPrice = Math.max(0, Math.round(parseTrPrice(priceDraft)));
  const dirty = parsedStock !== stock || parsedPrice !== price;
  const cellInput = { backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 8, borderWidth: 1, color: colors.ink, fontSize: 14, fontWeight: "800" as const, paddingHorizontal: 8, width: 56, paddingVertical: Platform.OS === "web" ? 6 : 4, textAlign: "center" as const };
  const stepBtn = { alignItems: "center" as const, backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 8, borderWidth: 1, height: 32, justifyContent: "center" as const, width: 32 };
  const step = (delta: number) => {
    const next = Math.max(0, parsedStock + delta);
    setStockDraft(String(next));
    onSave({ stockCount: next });
  };
  const commit = () => {
    const patch: { stockCount?: number; price?: number } = {};
    if (parsedStock !== stock) patch.stockCount = parsedStock;
    if (parsedPrice !== price) patch.price = parsedPrice;
    if (patch.stockCount === undefined && patch.price === undefined) return;
    onSave(patch);
  };
  return (
    <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", flexWrap: "wrap", gap: 10, paddingHorizontal: 10, paddingVertical: 8 }}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
        <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "800" }}>{translateCopy("Stok", language)}</Text>
        <Pressable onPress={() => step(-1)} hitSlop={4} accessibilityRole="button" accessibilityLabel={translateCopy("Stok azalt", language)} style={stepBtn}>
          <MaterialCommunityIcons name="minus" size={16} color={colors.ink} />
        </Pressable>
        <TextInput value={stockDraft} onChangeText={setStockDraft} keyboardType="number-pad" selectTextOnFocus style={cellInput} />
        <Pressable onPress={() => step(1)} hitSlop={4} accessibilityRole="button" accessibilityLabel={translateCopy("Stok artır", language)} style={stepBtn}>
          <MaterialCommunityIcons name="plus" size={16} color={colors.ink} />
        </Pressable>
      </View>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
        <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "800" }}>{translateCopy("Fiyat", language)}</Text>
        <TextInput value={priceDraft} onChangeText={setPriceDraft} keyboardType="numeric" selectTextOnFocus style={[cellInput, { textAlign: "right", width: 116 }]} />
        <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "800" }}>{currency === "USD" ? "$" : currency === "EUR" ? "€" : "₺"}</Text>
      </View>
      {dirty ? (
        <Pressable onPress={commit} accessibilityRole="button" style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 8, flexDirection: "row", gap: 4, marginLeft: "auto", paddingHorizontal: 12, paddingVertical: 8 }}>
          <MaterialCommunityIcons name="content-save" size={15} color="#FFFFFF" />
          <Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "900" }}>{translateCopy("Kaydet", language)}</Text>
        </Pressable>
      ) : null}
    </View>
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
  const [open, setOpen] = useState(false);
  // Değerlendirme yapılamıyorsa (yapıldı / henüz uygun değil) hiç yer kaplamaz; yapılabiliyorsa küçük
  // düğme olarak durur, tıklanınca form açılır (her satışta dev form ekranı dolduruyordu).
  if (!canReviewSale(sale.id)) return null;
  if (!open) return <SmallButton icon="star-outline" label="Ortağı değerlendir" onPress={() => setOpen(true)} />;
  // Paylaşılan form: puan önceden seçili gelmez, çift gönderim kilidi, en az 10 karakter, hata/başarı geri bildirimi.
  return (
    <View style={{ flexBasis: "100%", flexGrow: 1 }}>
    <SaleReviewForm
      saleId={sale.id}
      title={translateCopy("Ortağı değerlendir", language)}
      placeholder={translateCopy("Ortak satıcı alıcıyı doğru yönlendirdi mi?", language)}
      canReviewSale={canReviewSale}
      createSaleReview={createSaleReview}
    />
    </View>
  );
}

function sellerPriority(listing: Listing, leads: Lead[], sales: Sale[], partnerships: Partnership[]) {
  const listingLeads = leads.filter((lead) => lead.listingId === listing.id);
  const listingSales = sales.filter((sale) => sale.listingId === listing.id);
  const pendingApplications = partnerships.filter((partnership) => partnership.listingId === listing.id && partnership.status === "pending").length;
  const newLeadScore = listingLeads.filter((lead) => lead.status === "new").length * 40;
  const hotLeadScore = listingLeads.filter((lead) => lead.intent === "hot" && lead.status !== "converted").length * 14;
  const unpaidScore = listingSales.filter(saleIsOwed).length * 18;
  const stockScore = listing.status === "active" && listing.stockCount <= 3 ? 12 : 0;

  return newLeadScore + hotLeadScore + unpaidScore + pendingApplications * 10 + stockScore;
}

function sellerNextAction(listing: Listing, leads: Lead[], sales: Sale[], pendingPartners: number): { label: string; tone: "info" | "success" | "warning" } {
  if (leads.some((lead) => lead.status === "new" && lead.intent === "hot")) return { label: "Sıcak talebi ara", tone: "warning" };
  if (leads.some((lead) => lead.status === "new")) return { label: "Yeni talebi işle", tone: "warning" };
  if (pendingPartners > 0) return { label: "Başvuruyu değerlendir", tone: "warning" };
  if (sales.some(saleIsOwed)) return { label: "Komisyonu kapat", tone: "warning" };
  if (listing.status === "active" && listing.stockCount <= 3) return { label: "Stok kontrolü", tone: "warning" };
  if (listing.status !== "active") return { label: "Yayına almayı değerlendir", tone: "info" };
  return { label: "Akış temiz", tone: "success" };
}

function leadPriority(lead: { intent: PurchaseIntent; status: string }) {
  const statusScore = lead.status === "new" ? 30 : lead.status === "contacted" ? 20 : lead.status === "converted" ? 5 : 0;
  const intentScore = lead.intent === "hot" ? 10 : lead.intent === "warm" ? 5 : 1;
  return statusScore + intentScore;
}

function SellerPipeline({
  activePartners,
  applications,
  leads,
  paidSales,
  sales,
  unpaidSales
}: {
  activePartners: number;
  applications: number;
  leads: number;
  paidSales: number;
  sales: number;
  unpaidSales: number;
}) {
  const { language } = useLanguage();
  const maxValue = Math.max(1, applications, activePartners, leads, sales, paidSales + unpaidSales);
  const rows = [
    { icon: "account-plus-outline" as const, label: "Başvuru", value: applications, helper: "Satıcı onayı bekleyen ortaklar", tone: applications > 0 ? "warning" : "neutral" },
    { icon: "handshake-outline" as const, label: "Aktif ortak", value: activePartners, helper: "Linki açık ortak satıcılar", tone: activePartners > 0 ? "success" : "neutral" },
    { icon: "account-clock-outline" as const, label: "Talep", value: leads, helper: "Ortağın getirdiği müşteriler", tone: leads > 0 ? "success" : "neutral" },
    { icon: "cart-check" as const, label: "Satış", value: sales, helper: "Satışa çevrilen talepler", tone: sales > 0 ? "success" : "neutral" },
    { icon: "cash-clock" as const, label: "Komisyon", value: paidSales + unpaidSales, helper: unpaidSales > 0 ? "Ödeme bekleyen komisyon var" : "Komisyon kuyruğu temiz", tone: unpaidSales > 0 ? "warning" : paidSales > 0 ? "success" : "neutral" }
  ];

  return (
    <View style={{ gap: 10 }}>
      {rows.map((row) => {
        const color = row.tone === "warning" ? colors.warning : row.tone === "success" ? colors.success : colors.primary;
        const width = `${Math.max(8, Math.round((row.value / maxValue) * 100))}%` as const;

        return (
          <View key={row.label} style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 8, borderWidth: 1, gap: 8, padding: 10 }}>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
              <MaterialCommunityIcons name={row.icon} size={18} color={color} />
              <Text selectable numberOfLines={1} style={{ color: colors.ink, flex: 1, fontSize: 13, fontWeight: "900" }}>
                {translateCopy(row.label, language)}
              </Text>
              <Text selectable numberOfLines={1} style={{ color, fontSize: 15, fontVariant: ["tabular-nums"], fontWeight: "900" }}>
                {row.value}
              </Text>
            </View>
            <View style={{ backgroundColor: colors.line, borderRadius: 999, height: 7, overflow: "hidden" }}>
              <View style={{ backgroundColor: color, borderRadius: 999, height: "100%", width }} />
            </View>
            <Text selectable numberOfLines={2} style={{ color: colors.muted, fontSize: 11, fontWeight: "800", lineHeight: 15 }}>
              {translateCopy(row.helper, language)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function PanelFilterChip({ active, icon, label, onPress }: { active?: boolean; icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; onPress: () => void }) {
  const { language } = useLanguage();
  const translatedLabel = translateCopy(label, language);
  const width = Math.min(132, Math.max(82, translatedLabel.length * 8 + 42));

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: active ? colors.primary : colors.surface,
        borderColor: active ? colors.primary : colors.line,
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
      <MaterialCommunityIcons name={icon} size={15} color={active ? "#FFFFFF" : colors.primary} />
      <Text adjustsFontSizeToFit minimumFontScale={0.84} numberOfLines={1} style={{ color: active ? "#FFFFFF" : colors.ink, flex: 1, fontSize: 13, fontWeight: "900" }}>
        {translatedLabel}
      </Text>
    </Pressable>
  );
}
