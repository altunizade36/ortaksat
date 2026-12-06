import { PartnerInvitesPanel } from "@/components/partner-invites";
import { PartnershipEndsTag } from "@/components/partnership-terms";
import { marketplaceCardGrid } from "@/lib/card-layout";
import { TrustEntry } from "@/components/trust/entry";
import { PartnershipWebLayout } from "@/components/partnership-web-layout";
import { PAGE_MAX_WIDTH } from "@/components/web-container";
import { colors } from "@/components/colors";
import { displayListingTitle } from "@/lib/listing-title";
import { HorizontalScroll } from "@/components/horizontal-scroll";
import { isMobileApp } from "@/lib/mobile-app";
import { WebFooter } from "@/components/web-landing";
import { MobileEarnings } from "./earnings";
import { potentialCommission } from "@/lib/mobile-listing";
import React, { useEffect, useRef, useState } from "react";
import * as Clipboard from "expo-clipboard";
import { loadClickCounts } from "@/lib/live-service";
import {
  Modal,
  Pressable,
  RefreshControl,
  Text,
  TextInput,
  View,
} from "react-native";
import { openUrlSafe } from "@/lib/link";
import { partnershipStage, type StageTone } from "@/lib/partnership-stage";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeRemoteImage } from "@/components/safe-remote-image";
import { useStore } from "@/lib/use-store";
import { fetchMobileCatalogue } from "@/lib/mobile-catalogue-service";
import { fetchListingsByIds } from "@/lib/supabase-data";
import { emptyMobileFilters } from "@/lib/mobile-filters";
import { categoryByPrefix, categoryTrail } from "@/lib/mobile-catalog";
import { adDisclosureLine, commissionValueLabel, moneyGrouped, moneyIn, partnershipProposal } from "@/lib/format";
import { isOpenSale } from "@/lib/commission-buckets";
import { partnershipStatusLabels, saleStatusLabels } from "@/lib/status-labels";
import { showToast } from "@/lib/toast";
import { shareOrCopy } from "@/lib/share";
import { Alert } from "@/lib/alert";
import type { Listing, Partnership } from "@/lib/types";
import { MobileFilter } from "./catalogue";
import { PartnershipListingCard } from "./partnership-listing-card";
import { MaterialCommunityIcons as Icon } from "@/components/icons";
import { MobileBrand } from "@/components/mobile-brand";
import type { CategoryNode } from "@/lib/category-tree";
import { mobileCategories } from "@/lib/mobile-catalog";
import { CategoryArtwork } from "./categories";
import {
  MobileButton,
  MobileCard,
  MobileChip,
  MobileField,
  MobileScreen,
  MobileSelect,
  mobile,
  ms,
  useMobileLayout,
} from "./ui";
import { headingLevel } from "@/lib/heading";
// Durum rengi: eskiden HER durum (reddedildi/sonlandırıldı dahil) marka mavisiyle yazılıyordu.
const statusColor: Record<string, string> = {
  active: mobile.teal,
  pending: colors.goldInk,
  rejected: colors.accent,
  blocked: colors.accent,
  cancelled: mobile.muted,
  completed: mobile.muted,
};
// Ortaklık AŞAMASI rozetinin rengi (bkz. lib/partnership-stage.ts). Marka kuralı: yeşil yok → olumlu ton mavi.
// Aşama rozetinin yumuşak zemini (eskiden sağ üstte çıplak renkli yazıydı, başlıkla çakışıyordu).
const stageBg: Record<StageTone, string> = { info: "#E8EFFE", progress: "#E8EFFE", success: "#E7F6EC", warning: "#FEF3E2", muted: "#F2F4F7", danger: "#FDECEA" };
const stageInk: Record<StageTone, string> = { info: "#1D4ED8", progress: "#1D4ED8", success: "#0F7A3D", warning: "#B54708", muted: "#475467", danger: "#B42318" };
/** "Bugün" = bugünün başlangıcı, "Bu hafta" = son 7 gün, "Bu ay" = son 30 gün (ISO). */
function periodStart(period: string): string {
  const now = new Date();
  if (period === "Bugün") return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  return new Date(now.getTime() - (period === "Bu hafta" ? 7 : 30) * 86400000).toISOString();
}
// Kısa durum etiketi — tek kaynak lib/status-labels.ts (profil ve detay ekranlarıyla aynı).
const status: Record<string, string> = partnershipStatusLabels;
export function MobilePartnershipHub() {
  const store = useStore(),
    router = useRouter(),
    params = useLocalSearchParams<{
      tab?: string;
      listingId?: string;
      focus?: string;
    }>(),
    { maxWidth, tablet, width } = useMobileLayout();
  const desktop = !isMobileApp && width >= 1000;
  // PartnershipWebLayout ile AYNI ölçü (1280 ortalı, 20px kenar). Izgara genişliği onLayout ile
  // ÖLÇÜLÜR: window.innerWidth kaydırma çubuğunu da sayar → hesaplanan kart genişliği gerçek
  // kaptan ~9-17px geniş çıkıp her satırın son kartı alta düşüyor, sağda boşluk kalıyordu.
  const pageWidth = Math.min(width, PAGE_MAX_WIDTH) - 40;
  const [gridWidth, setGridWidth] = useState(0);
  const listingGrid = marketplaceCardGrid({
    available: gridWidth || (desktop ? pageWidth : maxWidth - 32),
    gap: desktop ? 14 : 10,
    minCardWidth: desktop ? 170 : 142,
    maxCardWidth: 210,
    minColumns: 2,
    maxColumns: desktop ? 7 : tablet ? 4 : 2,
  });
  const Screen = desktop ? PartnershipWebLayout : MobileScreen;
  const [tab, setTab] = useState(
      ["requests", "pending"].includes(params.tab || "")
        ? "Talepler"
        : params.tab === "links" && !params.listingId // Paylaşım bağlantılarım: ayrı görünüm (eskiden Ortaklıklarım açılıyordu)
          ? "Bağlantılar"
          : params.tab === "active"
          ? "Ortaklıklarım"
          : params.tab === "earnings"
            ? "Kazançlar"
            : "Keşfet",
    ),
    // ?tab=pending = "Ortaklık taleplerim" (GÖNDERDİĞİM başvurular); ?tab=requests = gelen talepler.
    // Eskiden ikisi de "Gelen"e düşüyordu → başvuran ortak boş liste görüyordu.
    [requestTab, setRequestTab] = useState(
      params.tab === "pending" ? "Gönderdiğim" : "Gelen",
    ),
    [filter, setFilter] = useState("Tümü"),
    [category, setCategory] = useState("Tümü"),
    [sort, setSort] = useState("Önerilen"),
    // "Yüksek Komisyon" sıralamasında dönem: Tümü / Bugün / Bu hafta / Bu ay (yalnız o dönemde yayınlanan ilanlar).
    [period, setPeriod] = useState("Tümü"),
    [query, setQuery] = useState(""),
    [search, setSearch] = useState(""),
    [rows, setRows] = useState<Listing[]>([]),
    [extra, setExtra] = useState<Listing[]>([]),
    [total, setTotal] = useState(0),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0),
    [busy, setBusy] = useState<string | null>(null),
    // "Ortaklıklarım"da hangi taraf: ortak olduğum ilanlar / ilanlarımdaki ortaklar (null = otomatik).
    [side, setSide] = useState<"partner" | "owner" | null>(null),
    [refreshing, setRefreshing] = useState(false),
    // TOPLU DUYURU: satıcı, aktif ortaklarının hepsine aynı mesajı gönderir (her ortakla ilan sohbetine düşer).
    [announceOpen, setAnnounceOpen] = useState(false),
    [announceText, setAnnounceText] = useState("");
  useEffect(() => {
    setTab(
      ["requests", "pending"].includes(params.tab || "")
        ? "Talepler"
        : params.tab === "links" && !params.listingId // Paylaşım bağlantılarım: ayrı görünüm (eskiden Ortaklıklarım açılıyordu)
          ? "Bağlantılar"
          : params.tab === "active"
          ? "Ortaklıklarım"
          : params.tab === "earnings"
            ? "Kazançlar"
            : "Keşfet",
    );
    setFilter("Tümü");
    if (params.tab === "pending") setRequestTab("Gönderdiğim");
    else if (params.tab === "requests") setRequestTab("Gelen");
  }, [params.tab, params.listingId]);
  const [filters, setFilters] = useState(emptyMobileFilters),
    [filterOpen, setFilterOpen] = useState(false),
    [selectedTrail, setSelectedTrail] = useState<CategoryNode[] | null>(null);
  const revision = useRef(0),
    loadingMore = useRef(false);
  const [moreBusy, setMoreBusy] = useState(false),
    [moreError, setMoreError] = useState("");
  const my = store.partnerships.filter(
      (p) => p.partnerId === store.currentUser.id,
    ),
    ownIds = new Set(
      store.listings
        .filter((l) => l.ownerId === store.currentUser.id)
        .map((l) => l.id),
    ),
    ownerMode = !!params.listingId && ownIds.has(params.listingId);
  const incoming = store.partnerships.filter(
      (p) =>
        ownIds.has(p.listingId) &&
        (!params.listingId || p.listingId === params.listingId),
    ),
    missing = [...new Set(my.map((p) => p.listingId))]
      .filter((id) => !store.listings.some((l) => l.id === id))
      .sort()
      .join(",");
  useEffect(() => {
    let active = true;
    if (missing)
      void fetchListingsByIds(missing.split(","))
        .then((data) => {
          if (active) {
            if (data) setExtra(data.listings);
            else setError("Bazı ortaklık ilanları yüklenemedi.");
          }
        })
        .catch(() => {
          if (active) setError("Bazı ortaklık ilanları yüklenemedi.");
        });
    return () => {
      active = false;
    };
  }, [missing, retry]);
  const listings = new Map([...extra, ...store.listings].map((l) => [l.id, l]));
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);
  function criteria() {
    const node =
      category === "Tümü"
        ? undefined
        : categoryByPrefix(store.categoryTree, category);
    return {
      trail:
        selectedTrail ??
        (node ? categoryTrail(store.categoryTree, node.slug) : []),
      filters: { ...filters, open: true, ...(sort === "Yüksek Komisyon" && period !== "Tümü" ? { createdAfter: periodStart(period) } : {}) },
      query: search,
      sort:
        sort === "En Yeni"
          ? "newest"
          : sort === "Yüksek Komisyon"
            ? "commission"
            : sort === "Popüler"
              ? "popular"
              : "recommended",
    };
  }
  const criteriaKey = JSON.stringify({
    category,
    sort,
    period,
    search,
    filters,
    selectedTrail,
  });
  useEffect(() => {
    if (tab !== "Keşfet") return;
    const n = ++revision.current;
    setLoading(true);
    setError("");
    setMoreError("");
    setMoreBusy(false);
    setRows([]);
    setTotal(0);
    void fetchMobileCatalogue(criteria())
      .then((data) => {
        if (n === revision.current) {
          setRows(data.listings);
          setTotal(data.total);
        }
      })
      .catch(() => {
        if (n === revision.current) setError("Ortaklık ilanları yüklenemedi.");
      })
      .finally(() => {
        if (n === revision.current) setLoading(false);
      });
    return () => {
      revision.current++;
    };
    // Query criteria are explicitly listed to prevent a stale result overwriting a new search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, criteriaKey, retry, store.categoryTree.length]);
  async function more() {
    if (loadingMore.current || loading) return;
    loadingMore.current = true;
    setMoreBusy(true);
    setMoreError("");
    const n = revision.current;
    try {
      const data = await fetchMobileCatalogue({
        ...criteria(),
        offset: rows.length,
      });
      if (n === revision.current) {
        setRows((old) => [
          ...new Map([...old, ...data.listings].map((l) => [l.id, l])).values(),
        ]);
        setTotal(data.total);
      }
    } catch {
      if (n === revision.current)
        setMoreError(
          "Diğer ilanlar yüklenemedi. Açık olan ilanların korunuyor.",
        );
    } finally {
      loadingMore.current = false;
      if (n === revision.current) setMoreBusy(false);
    }
  }

  // acceptProposal: ortağın önerdiği komisyon (ilan oranından yüksekse) ortağa özel oran olarak kabul edilir.
  async function decide(p: Partnership, approve: boolean, acceptProposal = false) {
    if (busy) return;
    setBusy(p.id);
    setError("");
    try {
      const ok = approve
        ? await store.approvePartnership(p.id, acceptProposal)
        : await store.rejectPartnership(p.id);
      if (!ok)
        setError(
          "Talep güncellenemedi. Kontenjanı ve bağlantını kontrol et; talep korunuyor.",
        );
    } catch {
      setError("Talep güncellenemedi. Tekrar dene.");
    } finally {
      setBusy(null);
    }
  }
  // Ortak, onay bekleyen başvurusunu geri çeker (sunucu: leave_partnership → 'withdrawn').
  function withdraw(p: Partnership) {
    Alert.alert(
      "Başvuruyu Geri Çek",
      "Bu ilana yaptığın ortaklık başvurusu geri çekilsin mi? İstersen daha sonra yeniden başvurabilirsin.",
      [
        { text: "Vazgeç", style: "cancel" },
        {
          text: "Geri Çek",
          style: "destructive",
          onPress: () => {
            if (busy) return;
            setBusy(p.id);
            setError("");
            void store
              .leavePartnership(p.id)
              .then((ok) => {
                if (ok) showToast("Başvurun geri çekildi.");
                else setError("Başvuru geri çekilemedi. Tekrar dene.");
              })
              .catch(() => setError("Başvuru geri çekilemedi. Tekrar dene."))
              .finally(() => setBusy(null));
          },
        },
      ],
    );
  }
  // Karşı tarafla sohbet (ortak → satıcı, satıcı → ortak). Ortaklık detayındaki düğmeyle aynı davranış.
  function message(l: Listing | undefined, receiverId: string) {
    if (!l || !receiverId) return;
    const conversation = store.startConversation(l.id, receiverId, "", l);
    if (conversation) router.push(`/chat/${conversation.id}` as never);
    else showToast("Mesaj başlatılamadı. Lütfen tekrar dene.");
  }
  // Ortağın paylaşım metni: reklam bildirimi (zorunlu) + ilan adı + fiyat. Bağlantı düz ilan sayfasıdır.
  function shareText(l: Listing) {
    const lead =
      l.ownerId === store.currentUser.id
        ? ""
        : `${adDisclosureLine(store.findUser(l.ownerId)?.name)}\n`;
    return `${lead}${displayListingTitle(l.title)}${l.price > 0 ? ` — ${moneyIn(l.price, l.currency)}` : ""}`;
  }
  function share(l: Listing) {
    void shareOrCopy({
      title: displayListingTitle(l.title),
      message: shareText(l),
      url: `https://www.ortaksat.com/ilan/${l.id}`,
    }).then((result) => {
      if (result === "copied") showToast("Bağlantı kopyalandı.");
      if (result === "failed") showToast("Paylaşılamadı. Lütfen tekrar dene.");
    });
  }
  function shareWhatsapp(l: Listing) {
    const text = `${shareText(l)}\nhttps://www.ortaksat.com/ilan/${l.id}`;
    void openUrlSafe(`https://wa.me/?text=${encodeURIComponent(text)}`).then(
      (ok) => {
        if (!ok) showToast("WhatsApp açılamadı. Paylaş düğmesini kullan.");
      },
    );
  }
  // Aktif ortakların her birine ilan sohbetinden mesaj gönderir. Aynı ortak birden çok ilanda ortaksa TEK mesaj alır.
  function sendAnnouncement() {
    const body = announceText.trim();
    if (body.length < 5) { showToast("Duyuru metni çok kısa."); return; }
    const targets = new Map<string, Partnership>();
    for (const p of ownerSideAll) if (p.status === "active" && !targets.has(p.partnerId)) targets.set(p.partnerId, p);
    let sent = 0;
    for (const p of targets.values()) {
      const l = listings.get(p.listingId);
      if (l && store.startConversation(l.id, p.partnerId, body, l)) sent += 1;
    }
    setAnnounceOpen(false);
    if (sent) setAnnounceText("");
    showToast(sent ? `Duyuru ${sent} ortağa gönderildi.` : "Duyuru gönderilemedi. Tekrar dene.");
  }
  // Geniş ekranda (tablet / masaüstü web) kartlar iki sütun: tek sütunda ekran boyu "Paylaş" düğmesi çıkıyordu.
  const twoCol = tablet || desktop;
  function pCard(p: Partnership) {
    const l = listings.get(p.listingId),
      other = store.findUser(asOwner ? p.partnerId : l?.ownerId || ""),
      commission = l ? potentialCommission(l, p) : null,
      active = p.status === "active",
      // Tek birleşik aşama: ortaklık + müşteri kayıtları + satışlardan (Kabul Edildi, Müşteri Bulundu, Satıldı…).
      stage = partnershipStage(p, store.leads, store.sales);
    return (
      <MobileCard key={p.id} style={twoCol ? { width: "49.3%", marginBottom: 0 } : undefined}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Ortaklık detayı: ${l ? displayListingTitle(l.title) : "ilan"}`}
          onPress={() => router.push(`/partnership/${p.id}` as never)}
          style={ms.row}
        >
          <SafeRemoteImage
            uri={l?.imageUrl || l?.image}
            style={{ width: 68, height: 68, borderRadius: 9 }}
          />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text numberOfLines={2} style={{ color: mobile.ink, fontSize: 14, fontWeight: "700", lineHeight: 19 }}>
              {l ? displayListingTitle(l.title) : "Ortaklık ilanı"}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {l && l.price > 0 && (
                <Text style={{ color: mobile.ink, fontSize: 15, fontWeight: "800" }}>
                  {moneyIn(l.price, l.currency)}
                </Text>
              )}
              <View accessibilityLabel={`Aşama: ${stage.label}`} style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: stageBg[stage.tone], borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: stageInk[stage.tone] }} />
                <Text style={{ color: stageInk[stage.tone], fontSize: 11, fontWeight: "800" }}>{stage.label}</Text>
              </View>
              {active && <PartnershipEndsTag endsAt={p.endsAt} />}
            </View>
            <Text numberOfLines={1} style={ms.muted}>
              {asOwner ? "Ortak" : "Satıcı"}: {other?.name || "Kullanıcı"}
            </Text>
          </View>
        </Pressable>
        {l && active && (
          <View
            style={[
              ms.row,
              {
                justifyContent: "space-between",
                backgroundColor: mobile.tealSoft,
                borderRadius: 9,
                paddingHorizontal: 10,
                paddingVertical: 8,
              },
            ]}
          >
            <Text style={[ms.muted, { flex: 1 }]}>
              {asOwner ? "Satışta ödeyeceğin komisyon" : "Satışta kazancın"}
            </Text>
            <Text style={{ color: mobile.darkTeal, fontWeight: "800" }}>
              {commission === null
                ? "Satıcıyla netleştir"
                : moneyIn(commission, l.currency)}
            </Text>
          </View>
        )}
        {/* Eylemler TEK satır (2026-11-15): eskiden iki satırda dört tam boy düğme vardı; kart ekranın yarısını kaplıyordu.
            Ana eylem yazılı, WhatsApp ve mesaj simge düğmesi (erişilebilirlik etiketi var), ayrıntı sağda. */}
        <View style={[ms.row, { gap: 7 }]}>
          {l && active && !asOwner && (
            <MobileButton compact icon="share-variant" style={{ flex: 1 }} onPress={() => share(l)}>
              Paylaş
            </MobileButton>
          )}
          {l && active && !asOwner && (
            <Pressable accessibilityRole="button" accessibilityLabel="WhatsApp ile paylaş" hitSlop={4} onPress={() => shareWhatsapp(l)} style={cardIconButton}>
              <Icon name="whatsapp" size={19} color={mobile.teal} />
            </Pressable>
          )}
          {l && active && (
            asOwner ? (
              <MobileButton compact secondary icon="chat-outline" style={{ flex: 1 }} onPress={() => message(l, p.partnerId)}>
                Ortağa Yaz
              </MobileButton>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel="Satıcıya yaz" hitSlop={4} onPress={() => message(l, l.ownerId)} style={cardIconButton}>
                <Icon name="chat-outline" size={19} color={mobile.teal} />
              </Pressable>
            )
          )}
          <MobileButton compact secondary style={{ flex: 1 }} onPress={() => router.push(`/partnership/${p.id}` as never)}>
            {asOwner ? "Ortaklığı Yönet" : "Detay"}
          </MobileButton>
        </View>
        {asOwner && (
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push(`/store/${p.partnerId}` as never)}
            hitSlop={6}
          >
            <Text style={{ color: mobile.teal, fontSize: 12, fontWeight: "700" }}>
              Ortağın profilini gör
            </Text>
          </Pressable>
        )}
      </MobileCard>
    );
  }
  // TALEP ile ORTAKLIK AYRI: "Talepler" yalnız karar bekleyen/reddedilen başvurulardır; onaylanan başvuru
  // "Ortaklıklarım"a geçer. Eskiden aktif ortaklıklar da "Talepler"de "talep" diye listeleniyor, sayaçlar
  // (Gelen 2) bekleyen iş varmış gibi görünüyordu.
  const isRequest = (p: Partnership) => p.status === "pending" || p.status === "rejected";
  const byRecency = (a: Partnership, b: Partnership) =>
    (b.createdAt || "").localeCompare(a.createdAt || "");
  const pendingIncoming = incoming.filter((p) => p.status === "pending").length,
    pendingSent = my.filter((p) => p.status === "pending").length;
  const requestRows = (requestTab === "Gelen" ? incoming : my)
    .filter(isRequest)
    .sort(
      (a, b) =>
        Number(b.status === "pending") - Number(a.status === "pending") ||
        byRecency(a, b),
    );
  // "Ortaklıklarım": ortak olduğum ilanlar + (ilan sahibiysem) ilanlarımdaki ortaklar. Eskiden ilan sahibi
  // kendi ortaklarını yalnız tek tek ilanın yönetim ekranından görebiliyordu.
  const partnerSideAll = my.filter((p) => !isRequest(p)),
    ownerSideAll = incoming.filter((p) => !isRequest(p));
  const asOwner =
    ownerMode ||
    (ownerSideAll.length > 0 &&
      (side === "owner" || (side === null && partnerSideAll.length === 0)));
  const sideRows = asOwner ? ownerSideAll : partnerSideAll;
  // PANEL ÖZETİ (seçili tarafa göre): aktif ortaklık, bekleyen başvuru, satış sayısı, komisyon tutarı + geçmiş sayaçları.
  const sideEvery = asOwner ? incoming : my; // başvurular dahil bu taraftaki TÜM kayıtlar
  const sideIds = new Set(sideEvery.map((p) => p.id));
  const sideSales = store.sales.filter((sale) => sideIds.has(sale.partnershipId) && sale.status !== "cancelled");
  // Tek tanım (lib/commission-buckets.ts): satıcı tarafı "Bekleyen" = açık komisyon (Satıcı paneli
  // "Açık komisyon" ve Kazançlarım "Ödenecek" ile AYNI küme); ortak tarafı = ödenen. Para birimine göre gruplanır.
  const commissionLabel = moneyGrouped(
    sideSales
      .filter((sale) => (asOwner ? isOpenSale(sale) : sale.status === "paid"))
      .map((sale) => ({ value: sale.commissionAmount || 0, currency: store.findListing(sale.listingId)?.currency })),
  );
  const history = {
    total: sideEvery.length,
    accepted: sideEvery.filter((p) => !isRequest(p)).length,
    rejected: sideEvery.filter((p) => p.status === "rejected").length,
    withSale: new Set(sideSales.map((sale) => sale.partnershipId)).size,
    cancelled: sideEvery.filter((p) => p.status === "cancelled" || p.status === "blocked").length,
    ongoing: sideEvery.filter((p) => p.status === "active").length,
  };
  // Satıcı için: en çok satış getiren ortaklar ve son satışlar (yalnız gerçek satış kaydı varsa çizilir).
  const partnerOf = new Map(sideEvery.map((p) => [p.id, p.partnerId] as const));
  const topPartners = [...sideSales
    .reduce((map, sale) => {
      const id = partnerOf.get(sale.partnershipId);
      if (!id) return map;
      const row = map.get(id) ?? { id, sales: 0, commission: 0 };
      row.sales += 1; row.commission += sale.commissionAmount || 0;
      return map.set(id, row);
    }, new Map<string, { id: string; sales: number; commission: number }>())
    .values()].sort((a, b) => b.sales - a.sales || b.commission - a.commission).slice(0, 3);
  const recentSales = [...sideSales].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "")).slice(0, 3);
  const presentStatuses = Object.keys(status).filter((key) =>
    sideRows.some((p) => p.status === key),
  );
  const partnershipRows = sideRows
    .filter((p) => filter === "Tümü" || status[p.status] === filter)
    .sort(
      (a, b) =>
        Number(b.status === "active") - Number(a.status === "active") ||
        byRecency(a, b),
    );
  function goTab(label: string) {
    setTab(label);
    setFilter("Tümü");
    router.setParams({
      tab:
        label === "Talepler"
          ? "requests"
          : label === "Ortaklıklarım"
            ? "active"
            : label === "Bağlantılar"
            ? "links"
            : label === "Kazançlar"
              ? "earnings"
              : "discover",
    });
  }
  // "Bağlantılar" yalnız ortak tarafında anlamlı (satıcının ilan-yönetimi modunda gizli).
  const hubTabs = ownerMode ? ["Keşfet", "Talepler", "Ortaklıklarım", "Kazançlar"] : ["Keşfet", "Talepler", "Ortaklıklarım", "Bağlantılar", "Kazançlar"];
  // PAYLAŞIM BAĞLANTILARI: tıklanma sayısı yalnız bu sekmede, yalnız kendi aktif ortaklıkların için okunur.
  const linkRows = my.filter((p) => p.status === "active");
  const linkIdsKey = linkRows.map((p) => p.id).sort().join(",");
  const [linkClicks, setLinkClicks] = useState<Record<string, number>>({});
  useEffect(() => {
    if (tab !== "Bağlantılar" || !linkIdsKey) return;
    let alive = true;
    void loadClickCounts(linkIdsKey.split(",")).then((counts) => { if (alive) setLinkClicks(counts); }).catch(() => undefined);
    return () => { alive = false; };
  }, [tab, linkIdsKey]);
  async function copyLink(url: string) {
    try {
      await Clipboard.setStringAsync(url);
      showToast("Bağlantı kopyalandı.");
    } catch {
      showToast("Kopyalanamadı. Bağlantıyı uzun basarak seç.");
    }
  }
  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await store.refreshUserData();
    } catch {
      /* liste eldeki haliyle kalır; hata kartı gerekirse aşağıda gösterilir */
    } finally {
      setRetry((v) => v + 1);
      setRefreshing(false);
    }
  }
  // Uygulamada bu ekranın ayrı bir başlık satırı YOK: logo satırı başlıktır, "Nasıl çalışır?" simgesi de
  // o satırın sağındadır (eskiden üstte "Ortak Satış" yazılı ikinci bir satır daha vardı — fazlalık).
  const brandHeader = isMobileApp && !ownerMode;
  const helpButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Nasıl Çalışır?"
      hitSlop={6}
      onPress={() => router.push("/nasil-calisir")}
      style={{
        width: 44,
        height: 44,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name="help-circle-outline" size={26} color={mobile.teal} />
    </Pressable>
  );
  return (
    <Screen
      headerShown={!isMobileApp}
      footer={isMobileApp ? undefined : <WebFooter />}
      refreshControl={
        desktop ? undefined : (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={mobile.teal}
            colors={[mobile.teal]}
          />
        )
      }
      title={
        brandHeader
          ? ""
          : ownerMode
            ? "Ortaklık Yönetimi"
            : desktop
              ? tab === "Keşfet"
                ? "Ortaklık fırsatları"
                : tab === "Talepler"
                  ? "Ortaklık talepleri"
                  : tab === "Kazançlar"
                    ? "Kazançlarım"
                    : tab === "Bağlantılar"
                      ? "Paylaşım bağlantılarım"
                      : "Ortaklıklarım"
              : "Ortaklık fırsatları"
      }
      back={ownerMode}
      right={helpButton}
    >
      <TrustEntry />
      {brandHeader && (
        <View
          style={{ flexDirection: "row", alignItems: "center", paddingTop: 6 }}
        >
          <View style={{ width: 44 }} />
          <View style={{ flex: 1, alignItems: "center" }}>
            <MobileBrand size={30} />
          </View>
          {helpButton}
        </View>
      )}
      {desktop ? (
        <View
          accessibilityRole="tablist"
          style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}
        >
          {hubTabs.map((label) => (
            <Pressable
              key={label}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === label }}
              onPress={() => goTab(label)}
              style={{
                minHeight: 38,
                justifyContent: "center",
                paddingHorizontal: 15,
                borderRadius: 9,
                borderWidth: 1,
                borderColor: tab === label ? mobile.teal : mobile.line,
                    backgroundColor: tab === label ? mobile.tealSoft : "white",
              }}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: tab === label ? "800" : "600",
                  color: tab === label ? mobile.darkTeal : mobile.muted,
                }}
              >
                {label === "Keşfet"
                  ? "Fırsatları keşfet"
                  : label === "Bağlantılar"
                    ? "Bağlantılarım"
                  : label === "Kazançlar"
                    ? "Kazançlarım"
                    : ownerMode && label === "Ortaklıklarım"
                      ? "Ortaklarım"
                      : label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <>
          <HorizontalScroll
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingVertical: 12 }}
          >
            {hubTabs.map(
              (label) => (
                <MobileChip
                  key={label}
                  label={
                    ownerMode && label === "Ortaklıklarım"
                      ? "Ortaklarım"
                      : label === "Talepler" && pendingIncoming
                        ? `Talepler (${pendingIncoming})` // karar bekleyen gelen başvuru sayısı
                        : label
                  }
                  selected={tab === label}
                  onPress={() => goTab(label)}
                />
              ),
            )}
          </HorizontalScroll>
        </>
      )}
      {!!error && (
        <MobileCard>
          <Text accessibilityRole="alert" style={ms.error}>
            {error}
          </Text>
          <MobileButton secondary onPress={() => setRetry((v) => v + 1)}>
            Yenile
          </MobileButton>
        </MobileCard>
      )}
      {tab === "Keşfet" && (
        <>
          {isMobileApp && (
            <Text
              accessibilityRole="header" {...headingLevel(2)}
              style={{
                color: mobile.ink,
                fontSize: 25,
                fontWeight: "800",
                marginBottom: 8,
              }}
            >
              Ortak Satış Fırsatları
            </Text>
          )}
          {!desktop && (
            <Text style={[ms.muted, { marginBottom: 14 }]}>
              Ortaklığa açık ilanları keşfet, satıcılara yardımcı ol, satış
              gerçekleşince anlaşmana göre komisyon kazan.
            </Text>
          )}
          {/* Satıcıların gönderdiği davetler: başlığın altında, aramanın üstünde (yoksa hiçbir şey çizmez). */}
          <PartnerInvitesPanel only="received" style={{ marginBottom: 12 }} />
          <View style={[ms.row, desktop && { gap: 10 }]}>
            {desktop ? (
              <View
                style={{
                  flex: 1,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 9,
                  borderWidth: 1,
                  borderColor: mobile.line,
                  borderRadius: 10,
                  paddingHorizontal: 14,
                  backgroundColor: "white",
                }}
              >
                <Icon name="magnify" size={20} color={mobile.muted} />
                <TextInput
                  accessibilityLabel="Ortaklık ilanlarında ara"
                  placeholder="Ürün, kategori veya şehir ara"
                  value={query}
                  onChangeText={setQuery}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    height: 44,
                    fontSize: 14,
                    color: mobile.ink,
                  }}
                />
              </View>
            ) : (
              <MobileField
                placeholder="Ortaklığa açık ilanlarda ara…"
                value={query}
                onChange={setQuery}
              />
            )}
            <MobileButton
              secondary
              icon="filter-variant"
              onPress={() => setFilterOpen(true)}
            >
              Filtrele
            </MobileButton>
          </View>
          {desktop ? (
            <View
              testID="partnership-web-categories"
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap: 7,
                paddingVertical: 12,
              }}
            >
              {[
                { label: "Tümü", match: "" },
                ...mobileCategories.filter((c) => c.match !== "all"),
              ].map((c) => (
                <Pressable
                  key={c.match || "all"}
                  accessibilityRole="button"
                  accessibilityLabel={`Ortaklık kategorisi: ${c.label}`}
                  accessibilityState={{
                    selected: category === (c.match || "Tümü"),
                  }}
                  onPress={() => {
                    setCategory(c.match || "Tümü");
                    setSelectedTrail(null);
                  }}
                  style={{
                    paddingHorizontal: 12,
                    minHeight: 36,
                    justifyContent: "center",
                    borderRadius: 9,
                    borderWidth: 1,
                    borderColor:
                      category === (c.match || "Tümü")
                        ? mobile.teal
                        : mobile.line,
                    backgroundColor:
                      category === (c.match || "Tümü") ? mobile.tealSoft : "white",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight:
                        category === (c.match || "Tümü") ? "800" : "600",
                      color:
                        category === (c.match || "Tümü")
                          ? mobile.darkTeal
                          : mobile.ink,
                    }}
                  >
                    {c.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <>
              <HorizontalScroll
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8, paddingVertical: 15 }}
              >
                {[
                  { label: "Tümü", match: "", tile: 15 },
                  ...mobileCategories.filter((c) => c.match !== "all"),
                ].map((c) => (
                  <Pressable
                    key={c.match || "all"}
                    accessibilityRole="button"
                    accessibilityLabel={`Ortaklık kategorisi: ${c.label}`}
                    accessibilityState={{
                      selected: category === (c.match || "Tümü"),
                    }}
                    onPress={() => {
                      setCategory(c.match || "Tümü");
                      setSelectedTrail(null);
                    }}
                    style={{ alignItems: "center", gap: 6, width: 72 }}
                  >
                    <View
                      style={{
                        backgroundColor:
                          category === (c.match || "Tümü")
                        ? mobile.tealSoft
                            : "#F0F4F8",
                        borderWidth: 1,
                        borderColor:
                          category === (c.match || "Tümü")
                            ? mobile.teal
                            : mobile.line,
                        borderRadius: 15,
                        width: 60,
                        height: 50,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <CategoryArtwork tile={c.tile} size={36} />
                    </View>
                    <Text
                      numberOfLines={2}
                      style={{
                        fontSize: 10,
                        color: mobile.ink,
                        textAlign: "center",
                      }}
                    >
                      {c.label}
                    </Text>
                  </Pressable>
                ))}
              </HorizontalScroll>
            </>
          )}
          <HorizontalScroll
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 7, paddingBottom: 14 }}
          >
            {["Önerilen", "Yüksek Komisyon", "En Yeni", "Popüler"].map(
              (label) => (
                <MobileChip
                  key={label}
                  label={label}
                  selected={sort === label}
                  onPress={() => setSort(label)}
                />
              ),
            )}
          </HorizontalScroll>
          {/* EN ÇOK KAZANDIRANLAR: komisyona göre sıralıyken dönem seçilir — bugünün / haftanın / ayın fırsatları. */}
          {sort === "Yüksek Komisyon" && (
            <View style={[ms.row, { flexWrap: "wrap", marginBottom: 12 }]}>
              <Text style={ms.muted}>En çok kazandıran:</Text>
              {["Tümü", "Bugün", "Bu hafta", "Bu ay"].map((label) => (
                <MobileChip key={label} label={label} selected={period === label} onPress={() => setPeriod(label)} />
              ))}
            </View>
          )}
          {/* Tanıtım kartı yalnız HENÜZ ortaklığı olmayana: ortak olan kullanıcıda her açılışta ilanları aşağı itiyordu. */}
          {isMobileApp && my.length === 0 && (
            <MobileCard
              style={{
          backgroundColor: mobile.tealSoft,
          borderColor: mobile.line,
                ...(desktop
                  ? {
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: 20,
                    }
                  : {}),
              }}
            >
              <View style={[ms.row, desktop && { flex: 1 }]}>
                <Icon name="bullhorn-outline" size={45} color={mobile.teal} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={ms.section}>Ortak Ol, Kazan!</Text>
                  <Text style={ms.muted}>
                    Beğendiğin ilanlara ortak ol, alıcı yönlendir; satış
                    gerçekleşince komisyon kazan.
                  </Text>
                </View>
              </View>
              <MobileButton
                secondary
                onPress={() => router.push("/nasil-calisir")}
              >
                Nasıl Çalışır?
              </MobileButton>
            </MobileCard>
          )}
          <View
            style={[
              ms.row,
              { justifyContent: "space-between", marginVertical: 14 },
            ]}
          >
            <Text
              accessibilityRole={!isMobileApp ? undefined : "header"}
              style={ms.section}
            >
              {!isMobileApp ? "İlanlar" : "Ortaklık Fırsatları"}
            </Text>
            <Text accessibilityLiveRegion="polite" style={ms.muted}>
              {loading ? "Yükleniyor…" : `${rows.length} / ${total} ilan`}
            </Text>
          </View>
          {loading && (
            <View
              accessibilityRole="progressbar"
              accessibilityLabel="Ortaklık fırsatları yükleniyor"
              style={{
                flexDirection: "row",
                gap: desktop ? 14 : 10,
                marginBottom: 12,
              }}
            >
              {/* Kart ızgarasıyla aynı ölçü: masaüstünde 2 dev gri blok (her biri ~600px) çıkıyordu. */}
              {Array.from({ length: listingGrid.columns }, (_, i) => (
                <View
                  key={i}
                  style={{
                    width: listingGrid.cardWidth,
                    height: 220,
                    borderRadius: 12,
                    backgroundColor: colors.neutralSoft,
                  }}
                />
              ))}
            </View>
          )}
          <View
            testID="partnership-results-grid"
            onLayout={(e) =>
              setGridWidth(Math.floor(e.nativeEvent.layout.width))
            }
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: desktop ? 14 : 10,
              alignItems: "flex-start",
            }}
          >
            {rows.map((l) => (
              <PartnershipListingCard
                key={l.id}
                listing={l}
                desktop={desktop}
                width={listingGrid.cardWidth}
              />
            ))}
          </View>
          {!loading && !error && !rows.length && (
            <MobileCard>
              <Text style={ms.section}>Bu filtrelerde ilan bulunamadı</Text>
              <Text style={ms.muted}>
                Fiyat, kategori veya konum seçimini değiştirerek yeniden ara.
              </Text>
              <MobileButton
                secondary
                onPress={() => {
                  setQuery("");
                  setFilters(emptyMobileFilters());
                  setCategory("Tümü");
                  setSelectedTrail(null);
                }}
              >
                Filtreleri Temizle
              </MobileButton>
            </MobileCard>
          )}
          {!!moreError && (
            <MobileCard>
              <Text accessibilityRole="alert" style={ms.error}>
                {moreError}
              </Text>
            </MobileCard>
          )}
          {rows.length < total && !loading && (
            <MobileButton
              secondary
              disabled={moreBusy}
              onPress={() => void more()}
            >
              {moreBusy
                ? "İlanlar yükleniyor…"
                : moreError
                  ? "Diğer İlanları Yeniden Yükle"
                  : "Diğer İlanları Göster"}
            </MobileButton>
          )}
          <Modal
            statusBarTranslucent
            navigationBarTranslucent
            visible={filterOpen}
            animationType="slide"
            onRequestClose={() => setFilterOpen(false)}
          >
            <MobileFilter
              lockOpen
              initial={{ ...filters, open: true }}
              trail={criteria().trail}
              source={rows}
              query={search}
              onClose={() => setFilterOpen(false)}
              onApply={(f, path) => {
                setFilters({ ...f, open: true });
                setSelectedTrail(path);
                setCategory(path[0]?.label || "Tümü");
                setFilterOpen(false);
              }}
            />
          </Modal>
        </>
      )}
      {tab === "Talepler" && (
        <>
          {/* Gelen / giden ortaklık davetleri — davet yoksa hiçbir şey çizmez. */}
          <PartnerInvitesPanel style={{ marginBottom: 12 }} />
          <View style={ms.row}>
            {["Gelen", "Gönderdiğim"].map((label) => {
              // Sayaç = karar bekleyen başvuru (eskiden aktif ortaklıklar da sayılıyordu).
              const waiting = label === "Gelen" ? pendingIncoming : pendingSent;
              return (
                <MobileChip
                  key={label}
                  label={waiting ? `${label} (${waiting})` : label}
                  selected={requestTab === label}
                  onPress={() => setRequestTab(label)}
                />
              );
            })}
          </View>
          <Text style={[ms.muted, { marginVertical: 10 }]}>
            {requestTab === "Gelen"
              ? "İlanlarına gelen ortaklık başvuruları. Onayladığın başvuru Ortaklıklarım sekmesine geçer."
              : "Gönderdiğin ortaklık başvuruları. Satıcı onaylayınca Ortaklıklarım sekmesinde görünür."}
          </Text>
          {requestRows.map((p) => {
            const l = listings.get(p.listingId),
              incomingRow = requestTab === "Gelen",
              person = store.findUser(
                incomingRow ? p.partnerId : l?.ownerId || "",
              ),
              commission = l ? potentialCommission(l, p) : null,
              // Ortağın komisyon önerisi: yalnız bekleyen başvuruda ve ilan komisyonundan yüksekse.
              proposal = l ? partnershipProposal(l, p) : null,
              proposalLabel = l && proposal ? commissionValueLabel(proposal.type, proposal.value, l.currency) : "",
              listingRateLabel = l ? commissionValueLabel(p.agreedCommissionType ?? l.commissionType, p.agreedCommissionValue ?? l.commissionValue, l.currency) : "";
            return (
              <MobileCard key={p.id}>
                <View style={ms.row}>
                  <SafeRemoteImage
                    uri={l?.imageUrl || l?.image}
                    style={{ width: 56, height: 56, borderRadius: 9 }}
                  />
                  <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <Text numberOfLines={2} style={ms.section}>
                      {l ? displayListingTitle(l.title) : "İlan"}
                    </Text>
                    <Text numberOfLines={1} style={ms.muted}>
                      {incomingRow ? "Başvuran" : "Satıcı"}:{" "}
                      {person?.name || "Kullanıcı"} ·{" "}
                      {new Date(p.createdAt).toLocaleDateString("tr-TR")}
                    </Text>
                  </View>
                  <Text
                    style={{
                      color: statusColor[p.status] || mobile.muted,
                      fontSize: 12,
                      fontWeight: "700",
                      alignSelf: "flex-start",
                    }}
                  >
                    {status[p.status]}
                  </Text>
                </View>
                {l && commission !== null && (
                  <Text style={ms.muted}>
                    {incomingRow
                      ? "Satışta ödeyeceğin komisyon"
                      : "Onaylanırsa satışta kazancın"}
                    :{" "}
                    <Text style={{ color: mobile.darkTeal, fontWeight: "800" }}>
                      {moneyIn(commission, l.currency)}
                    </Text>
                  </Text>
                )}
                {!!proposal && (
                  <View style={{ backgroundColor: mobile.tealSoft, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 8, gap: 2 }}>
                    <Text style={{ color: mobile.darkTeal, fontSize: 13, fontWeight: "800" }}>
                      {incomingRow ? "Ortağın önerisi" : "Komisyon önerin"}: {proposalLabel}
                    </Text>
                    <Text style={ms.muted}>
                      {incomingRow
                        ? `İlandaki komisyon ${listingRateLabel}. Öneriyle kabul edersen bu oran ortağa özel olarak kaydedilir.`
                        : `İlandaki komisyon ${listingRateLabel}. Satıcı öneriyle kabul ederse sana özel oran olur; etmezse ilandaki komisyon geçerlidir.`}
                    </Text>
                  </View>
                )}
                {!!p.note && (
                  <Text numberOfLines={6} style={ms.muted}>
                    “{p.note}”
                  </Text>
                )}
                {incomingRow && p.status === "pending" && (
                  <View style={ms.row}>
                    <MobileButton
                      secondary
                      icon="account-outline"
                      style={{ flex: 1 }}
                      onPress={() =>
                        router.push(`/store/${p.partnerId}` as never)
                      }
                    >
                      Profili Gör
                    </MobileButton>
                    <MobileButton
                      secondary
                      icon="chat-outline"
                      style={{ flex: 1 }}
                      onPress={() => message(l, p.partnerId)}
                    >
                      Başvurana Yaz
                    </MobileButton>
                  </View>
                )}
                {incomingRow && p.status === "pending" ? (
                  <>
                    {/* Öneri ilan oranından yüksekse iki ayrı kabul yolu; öneri yoksa tek "Kabul Et". */}
                    {!!proposal && (
                      <MobileButton
                        disabled={!!busy}
                        onPress={() => void decide(p, true, true)}
                      >
                        {busy === p.id ? "Kaydediliyor…" : `Öneriyle Kabul Et (${proposalLabel})`}
                      </MobileButton>
                    )}
                    <View style={ms.row}>
                      <MobileButton
                        secondary
                        disabled={!!busy}
                        style={{ flex: 1 }}
                        onPress={() =>
                          Alert.alert(
                            "Talebi Reddet",
                            "Ortaklık talebi reddedilsin mi?",
                            [
                              { text: "Vazgeç", style: "cancel" },
                              {
                                text: "Reddet",
                                style: "destructive",
                                onPress: () => void decide(p, false),
                              },
                            ],
                          )
                        }
                      >
                        Reddet
                      </MobileButton>
                      <MobileButton
                        secondary={!!proposal}
                        disabled={!!busy}
                        style={{ flex: proposal ? 2 : 1 }}
                        onPress={() => void decide(p, true)}
                      >
                        {busy === p.id ? "Kaydediliyor…" : proposal ? `İlan Oranıyla Kabul Et (${listingRateLabel})` : "Kabul Et"}
                      </MobileButton>
                    </View>
                  </>
                ) : (
                  <>
                    <View style={ms.row}>
                      {!incomingRow && p.status === "pending" && l && (
                        <MobileButton
                          secondary
                          icon="chat-outline"
                          style={{ flex: 1 }}
                          onPress={() => message(l, l.ownerId)}
                        >
                          Satıcıya Yaz
                        </MobileButton>
                      )}
                      <MobileButton
                        secondary
                        style={{ flex: 1 }}
                        onPress={() =>
                          router.push(`/partnership/${p.id}` as never)
                        }
                      >
                        Detayı Gör
                      </MobileButton>
                    </View>
                    {!incomingRow && p.status === "pending" && (
                      <MobileButton
                        secondary
                        icon="undo-variant"
                        disabled={!!busy}
                        onPress={() => withdraw(p)}
                      >
                        {busy === p.id ? "Kaydediliyor…" : "Başvuruyu Geri Çek"}
                      </MobileButton>
                    )}
                  </>
                )}
              </MobileCard>
            );
          })}
          {!requestRows.length &&
            (requestTab === "Gelen" ? (
              <MobileCard>
                <Text style={ms.section}>Bekleyen başvuru yok</Text>
                <Text style={ms.muted}>
                  {ownIds.size
                    ? "İlanlarına ortak olmak isteyenlerin başvuruları burada görünür; yeni başvuruda bildirim alırsın."
                    : "Ortaklığa açık bir ilan verdiğinde, ortak olmak isteyenlerin başvuruları burada görünür."}
                </Text>
                {!ownIds.size && (
                  <MobileButton
                    secondary
                    icon="plus"
                    onPress={() => router.push("/create" as never)}
                  >
                    İlan Ver
                  </MobileButton>
                )}
              </MobileCard>
            ) : (
              <MobileCard>
                <Text style={ms.section}>Bekleyen başvurun yok</Text>
                <Text style={ms.muted}>
                  Ortaklığa açık bir ilan seçip başvur. Onaylanan başvuruların
                  Ortaklıklarım sekmesinde görünür.
                </Text>
                <MobileButton secondary onPress={() => goTab("Keşfet")}>
                  Fırsatları Keşfet
                </MobileButton>
              </MobileCard>
            ))}
        </>
      )}
      {tab === "Ortaklıklarım" && (
        <>
          {!ownerMode && ownerSideAll.length > 0 && (
            <View style={[ms.row, { marginBottom: 10 }]}>
              <MobileChip
                label={`Ortak Olduklarım (${partnerSideAll.length})`}
                selected={!asOwner}
                onPress={() => {
                  setSide("partner");
                  setFilter("Tümü");
                }}
              />
              <MobileChip
                label={`İlanlarımın Ortakları (${ownerSideAll.length})`}
                selected={asOwner}
                onPress={() => {
                  setSide("owner");
                  setFilter("Tümü");
                }}
              />
            </View>
          )}
          {/* ÖZET ŞERİDİ — dört eşit sütun; sayılar bu hesabın gerçek kayıtlarından. */}
          {/* 2×2 (dört dar sütunda tutar "₺2.6…" diye kesiliyordu). */}
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              backgroundColor: "white",
              borderWidth: 1,
              borderColor: mobile.line,
              borderRadius: 13,
              marginBottom: 10,
              overflow: "hidden",
            }}
          >
            {(
              [
                [String(history.ongoing), asOwner ? "Aktif ortak" : "Aktif ortaklık"],
                [String(asOwner ? pendingIncoming : pendingSent), "Bekleyen başvuru"],
                [String(sideSales.length), asOwner ? "Ortak satışı" : "Satışım"],
                [commissionLabel, asOwner ? "Bekleyen komisyon" : "Ödenen komisyon"],
              ] as [string, string][]
            ).map(([value, label], index) => (
              <View
                key={label}
                accessibilityLabel={`${label}: ${value}`}
                style={{ width: twoCol ? "25%" : "50%", gap: 2, paddingHorizontal: 14, paddingVertical: 10, borderLeftWidth: twoCol ? (index ? 1 : 0) : index % 2 ? 1 : 0, borderTopWidth: !twoCol && index > 1 ? 1 : 0, borderColor: mobile.line }}
              >
                <Text numberOfLines={1} style={{ color: mobile.muted, fontSize: 12, fontWeight: "600" }}>
                  {label}
                </Text>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: mobile.ink, fontSize: 18, fontWeight: "800" }}>
                  {value}
                </Text>
              </View>
            ))}
          </View>
          {history.total > 0 && (
            <Text style={[ms.muted, { marginBottom: 10 }]}>
              {/* Yalnız sıfırdan büyük sayaçlar ("0 ret · 0 sona eren" gürültüsü yok). */}
              {[
                `${history.total} başvuru`,
                history.accepted ? `${history.accepted} kabul` : "",
                history.rejected ? `${history.rejected} ret` : "",
                history.withSale ? `${history.withSale} satışla sonuçlandı` : "",
                history.cancelled ? `${history.cancelled} sona erdi` : "",
              ].filter(Boolean).join(" · ")}
            </Text>
          )}
          {asOwner && history.ongoing > 0 && (
            <MobileCard>
              <Text style={ms.section}>Ortaklarına Duyuru Gönder</Text>
              <Text style={ms.muted}>
                Aktif ortaklarının hepsine tek seferde mesaj gönder (örn. fiyat güncellemesi, stok bilgisi, komisyon artışı). Mesaj her ortağın sohbetine düşer.
              </Text>
              {announceOpen ? (
                <>
                  <MobileField value={announceText} onChange={setAnnounceText} multiline maxLength={600} placeholder="Duyuru metnini yaz…" />
                  <View style={ms.row}>
                    <MobileButton secondary style={{ flex: 1 }} onPress={() => setAnnounceOpen(false)}>
                      Vazgeç
                    </MobileButton>
                    <MobileButton
                      style={{ flex: 1 }}
                      onPress={() =>
                        Alert.alert("Duyuru Gönder", "Mesaj aktif ortaklarının hepsine gönderilsin mi?", [
                          { text: "Vazgeç", style: "cancel" },
                          { text: "Gönder", onPress: sendAnnouncement },
                        ])
                      }
                    >
                      Gönder
                    </MobileButton>
                  </View>
                </>
              ) : (
                <MobileButton secondary icon="bullhorn-outline" onPress={() => setAnnounceOpen(true)}>
                  Duyuru Yaz
                </MobileButton>
              )}
            </MobileCard>
          )}
          {asOwner && topPartners.length > 0 && (
            <MobileCard>
              <Text style={ms.section}>En Başarılı Ortakların</Text>
              {topPartners.map((row, index) => (
                <Pressable
                  key={row.id}
                  accessibilityRole="link"
                  onPress={() => router.push(`/ortak/${row.id}` as never)}
                  style={[ms.row, { justifyContent: "space-between" }]}
                >
                  <Text numberOfLines={1} style={{ flex: 1, color: mobile.ink, fontSize: 13, fontWeight: "700" }}>
                    {index + 1}. {store.findUser(row.id)?.name || "Ortak"}
                  </Text>
                  <Text style={ms.muted}>
                    {row.sales} satış · {moneyIn(row.commission, "TRY")}
                  </Text>
                </Pressable>
              ))}
            </MobileCard>
          )}
          {recentSales.length > 0 && (
            <MobileCard>
              <Text style={ms.section}>Son Satışlar</Text>
              {recentSales.map((sale) => {
                const saleListing = listings.get(sale.listingId);
                return (
                  <View key={sale.id} style={[ms.row, { justifyContent: "space-between", alignItems: "flex-start" }]}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ color: mobile.ink, fontSize: 13, fontWeight: "700" }}>
                        {saleListing ? displayListingTitle(saleListing.title) : "İlan"}
                      </Text>
                      <Text style={ms.muted}>
                        {sale.createdAt ? new Date(sale.createdAt).toLocaleDateString("tr-TR") : ""} · komisyon {moneyIn(sale.commissionAmount || 0, saleListing?.currency || "TRY")}
                      </Text>
                    </View>
                    {(() => {
                      const tone = sale.status === "paid" ? { fg: "#0F7A3D", bg: "#E7F6EC" } : sale.status === "disputed" ? { fg: "#B42318", bg: "#FDECEA" } : sale.status === "seller_paid" ? { fg: "#1D4ED8", bg: "#E8EFFE" } : { fg: "#B54708", bg: "#FEF3E2" };
                      return (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: tone.bg, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
                          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tone.fg }} />
                          <Text style={{ color: tone.fg, fontSize: 11, fontWeight: "800" }}>{saleStatusLabels[sale.status]}</Text>
                        </View>
                      );
                    })()}
                  </View>
                );
              })}
            </MobileCard>
          )}
          {/* Durum çipleri yalnız listede GERÇEKTEN bulunan durumlar için ve sayılarıyla; eskiden yedi çip iki
              satır kaplıyor, çoğu boş listeye götürüyordu. Tek durum varsa çip satırı hiç çizilmez. */}
          {presentStatuses.length > 1 && (
            <HorizontalScroll
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 7, paddingBottom: 12 }}
            >
              {["Tümü", ...presentStatuses.map((key) => status[key])].map(
                (label) => (
                  <MobileChip
                    key={label}
                    label={
                      label === "Tümü"
                        ? `Tümü (${sideRows.length})`
                        : `${label} (${sideRows.filter((p) => status[p.status] === label).length})`
                    }
                    selected={filter === label}
                    onPress={() => setFilter(label)}
                  />
                ),
              )}
            </HorizontalScroll>
          )}
          {twoCol ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 }}>{partnershipRows.map(pCard)}</View>
          ) : (
            partnershipRows.map(pCard)
          )}
          {!partnershipRows.length &&
            (asOwner ? (
              <MobileCard>
                <Text style={ms.section}>Henüz ortağın yok</Text>
                <Text style={ms.muted}>
                  İlanına ortak olan kişiler burada görünür. Bekleyen
                  başvuruları Talepler sekmesinden onaylayabilirsin.
                </Text>
                {pendingIncoming > 0 && (
                  <MobileButton secondary onPress={() => goTab("Talepler")}>
                    {`Bekleyen ${pendingIncoming} Başvuruyu Gör`}
                  </MobileButton>
                )}
              </MobileCard>
            ) : (
              <MobileCard>
                <Text style={ms.section}>Henüz ortaklığın yok</Text>
                <Text style={ms.muted}>
                  Ortaklığa açık bir ilan seç ve başvur. Onaylanınca ilan
                  burada görünür; ilanı kendi çevrende tanıtırsın, satış
                  gerçekleşince satıcıyla anlaştığın komisyonu kazanırsın.
                </Text>
                {pendingSent > 0 && (
                  <Text style={[ms.muted, { color: colors.goldInk }]}>
                    {pendingSent} başvurun satıcı onayı bekliyor.
                  </Text>
                )}
                <MobileButton onPress={() => goTab("Keşfet")}>
                  Fırsatları Keşfet
                </MobileButton>
                {pendingSent > 0 && (
                  <MobileButton
                    secondary
                    onPress={() => {
                      // ?tab=pending → "Talepler › Gönderdiğim" (bkz. yukarıdaki params.tab etkisi)
                      setFilter("Tümü");
                      router.setParams({ tab: "pending" });
                    }}
                  >
                    Başvurularımı Gör
                  </MobileButton>
                )}
              </MobileCard>
            ))}
          {ownerMode && (
            <MobileButton
              secondary
              onPress={() =>
                router.push(
                  `/listing-edit/${params.listingId}?section=partnership` as never,
                )
              }
            >
              Komisyon ve Ortaklık Ayarları
            </MobileButton>
          )}
        </>
      )}
      {tab === "Bağlantılar" && (() => {
        const vitrinUrl = `https://www.ortaksat.com/ortak/${store.currentUser.id}`;
        const linkAction = (icon: React.ComponentProps<typeof Icon>["name"], label: string, onPress: () => void) => (
          <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? "#EEF3FB" : "#FFFFFF", borderColor: mobile.line, borderRadius: 9, borderWidth: 1, flexDirection: "row", gap: 5, minHeight: isMobileApp ? 38 : 34, paddingHorizontal: 10 })}>
            <Icon name={icon} size={15} color={mobile.teal} />
            <Text style={{ color: mobile.ink, fontSize: 12.5, fontWeight: "700" }}>{label}</Text>
          </Pressable>
        );
        return (
          <View style={{ gap: 12 }}>
            {/* VİTRİN: önerdiği tüm ilanlar tek sayfada — en çok paylaşılacak bağlantı. */}
            <View style={{ backgroundColor: "#FFFFFF", borderColor: mobile.line, borderRadius: 13, borderWidth: 1, gap: 10, padding: 14 }}>
              <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
                <View style={{ alignItems: "center", backgroundColor: mobile.tealSoft, borderRadius: 10, height: 38, justifyContent: "center", width: 38 }}>
                  <Icon name="storefront-outline" size={20} color={mobile.teal} />
                </View>
                <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                  <Text style={{ color: mobile.ink, fontSize: 14, fontWeight: "800" }}>Vitrin bağlantın</Text>
                  <Text numberOfLines={1} style={{ color: mobile.muted, fontSize: 12 }}>{vitrinUrl.replace("https://www.", "")}</Text>
                </View>
              </View>
              <Text style={{ color: mobile.muted, fontSize: 12, lineHeight: 17 }}>Önerdiğin tüm ilanlar tek sayfada. Biyografine ya da gruplarına bu bağlantıyı koy.</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {linkAction("content-copy", "Kopyala", () => void copyLink(vitrinUrl))}
                {linkAction("share-variant-outline", "Paylaş", () => void shareOrCopy({ title: "OrtakSat vitrinim", url: vitrinUrl }).then((r) => { if (r === "copied") showToast("Bağlantı kopyalandı."); }))}
                {linkAction("open-in-new", "Aç", () => router.push(`/ortak/${store.currentUser.id}` as never))}
              </View>
            </View>
            <Text style={{ color: mobile.ink, fontSize: 14, fontWeight: "800" }}>İlan bağlantıların <Text style={{ color: mobile.muted, fontWeight: "600" }}>· {linkRows.length}</Text></Text>
            {linkRows.length === 0 ? (
              <MobileCard>
                <Text style={ms.section}>Henüz paylaşacağın ilan yok</Text>
                <Text style={ms.muted}>Bir ilana ortak olduğunda, o ilanın paylaşım bağlantısı burada görünür.</Text>
                <MobileButton onPress={() => goTab("Keşfet")}>Fırsatları keşfet</MobileButton>
              </MobileCard>
            ) : (
              <View style={{ backgroundColor: "#FFFFFF", borderColor: mobile.line, borderRadius: 13, borderWidth: 1, overflow: "hidden" }}>
                {linkRows.map((p, i) => {
                  const l = listings.get(p.listingId);
                  if (!l) return null;
                  const url = `https://www.ortaksat.com/ilan/${l.id}`;
                  const clicks = linkClicks[p.id] ?? 0;
                  const leads = store.leads.filter((ld) => ld.partnershipId === p.id).length;
                  return (
                    <View key={p.id} style={{ borderColor: mobile.line, borderTopWidth: i ? 1 : 0, gap: 9, padding: 12 }}>
                      <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
                        <SafeRemoteImage uri={l.imageUrl || l.image} style={{ borderRadius: 8, height: 44, width: 44 }} />
                        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                          <Text numberOfLines={1} style={{ color: mobile.ink, fontSize: 13.5, fontWeight: "700" }}>{displayListingTitle(l.title)}</Text>
                          <Text numberOfLines={1} style={{ color: mobile.muted, fontSize: 12 }}>{url.replace("https://www.", "")}</Text>
                        </View>
                        <View style={{ alignItems: "flex-end" }}>
                          <Text style={{ color: mobile.ink, fontSize: 15, fontWeight: "800" }}>{clicks}</Text>
                          <Text style={{ color: mobile.muted, fontSize: 11 }}>tıklanma</Text>
                        </View>
                      </View>
                      <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                        {linkAction("content-copy", "Kopyala", () => void copyLink(url))}
                        {linkAction("share-variant-outline", "Paylaş", () => share(l))}
                        {linkAction("whatsapp", "WhatsApp", () => shareWhatsapp(l))}
                        {leads > 0 ? <Text style={{ color: mobile.muted, fontSize: 12, marginLeft: "auto" }}>{leads} talep getirdi</Text> : null}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
            <Text style={{ color: mobile.muted, fontSize: 11.5, lineHeight: 16 }}>Paylaşımlarına “#Reklam” ve satıcının adı otomatik eklenir (yasal zorunluluk). Tıklanma sayısını yalnız sen görürsün.</Text>
          </View>
        );
      })()}
      {tab === "Kazançlar" && <MobileEarnings />}
      {tab !== "Keşfet" && (
        <View style={{ marginTop: 14 }}>
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: pressed ? "#F6F9FF" : "#FFFFFF", borderWidth: 1, borderColor: mobile.line, borderRadius: 13, padding: 14 })}
            onPress={() =>
              router.push({
                pathname: ownerMode ? "/seller" : "/partner",
                params: {
                  view: "advanced",
                  ...(params.focus ? { focus: params.focus } : {}),
                },
              } as never)
            }
          >
            <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: mobile.tealSoft, alignItems: "center", justifyContent: "center" }}>
              <Icon name="tune-variant" size={20} color={mobile.teal} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: mobile.ink, fontSize: 14, fontWeight: "800" }}>Ayrıntılı yönetim</Text>
              <Text style={ms.muted}>Davetler, satış kaydı, komisyon ödemeleri ve anlaşmalar</Text>
            </View>
            <Icon name="chevron-right" size={20} color={mobile.muted} />
          </Pressable>
        </View>
      )}
    </Screen>
  );
}

// Kart içi simge düğmesi (WhatsApp / mesaj): sıkı düğmeyle aynı yükseklik.
const cardIconButton = { alignItems: "center", backgroundColor: "#F4F8FF", borderColor: "#BBD3FA", borderRadius: 10, borderWidth: 1, height: 38, justifyContent: "center", width: 42 } as const;
