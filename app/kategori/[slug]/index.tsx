import { isMobileApp } from "@/lib/mobile-app";
import { listingInCategoryNode, listingRootNode } from "@/lib/category-match";
import { HorizontalScroll } from "@/components/horizontal-scroll";
import { MobileCatalogue } from "@/components/mobile/catalogue";
import { MaterialCommunityIcons } from "@/components/icons";
import { Link, useLocalSearchParams, useRouter, type Href } from "expo-router";
import Head from "@/components/head";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";

import { Accordion } from "@/components/accordion";
import { colors } from "@/components/colors";
import { CompactFilterPanel, CompactFilterSection, FilterGroup, FilterOptionGrid, FilterToggleRow } from "@/components/compact-filter-panel";
import { JsonLd } from "@/components/json-ld";
import { ListingCard } from "@/components/listing-card";
import { LocationSelector, type LocationValue } from "@/components/location-selector";
import { MarketplaceRetry } from "@/components/marketplace-retry";
import { OptionSheet } from "@/components/option-sheet";
import { RetryNotice } from "@/components/retry-notice";
import { EmptyState } from "@/components/ui";
import { WebContainer } from "@/components/web-container";
import { WebFooter } from "@/components/web-landing";
import { categoryTree as CATEGORY_TREE, getFormSchema, resolveFormKey, AMBIGUOUS_LABELS, type CategoryNode } from "@/lib/category-tree";
import { categoryChipLabel, getCategoryIcon } from "@/lib/categories";
import { CITY_CATEGORY_SLUGS, SEO_CITY_SLUGS, findProvince } from "@/lib/cities";
import { commissionAmount, groupThousands } from "@/lib/format";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useIsWideWeb } from "@/lib/layout";
import { getDistrict, getProvince, matchesLocationFilter } from "@/lib/locations";
import { fetchListingsByCategory, mapListing, type PublicListingCardRow } from "@/lib/supabase-data";
import LISTING_SEED_ROWS from "@/lib/listing-seed.json";
import type { Listing, User } from "@/lib/types";
import { useStore } from "@/lib/use-store";
import { CATALOGUE_TOTAL_CAP, catalogueCountLabel, useCatalogueFill, useServerCatalogue } from "@/lib/web-catalogue";
import { CategorySearchPanel } from "@/components/category-search-panel";
import { CategoryFollowButton } from "@/components/category-follow-button";

function descendantLabels(node: CategoryNode): string[] {
  const out = [node.label];
  for (const c of node.children ?? []) out.push(...descendantLabels(c));
  return out;
}

// Kök→hedef ata zinciri (breadcrumb için). Genişlik-öncelikli: aynı slug birden çok
// düğümde olabilir (sl(label) çakışması) → en SIĞ eşleşme seçilir; böylece üst-seviye
// "Diğer" gibi kategoriler, daha derindeki bir marka yaprağının ("Diğer") gölgesinde kalmaz.
function findTrail(nodes: CategoryNode[], slug: string): CategoryNode[] | undefined {
  let frontier = nodes.map((n) => ({ node: n, trail: [n] as CategoryNode[] }));
  while (frontier.length) {
    const hit = frontier.find((f) => f.node.slug === slug || f.node.key === slug);
    if (hit) return hit.trail;
    const next: Array<{ node: CategoryNode; trail: CategoryNode[] }> = [];
    for (const f of frontier) for (const c of f.node.children ?? []) next.push({ node: c, trail: [...f.trail, c] });
    frontier = next;
  }
  return undefined;
}

const catHref = (slug: string): Href => ({ pathname: "/kategori/[slug]", params: { slug } }) as unknown as Href;
const cityHref = (slug: string, sehir: string): Href => ({ pathname: "/kategori/[slug]/[sehir]", params: { slug, sehir } }) as unknown as Href;

// Sıfat-benzeri ilan-tipi etiketleri EBEVEYNDEN ÖNCE gelir ("Satılık İş Yeri", "Diğer Konut");
// diğer mükerrer etiketler (marka vb.) EBEVEYNDEN SONRA ("Otomobil BMW"). Mükerrer olup olmadığı
// AMBIGUOUS_LABELS'tan gelir (ağaçtan türetilir); bu set yalnız KELİME SIRASINI belirler.
const MODIFIER_LABELS = new Set(["Satılık", "Kiralık", "Devren Satılık", "Devren Kiralık", "Devren", "Kat Karşılığı Satılık", "Diğer"]);

// Statik export: üst + alt kategori hub sayfalarını build'de kendi H1/içeriğiyle
// önceden üret (SEO). Marka/model gibi derin slug'lar [slug] fallback ile çalışır.
export async function generateStaticParams(): Promise<Array<{ slug: string }>> {
  const seen = new Set<string>();
  const out: Array<{ slug: string }> = [];
  const add = (slug: string) => { if (slug && !seen.has(slug)) { seen.add(slug); out.push({ slug }); } };
  // 0-2. seviye: üst + alt + marka/detay hub'ları (ör. cep-telefonu → apple,
  // vasita → otomobil-markaya-gore → bmw). Model seviyesi (3+) fallback ile çalışır.
  for (const top of CATEGORY_TREE) {
    add(top.slug);
    for (const sub of top.children ?? []) {
      add(sub.slug);
      for (const sub2 of sub.children ?? []) add(sub2.slug);
    }
  }
  // Şehir sayfası olan yüksek-talep retail kategorilerinin hub'ını da garanti et.
  for (const slug of CITY_CATEGORY_SLUGS) add(slug);
  return out;
}

const PAGE = 24;

type SortMode = "featured" | "newest" | "priceAsc" | "priceDesc" | "commission";
const SORT_OPTIONS: ReadonlyArray<readonly [SortMode, string]> = [["featured", "Öne çıkanlar"], ["newest", "En yeni"], ["commission", "En çok kazandıran"], ["priceAsc", "Fiyat ↑"], ["priceDesc", "Fiyat ↓"]];
const PRICE_BANDS: ReadonlyArray<readonly [number, number, string]> = [[0, 1000, "0–1.000 ₺"], [1000, 5000, "1.000–5.000 ₺"], [5000, 25000, "5.000–25.000 ₺"], [25000, 100000, "25.000–100.000 ₺"], [100000, Number.MAX_SAFE_INTEGER, "100.000 ₺+"]];
// Dar ekran filtre paneli: iOS odak-zoom'u olmasın diye 16px.
const rangeInputStyle = { backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1, color: colors.ink, flex: 1, fontSize: 16, minHeight: 44, minWidth: 0, paddingHorizontal: 12 } as const;

export default function CategoryLandingScreen() {
  const params = useLocalSearchParams<{ slug?: string }>();
  return isMobileApp ? <MobileCatalogue slug={String(params.slug || "")} /> : <CategoryLandingScreenLegacy />;
}

function CategoryLandingScreenLegacy() {
  const { language } = useLanguage();
  const params = useLocalSearchParams<{ slug: string }>();
  const slug = Array.isArray(params.slug) ? params.slug[0] : params.slug;
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isWideWeb = useIsWideWeb();
  const [introExpanded, setIntroExpanded] = useState(false);
  // Dar ekran: tek kontrol çubuğu (Sırala + Filtrele). Panel/sayfa yalnız dokununca açılır.
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  useEffect(() => { setIntroExpanded(false); setFilterOpen(false); setSortOpen(false); }, [slug]);
  // Hidrasyon güvenliği: SSG'de gerçek genişlik yok → cardWidth sunucu/istemci
  // arasında uyuşmayıp React #418 üretiyordu. Mount'a kadar sabit genişlik kullan
  // (içerik SEO için render edilmeye devam eder), sonra gerçek genişliğe geç.
  const [mountedGate, setMountedGate] = useState(false);
  useEffect(() => { setMountedGate(true); }, []);
  const layoutWidth = mountedGate ? width : 1024;
  const { listings, categoryTree, findUser, marketplaceHasMore, marketplaceLoadFailed, retryMarketplace } = useStore();
  // ÖLÇEK (append-only, mount-sonrası): bellek penceresi DIŞINDA kalan kategori ilanları.
  // Yalnız marketplaceHasMore iken (sunucuda daha çok ilan var) çekilir → küçük katalogda
  // (hepsi yüklü) HİÇ tetiklenmez = sıfır davranış değişimi. SSG/hydration render'ı bellekten
  // (değişmez); mount sonrası server-ilanlar EKLENİR (sonsuz-kaydırma gibi, #418 güvenli).
  const [serverCat, setServerCat] = useState<{ listings: Listing[]; users: User[] }>({ listings: [], users: [] });
  const [visible, setVisible] = useState(PAGE);
  const [sortMode, setSortMode] = useState<SortMode>("featured");
  const [band, setBand] = useState<[number, number] | null>(null);
  const [onlyOpen, setOnlyOpen] = useState(false);
  // Konum filtresi (81 il + ilçe) — keşfetteki LocationSelector'ın aynısı; kategori
  // sayfalarında da il/ilçe daraltması yapılabilsin diye eklendi (eskiden yoktu).
  const [loc, setLoc] = useState<LocationValue>({});
  // Kategoriye özel özellik filtreleri (İlan tipi, Oda, İmar, Tapu…): şemadaki
  // tekli-seçim (select) alanlar filtre çipi olur. Değerler OR'lanır.
  const [attrFilters, setAttrFilters] = useState<Record<string, string[]>>({});
  // Sayısal aralık filtreleri kategoriye göre: emlak → m², vasıta → km/yıl.
  const [numRange, setNumRange] = useState<Record<string, { min: string; max: string }>>({});

  // Server-kategori ilanlarının sahipleri bellekte olmayabilir → merge çözücü.
  const serverUserById = useMemo(() => { const m = new Map<string, User>(); for (const u of serverCat.users) m.set(u.id, u); return m; }, [serverCat.users]);
  const resolveOwner = (ownerId: string) => srv.owners[ownerId] ?? findUser(ownerId) ?? serverUserById.get(ownerId);

  // SSG + client-İLK-render: store BOŞ iken build-zamanı seed'i kullan → kategori ilanları
  // SSG'de BASILIR (masaüstü CLS'i giderir + crawler ilanları statik HTML'de görür = SEO).
  // Store yüklenince canlı veriye geçilir. Hydration-safe: SSG=seed, client-ilk=seed → eşleşir.
  const seedListings = useMemo(() => (LISTING_SEED_ROWS as unknown as PublicListingCardRow[]).map(mapListing), []);

  const trail = useMemo(() => (slug ? findTrail(categoryTree, slug) : undefined), [categoryTree, slug]);
  const node = trail ? trail[trail.length - 1] : undefined;
  const ancestors = trail ? trail.slice(0, -1) : [];

  // Seçili kategorinin form şemasından filtrelenebilir (select) alanları çıkar.
  const filterFields = useMemo(() => {
    if (!trail) return [];
    const schema = getFormSchema(resolveFormKey(trail));
    // Tekli-seçim (≤16 seçenek) + kısa çoklu-seçim (etiketler, enerji, oda tipleri…
    // ≤24 seçenek) facet olur. Uzun listeler (iç/site özellikleri) filtreye taşınmaz.
    return schema.fields.filter((f) => {
      const n = f.options?.length ?? 0;
      if (f.key === "seller") return false;
      // Büyük listeler de facet olur (kaydırılabilir çip alanı); üst sınır 60.
      if (f.type === "select") return n >= 2 && n <= 60;
      if (f.type === "multiselect") return n >= 2 && n <= 60;
      return false;
    });
  }, [trail]);

  // Kategoride bulunan sayısal-aralık alanları. Aynı etiket bir kez.
  const NUM_FILTERS: Array<{ key: string; label: string; suffix?: string }> = [
    { key: "grossM2", label: "m²" }, { key: "m2", label: "m²" }, { key: "netM2", label: "m² (net)" },
    { key: "km", label: "Kilometre", suffix: "km" }, { key: "year", label: "Yıl" },
    { key: "salon", label: "Salon sayısı" }, { key: "bathrooms", label: "Banyo sayısı" }, { key: "floorCount", label: "Kat sayısı" },
    { key: "dues", label: "Aidat", suffix: "₺" }, { key: "rentalIncome", label: "Kira getirisi", suffix: "₺" },
    { key: "workHours", label: "Çalışma saati", suffix: "saat" }, { key: "engineHours", label: "Motor saati", suffix: "saat" }
  ];
  const numFields = useMemo(() => {
    if (!trail) return [] as typeof NUM_FILTERS;
    const keys = new Set(getFormSchema(resolveFormKey(trail)).fields.map((f) => f.key));
    const seenLabel = new Set<string>();
    return NUM_FILTERS.filter((f) => keys.has(f.key) && !seenLabel.has(f.label) && (seenLabel.add(f.label), true));
  }, [trail]);
  const numActiveCount = numFields.filter((f) => (numRange[f.key]?.min ?? "").trim() || (numRange[f.key]?.max ?? "").trim()).length;
  const setNum = (key: string, side: "min" | "max", v: string) => setNumRange((s) => ({ ...s, [key]: { min: s[key]?.min ?? "", max: s[key]?.max ?? "", [side]: v } }));

  // ÖLÇEK: kategori + filtre + sıralama SUNUCUDA (mobile_catalogue_page) → sonuç ve GERÇEK toplam
  // tüm katalogdan gelir (bellek penceresiyle sınırlı değil). Mount SONRASI başlar → SSG/ilk
  // istemci render'ı aynı (seed/bellek); RPC yoksa/hata verirse aşağıdaki yerel süzme sürer.
  const srvRanges: Record<string, { min: string; max: string }> = {};
  for (const nf of numFields) {
    const r = numRange[nf.key];
    if (r && ((r.min ?? "").trim() || (r.max ?? "").trim())) srvRanges[nf.key] = r;
  }
  const srv = useServerCatalogue({
    enabled: mountedGate && Boolean(node),
    criteria: {
      trail: trail ?? [], priceMin: band?.[0], priceMax: band?.[1], provinceId: loc.provinceId, districtId: loc.districtId,
      attrs: attrFilters, ranges: srvRanges, instant: onlyOpen, sort: sortMode === "featured" ? "recommended" : sortMode
    },
    pageSize: PAGE
  });
  const useSrv = srv.ready;
  // Sunucu sonucu geçerli ölçütlere aitse eşlenen süzmeler yerelde TEKRAR uygulanmaz; bayat
  // sonuçta (yeni ölçüt yüklenirken) hepsi yerelde uygulanır → anında geri bildirim.
  const srvFiltered = useSrv && srv.settled;
  const srvFallback = srv.fallback;
  // Yerel yol için ek (yalnız sunucu kataloğu kullanılamıyorsa): bellek penceresi dışındaki ilanlar.
  useEffect(() => {
    let alive = true;
    setServerCat({ listings: [], users: [] });
    if (!mountedGate || !marketplaceHasMore || !node || !slug || !srvFallback) return;
    void fetchListingsByCategory(descendantLabels(node)).then((r) => {
      if (alive && r) setServerCat(r);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mountedGate, marketplaceHasMore, slug, srvFallback]);

  function toggleAttr(key: string, val: string) {
    setAttrFilters((s) => {
      const cur = s[key] ?? [];
      const next = cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val];
      const copy = { ...s };
      if (next.length) copy[key] = next; else delete copy[key];
      return copy;
    });
  }

  const items = useMemo(() => {
    if (!node) return [];
    const labels = new Set(descendantLabels(node));
    // Esnek eşleşme: ilan kategorisi (ör. "Konut - Satılık") ağaç yaprak/düğüm
    // etiketleriyle birebir tutmayabilir; normalize edip "içerir/içerilir" bakılır.
    const nlabels = new Set([...labels].map((s) => s.toLocaleLowerCase("tr-TR").trim()).filter((s) => s.length > 2));
    // Kesin (tam) eşleşme — alt-metin eşleşmesi kategoriler arası sızıntı yapıyordu
    // (ör. "Yat" ⊂ "Yatak"). Bileşik/eski kategori ("Konut - Satılık") ayraçla bölünüp
    // TAM segment eşleşmesiyle kurtarılır (kelime-tam, alt-metin değil).
    const matchCatLegacy = (cat: string) => {
      const nc = cat.toLocaleLowerCase("tr-TR").trim();
      if (labels.has(cat) || nlabels.has(nc)) return true;
      const segs = nc.split(/\s*[-/>·|]\s*/).map((s) => s.trim()).filter((s) => s.length > 2);
      return segs.length > 1 && segs.some((s) => nlabels.has(s));
    };
    // Sunucu yolunda facet'ler sunucuda (attrs / attrsAny).
    const activeAttrKeys = srvFiltered ? [] : Object.keys(attrFilters);
    // Bellek + sunucu-kategori ilanları (append-only, id ile tekilleştir). Bellek önce (öncelik).
    const seen = new Set<string>();
    let source: Listing[] = [];
    if (useSrv) source = srv.listings;
    else {
      // Store yüklenene kadar (SSG + client-ilk) seed'ten bas → SSG'de ilan var, grid 0'dan büyümez.
      const memListings = listings.length ? listings : seedListings;
      for (const l of memListings) if (!seen.has(l.id)) { seen.add(l.id); source.push(l); }
      for (const l of serverCat.listings) if (!seen.has(l.id)) { seen.add(l.id); source.push(l); }
    }
    const out = source.filter((l) => {
      if (l.status !== "active") return false;
      if (!srvFiltered) {
        if (!listingInCategoryNode(l, node)) return false;
        if (!matchesLocationFilter(l, loc.provinceId, loc.districtId)) return false;
        if (band && (l.price < band[0] || l.price > band[1])) return false;
        // "Anında ortak": sunucu yolunda sunucuda (instant).
        if (onlyOpen && l.partnershipMode !== "open") return false;
      }
      // Özellik filtreleri: her aktif alan için ilanın attribute değeri seçilenlerden
      // birini içermeli (dizi ise kesişim, tekil ise eşitlik). Değeri olmayan eler.
      for (const key of activeAttrKeys) {
        const want = attrFilters[key];
        const have = l.attributes?.[key];
        const ok = Array.isArray(have) ? have.some((v) => want.includes(String(v))) : want.includes(String(have ?? ""));
        if (!ok) return false;
      }
      // Sayısal aralık(lar): m² / km / yıl — ilanın değeri min-max içinde olmalı.
      for (const nf of srvFiltered ? [] : numFields) {
        const r = numRange[nf.key];
        const mn = r?.min?.trim() ? Number(r.min) : null;
        const mx = r?.max?.trim() ? Number(r.max) : null;
        if (mn === null && mx === null) continue;
        // Değer yoksa eler; ama 0 (sıfır km/yeni m²) geçerli — "yok" ≠ "0".
        const raw = l.attributes?.[nf.key] ?? (nf.key === "grossM2" ? l.attributes?.m2 : undefined);
        if (raw === undefined || raw === null || raw === "") return false;
        const val = Number(raw);
        if (!Number.isFinite(val)) return false;
        if (mn !== null && val < mn) return false;
        if (mx !== null && val > mx) return false;
      }
      return true;
    });
    // Sunucu sırası yetkilidir (sayfalar eklenirken sıra bozulmasın).
    if (!useSrv) out.sort((a, b) => {
      if (sortMode === "newest") return b.createdAt.localeCompare(a.createdAt);
      if (sortMode === "priceAsc") return a.price - b.price;
      if (sortMode === "priceDesc") return b.price - a.price;
      if (sortMode === "commission") return commissionAmount(b) - commissionAmount(a);
      return Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || commissionAmount(b) - commissionAmount(a);
    });
    return out;
  }, [listings, seedListings, serverCat.listings, node, band, onlyOpen, sortMode, attrFilters, numRange, numFields, loc.provinceId, loc.districtId, useSrv, srvFiltered, srv.listings]);
  // Sunucu toplamı gerçek toplamdır; yalnız sunucu üst sınırı aşılınca "100.000+" gösterilir.
  const srvExact = srv.total <= CATALOGUE_TOTAL_CAP;
  const countLabel = useSrv ? catalogueCountLabel(srv, srvExact, items.length) : String(items.length);
  // "Daha fazla göster" visible'ı artırır; yüklü ilan yetmiyorsa sonraki sunucu sayfası çekilir.
  useCatalogueFill(srv, items.length, visible);

  useEffect(() => { setVisible(PAGE); }, [band, onlyOpen, sortMode, slug, attrFilters, numRange, loc.provinceId, loc.districtId]);
  useEffect(() => { setAttrFilters({}); setNumRange({}); }, [slug]);

  // BENZERSİZ BAŞLIK: "Satılık"/"Kiralık" gibi jenerik ilan-tipi etiketleri birçok üst
  // kategoride tekrar eder (Emlak›Konut/İş Yeri/Arsa›Satılık). Slug'lar artık benzersiz
  // (uniquifySlugs) ama başlık hâlâ salt node.label ise İş Yeri→Satılık ile Konut→Satılık
  // AYNI "Satılık ilanları" başlığını alır (mükerrer title = SEO zararı). Jenerik tipte
  // EBEVEYN eklenir, doğal TR sırasıyla: "Satılık İş Yeri" ("satılık işyeri" aramasıyla uyumlu).
  const parentLabel = trail && trail.length >= 2 ? trail[trail.length - 2].label : "";
  // Mükerrer etikette (AMBIGUOUS_LABELS: Diğer, paylaşılan marka, Satılık/Kiralık…) ebeveyn bağlamı ekle.
  const needsCtx = Boolean(node && parentLabel && AMBIGUOUS_LABELS.has(node.label));
  const modifierFirst = node ? MODIFIER_LABELS.has(node.label) : false;
  const ctxName = node ? (needsCtx ? (modifierFirst ? `${node.label} ${parentLabel}` : `${parentLabel} ${node.label}`) : node.label) : "";
  // Kök-duyarlı niyet modifikatörü (arama-sorgusu ifadesiyle eşleş): net (ambiguous olmayan, zaten
  // niyet içermeyen) hub'larda "Satılık & Kiralık {emlak}" / "Satılık {vasıta}". seo-static.catTitleFor
  // ile AYNI mantık (crawler + runtime başlık tutarlı). Redundancy/garabet için !needsCtx guard'ı.
  const rootSlug = trail?.[0]?.slug ?? "";
  const alreadyIntent = /satılık|kiralık|devren|ikinci el|sıfır|yedek/.test(ctxName.toLocaleLowerCase("tr-TR"));
  const intentPrefix = node && !needsCtx && !alreadyIntent
    ? (rootSlug === "emlak" ? "Satılık & Kiralık " : rootSlug === "vasita" ? "Satılık " : "")
    : "";
  const title = node ? `${intentPrefix}${ctxName} ilanları — Ortak satış | OrtakSat` : "Kategori — OrtakSat";
  // SEO açıklaması: SABİT/evergreen — ilan SAYISI YAZMA. SSG bake'te sayı 0'dır ve
  // "0 ortak satış ilanı" arama sonucunda sayfayı boş/değersiz gösterirdi.
  const desc = node
    ? `${ctxName} kategorisindeki ortak satış ilanlarını keşfet. Komisyonlu ürünleri incele, ürününü ortak satışla daha çok kişiye ulaştır, ortak ol ve kazan. OrtakSat aracıdır; ödeme ve teslimat taraflar arasındadır.`
    : "OrtakSat kategori sayfası.";
  const url = `https://www.ortaksat.com/kategori/${slug}`;

  if (!node) {
    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ alignItems: "center", flexGrow: 1, justifyContent: "center", padding: 24 }}>
        <EmptyState title={translateCopy("Kategori bulunamadı", language)} body={translateCopy("Bu kategori kaldırılmış olabilir.", language)} />
        <Link href="/kategoriler" asChild>
          <Pressable style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 11, marginTop: 12, paddingHorizontal: 20, paddingVertical: 12 }}>
            <Text style={{ color: "#FFFFFF", fontSize: 13.5, fontWeight: "900" }}>{translateCopy("Tüm Kategoriler", language)}</Text>
          </Pressable>
        </Link>
      </ScrollView>
    );
  }

  // Kök-tipe göre DEĞİŞEN ek soru (thin-content'i azaltır: her kategorinin FAQ'ı farklılaşır).
  const lowLabel = node.label.toLocaleLowerCase("tr-TR");
  const extraFaq = rootSlug === "emlak"
    ? { q: `${node.label} ilanlarında görüşme ve pazarlık nasıl yapılır?`, a: "İlgilenen alıcı, satıcıyla OrtakSat üzerinden mesajlaşarak fiyat, konum ve detayları görüşür. Tapu/teslim ve ödeme işlemleri taraflar arasında yapılır; OrtakSat aracıdır, para tutmaz." }
    : rootSlug === "vasita"
      ? { q: `İkinci el ${lowLabel} alırken nelere dikkat etmeliyim?`, a: "İlan detaylarını (yıl, kilometre, hasar/değişen, muayene) incele, satıcıyla iletişime geçip aracı yerinde gör. Ödeme ve devir işlemleri alıcı ile satıcı arasında yapılır." }
      : (rootSlug === "ustalar-ve-hizmetler" || rootSlug === "ozel-ders-ve-egitim")
        ? { q: `${node.label} için nasıl uzman/hizmet bulurum?`, a: "İlanları inceleyip ilgili kişiyle OrtakSat üzerinden iletişime geçer, detayları ve fiyatı konuşursun. Anlaşma ve ödeme taraflar arasında yapılır." }
        : { q: `${node.label} ürünlerinde teslimat ve kargo nasıl olur?`, a: "Teslimat şeklini (kargo, elden teslim) satıcı ilanında belirtir. OrtakSat kargo veya ödeme yapmaz; alıcı ve satıcı teslimatı kendi arasında ayarlar." };
  const faq = [
    { q: `${node.label} ilanları OrtakSat'ta nasıl satılır?`, a: "İlanını ücretsiz eklersin ve komisyon oranını kendin belirlersin. Ortaklar ürününü kendi takipçisiyle paylaşır; satış olursa komisyonu anlaştığın kanaldan doğrudan ortağa ödersin. Ödeme ve teslimat alıcı ile satıcı arasında yapılır." },
    extraFaq,
    { q: `${node.label} kategorisinde komisyon oranını kim belirler?`, a: "İlanı açan satıcı belirler — yüzde (%) veya sabit tutar (₺) olarak. Ortak, paylaşmadan önce kazancını ilanda net görür." },
    { q: `OrtakSat ${node.label.toLocaleLowerCase("tr-TR")} alım satımında ödeme veya kargo yapar mı?`, a: "Hayır. OrtakSat aracı bir ilan ve eşleşme platformudur; para tutmaz, kargo yapmaz. Ödeme ve teslimatı alıcı ile satıcı kendi arasında yapar." },
    { q: `${node.label} ürününü ortak olarak nasıl paylaşırım?`, a: "Ürüne 'Ortak Ol' talebi gönderirsin; satıcı kabul edince ortak olursun. Ürünü Instagram, TikTok veya WhatsApp'ta KENDİ yönteminle tanıtırsın. Sattığında anlaştığın komisyonu satıcıdan alırsın — zorunlu link veya takip yok." }
  ];
  const faqLd = JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) });
  // BreadcrumbList — Ana Sayfa › Kategoriler › {Kategori} (Google breadcrumb zengin-sonucu).
  const breadcrumbLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Ana Sayfa", item: "https://www.ortaksat.com/" },
      { "@type": "ListItem", position: 2, name: "Kategoriler", item: "https://www.ortaksat.com/kategoriler" },
      { "@type": "ListItem", position: 3, name: node.label, item: url }
    ]
  });
  // ItemList — kategorideki ilanlar (Google ürün-listesi zengin sonucu + crawler keşfi).
  // Artık SSG'de gerçek ilanlar (seed) basıldığı için items SSG'de doludur → structured-data da dolu.
  const itemListLd = items.length ? JSON.stringify({
    "@context": "https://schema.org",
    "@type": "ItemList",
    numberOfItems: items.length,
    itemListElement: items.slice(0, 24).map((l, i) => ({
      "@type": "ListItem",
      position: i + 1,
      url: `https://www.ortaksat.com/ilan/${l.id}`,
      name: l.title,
      image: l.image
    }))
  }) : null;

  // SEO THIN-CONTENT KORUMASI: 1496 hub sitemap'e girdi; boilerplate near-duplicate iseler Google
  // "crawled - not indexed" ile eleyebilir. GERÇEK şema verisinden (alt kategori + filtre alanları +
  // kök tipi) kategoriye ÖZGÜ, farklılaşan tanıtım paragrafı üret (sahte veri YOK — hepsi gerçek).
  const introFacets = Array.from(new Set([...numFields.map((f) => f.label), ...filterFields.slice(0, 4).map((f) => f.label)]))
    .slice(0, 3).map((s) => s.toLocaleLowerCase("tr-TR"));
  const introKids = (node.children ?? []).slice(0, 6).map((c) => c.label);
  const facetPhrase = introFacets.length ? introFacets.join(", ") : "";
  const introOpener = rootSlug === "emlak"
    ? `${ctxName} kategorisinde satılık ve kiralık ilanlarını konuma${facetPhrase ? `, ${facetPhrase}` : ""} ve fiyata göre inceleyebilirsin.`
    : rootSlug === "vasita"
      ? `${ctxName} kategorisinde sıfır ve ikinci el araçları marka, model${facetPhrase ? `, ${facetPhrase}` : ""} gibi ölçütlerle karşılaştırabilirsin.`
      : (rootSlug === "ustalar-ve-hizmetler" || rootSlug === "ozel-ders-ve-egitim" || rootSlug === "is-ilanlari")
        ? `${ctxName} alanındaki ilanları inceleyip ilgili kişilere OrtakSat üzerinden ulaşabilir, ortak satışla kazanç sağlayabilirsin.`
        : `${ctxName} kategorisinde ikinci el ve sıfır ürünleri${facetPhrase ? ` ${facetPhrase} gibi özelliklere göre` : ""} inceleyip fiyat karşılaştırabilirsin.`;
  const introKidsLine = introKids.length ? ` Öne çıkan alt kategoriler: ${introKids.join(", ")}.` : "";
  const introText = `${introOpener}${introKidsLine} OrtakSat aracı bir platformdur: komisyon oranını satıcı belirler, ödeme ve teslimat alıcı ile satıcı arasında yapılır. İlan vermek ve ortak olmak ücretsizdir.`;

  // ── Dar ekran kontrol çubuğu için türetilenler (durum/sorgu mantığı DEĞİŞMEZ; yalnız sunum) ──
  const sortLabel = translateCopy(SORT_OPTIONS.find(([k]) => k === sortMode)?.[1] ?? "Öne çıkanlar", language);
  const locLabel = [getProvince(loc.provinceId)?.name, getDistrict(loc.districtId)?.name].filter(Boolean).join(" / ");
  const attrSelectedCount = Object.values(attrFilters).reduce((a, v) => a + v.length, 0);
  const applied: Array<{ key: string; label: string; onRemove: () => void }> = [];
  if (band) applied.push({ key: "band", label: PRICE_BANDS.find(([mn, mx]) => mn === band[0] && mx === band[1])?.[2] ?? translateCopy("Fiyat", language), onRemove: () => setBand(null) });
  if (onlyOpen) applied.push({ key: "open", label: translateCopy("Anında ortak", language), onRemove: () => setOnlyOpen(false) });
  if (loc.provinceId != null) applied.push({ key: "loc", label: locLabel || translateCopy("Konum", language), onRemove: () => setLoc({}) });
  for (const nf of numFields) {
    const mn = (numRange[nf.key]?.min ?? "").trim();
    const mx = (numRange[nf.key]?.max ?? "").trim();
    if (mn || mx) applied.push({ key: `num:${nf.key}`, label: `${nf.label}: ${mn || "…"}–${mx || "…"}`, onRemove: () => setNumRange((s) => { const copy = { ...s }; delete copy[nf.key]; return copy; }) });
  }
  for (const [key, vals] of Object.entries(attrFilters)) for (const val of vals) applied.push({ key: `attr:${key}:${val}`, label: val, onRemove: () => toggleAttr(key, val) });
  const activeFilterCount = applied.length;
  const clearAllFilters = () => { setBand(null); setOnlyOpen(false); setLoc({}); setAttrFilters({}); setNumRange({}); };

  // SEO iç-link rayları: geniş ekranda üstte (yatay ray), dar ekranda ilanların ALTINDA (sarmalı).
  // İki yerleşim de aynı <a> linklerini basar → statik HTML'de linkler korunur.
  const siblings = trail && trail.length >= 2 ? (trail[trail.length - 2].children ?? []).filter((s) => s.slug !== node.slug) : [];
  const activeRootSlug = ancestors[0]?.slug ?? node.slug;
  const siblingLinks = siblings.map((s) => (
    <Link key={s.key} href={catHref(s.slug)} asChild>
      <Pressable style={{ justifyContent: "center", minHeight: 44, maxWidth: 240, backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}>
        <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 12.5, fontWeight: "700" }}>{translateCopy(categoryChipLabel(s.label), language)}</Text>
      </Pressable>
    </Link>
  ));
  const rootLinks = CATEGORY_TREE.map((r) => (
    <Link key={r.key} href={catHref(r.slug)} asChild>
      <Pressable style={{ justifyContent: "center", minHeight: 44, maxWidth: 240, backgroundColor: r.slug === activeRootSlug ? colors.primarySoft : colors.surface, borderColor: colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}>
        <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 12, fontWeight: "600" }}>{translateCopy(categoryChipLabel(r.label), language)}</Text>
      </Pressable>
    </Link>
  ));

  return (
    // MOBİL: WebContainer dar ekranda ŞEFFAF geçiş yapar (padding uygulamaz), ama kart
    // genişliği layoutWidth-24 ile (12+12 padding varmış gibi) hesaplanıyordu → kartlar
    // sol kenara YAPIŞIP kırpılıyor, sağda 24px boş kalıyordu. Dar ekranda padding'i
    // ScrollView veriyor (geniş ekranda WebContainer verdiği için 0 bırakılır).
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ gap: 14, paddingBottom: 40, paddingHorizontal: isWideWeb ? 0 : 12, paddingTop: 14 }}>
      <Head>
        <title>{title}</title>
        <meta name="description" content={desc} />
        <link rel="canonical" href={url} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={desc} />
        <meta property="og:url" content={url} />
        {items[0]?.image ? <meta property="og:image" content={items[0].image} /> : null}
      </Head>
      <JsonLd id="faq" json={faqLd} />
      <JsonLd id="breadcrumb" json={breadcrumbLd} />
      {itemListLd ? <JsonLd id="itemlist" json={itemListLd} /> : null}

      <WebContainer max={1280} padding={12} style={{ gap: 14 }}>
        {/* Breadcrumb — tam ata zinciri (her üst kategori tıklanabilir) */}
        <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
          <Link href="/" asChild><Pressable hitSlop={8} style={{ justifyContent: "center", minHeight: 32 }}><Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "700" }}>{translateCopy("Ana Sayfa", language)}</Text></Pressable></Link>
          <MaterialCommunityIcons name="chevron-right" size={14} color={colors.subtle} />
          <Link href="/kategoriler" asChild><Pressable hitSlop={8} style={{ justifyContent: "center", minHeight: 32 }}><Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "700" }}>{translateCopy("Kategoriler", language)}</Text></Pressable></Link>
          {ancestors.map((a) => (
            <View key={a.key} style={{ alignItems: "center", flexDirection: "row", gap: 4 }}>
              <MaterialCommunityIcons name="chevron-right" size={14} color={colors.subtle} />
              <Link href={catHref(a.slug)} asChild><Pressable hitSlop={8} style={{ justifyContent: "center", minHeight: 32 }}><Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "700" }}>{translateCopy(a.label, language)}</Text></Pressable></Link>
            </View>
          ))}
          <MaterialCommunityIcons name="chevron-right" size={14} color={colors.subtle} />
          <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "800" }}>{translateCopy(node.label, language)}</Text>
        </View>

        {/* Başlık */}
        <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
          <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 14, height: 52, justifyContent: "center", width: 52 }}>
            <MaterialCommunityIcons name={getCategoryIcon(node.label)} size={26} color={colors.primaryDark} />
          </View>
          <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
            <Text accessibilityRole="header" {...({ role: "heading", "aria-level": 1 } as Record<string, unknown>)} style={{ color: colors.ink, fontSize: isWideWeb ? 24 : 20, lineHeight: isWideWeb ? 32 : 26, fontWeight: "800" }}>{intentPrefix}{needsCtx ? (modifierFirst ? `${translateCopy(node.label, language)} ${translateCopy(parentLabel, language)}` : `${translateCopy(parentLabel, language)} ${translateCopy(node.label, language)}`) : translateCopy(node.label, language)} ilanları</Text>
            <Text style={{ color: colors.muted, fontSize: 13.5, fontWeight: "600" }}>{countLabel} ortak satış ilanı · komisyonlu ürünleri keşfet</Text>
            {trail ? <View style={{ marginTop: 6 }}><CategoryFollowButton path={trail.map((n) => n.key)} label={node.label} /></View> : null}
          </View>
        </View>

        {/* SEO: kategoriye ÖZGÜ tanıtım (gerçek şema verisinden türetilir → thin-content/near-dup korur) */}
        <View>
          <Text numberOfLines={isWideWeb || introExpanded ? undefined : 2} style={{ color: colors.muted, fontSize: 13, fontWeight: "400", lineHeight: 20 }}>{introText}</Text>
          {!isWideWeb && <Pressable accessibilityRole="button" accessibilityState={{ expanded: introExpanded }} onPress={() => setIntroExpanded(v => !v)} style={{ minHeight: 44, alignSelf: "flex-start", justifyContent: "center" }}><Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: "600" }}>{translateCopy(introExpanded ? "Daha az göster" : "Kategori hakkında", language)}</Text></Pressable>}
        </View>

        {/* Sahibinden tarzı arama paneli (sekme → işlem/marka/alt kategori → tür/model → il/ilçe → fiyat → formdan gelen filtreler). */}
        {trail && trail[0] && trail[0].label !== "Arayanlar / Talep İlanları" ? <CategorySearchPanel key={trail[0].key} trailKeys={trail.map((n) => n.key)} /> : null}

        {/* Alt kategoriler (varsa) */}
        {node.children && node.children.length > 0 ? (
          <HorizontalScroll testID="category-children" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {node.children.map((c) => (
              <Link key={c.key} href={{ pathname: "/kategori/[slug]", params: { slug: c.slug } } as unknown as Href} asChild>
                <Pressable style={{ justifyContent: "center", minHeight: 44, maxWidth: 240, backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 12.5, fontWeight: "600" }}>{translateCopy(categoryChipLabel(c.label), language)}</Text>
                </Pressable>
              </Link>
            ))}
          </HorizontalScroll>
        ) : null}

        {/* SEO YATAY İÇ-LİNK AĞI: kardeş kategoriler. Hub'lar eskiden yalnız yukarı (breadcrumb) +
            aşağı (alt-kategori) link veriyordu, YAN'a hiç → ~45 yüksek-hacimli alt-hub çok-hop
            uzaktı. Kardeş rayı otoriteyi dallar arası yayar + tık-derinliğini düşürür. */}
        {isWideWeb && siblingLinks.length > 0 ? (
          <View style={{ gap: 6 }}>
            <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "800" }}>{translateCopy("İlgili kategoriler", language)}</Text>
            <HorizontalScroll showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>{siblingLinks}</HorizontalScroll>
          </View>
        ) : null}

        {/* SEO: tüm ana kategoriler rayı — HER hub'dan 11 köke crawl/otorite yolu (mesh'i kapatır).
            Dar ekranda sayfanın altına ("Diğer kategoriler") iner → ilanlar ekranın üstünde kalır. */}
        {isWideWeb ? (
          <View style={{ gap: 6 }}>
            <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "800" }}>{translateCopy("Tüm kategoriler", language)}</Text>
            <HorizontalScroll testID="category-roots" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>{rootLinks}</HorizontalScroll>
          </View>
        ) : null}

        {/* DAR EKRAN: tek kontrol çubuğu — Sırala + Filtrele; ayrıntılar panelde, ilanlar hemen altında. */}
        {!isWideWeb ? (
          <View testID="category-controls" style={{ gap: 8 }}>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
              <Pressable testID="category-sort" accessibilityRole="button" accessibilityLabel={`${translateCopy("Sırala", language)}: ${sortLabel}`} onPress={() => setSortOpen(true)} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 12, borderWidth: 1, flex: 1, flexDirection: "row", gap: 6, maxWidth: 320, minHeight: 48, minWidth: 0, paddingHorizontal: 12 }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11, fontWeight: "600", lineHeight: 14 }}>{translateCopy("Sırala", language)}</Text>
                  <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13.5, fontWeight: "700", lineHeight: 18 }}>{sortLabel}</Text>
                </View>
                <MaterialCommunityIcons name="chevron-down" size={18} color={colors.muted} />
              </Pressable>
              <Pressable testID="category-filter" accessibilityRole="button" accessibilityLabel={translateCopy("Filtrele", language)} accessibilityState={{ expanded: filterOpen }} onPress={() => setFilterOpen((v) => !v)} style={{ alignItems: "center", backgroundColor: filterOpen || activeFilterCount ? colors.primary : colors.surface, borderColor: filterOpen || activeFilterCount ? colors.primary : colors.line, borderRadius: 12, borderWidth: 1, flexDirection: "row", gap: 6, justifyContent: "center", minHeight: 48, paddingHorizontal: 16 }}>
                <MaterialCommunityIcons name="tune-variant" size={17} color={filterOpen || activeFilterCount ? colors.surface : colors.ink} />
                <Text style={{ color: filterOpen || activeFilterCount ? colors.surface : colors.ink, fontSize: 13.5, fontWeight: "700" }}>{translateCopy("Filtrele", language)}</Text>
                {activeFilterCount ? <View style={{ alignItems: "center", backgroundColor: colors.surface, borderRadius: 999, height: 18, justifyContent: "center", minWidth: 18, paddingHorizontal: 5 }}><Text style={{ color: colors.primary, fontSize: 11, fontWeight: "700" }}>{activeFilterCount}</Text></View> : null}
              </Pressable>
            </View>

            {applied.length > 0 ? (
              <HorizontalScroll testID="category-applied" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {applied.map((chip) => (
                  <Pressable key={chip.key} testID="category-chip-remove" accessibilityRole="button" accessibilityLabel={`${chip.label} — ${translateCopy("Kaldır", language)}`} onPress={chip.onRemove} style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 999, flexDirection: "row", gap: 4, maxWidth: 240, minHeight: 40, paddingLeft: 12, paddingRight: 8 }}>
                    <Text numberOfLines={1} style={{ color: colors.primaryDark, flexShrink: 1, fontSize: 12.5, fontWeight: "700" }}>{chip.label}</Text>
                    <MaterialCommunityIcons name="close" size={16} color={colors.primaryDark} />
                  </Pressable>
                ))}
                {applied.length > 1 ? (
                  <Pressable accessibilityRole="button" onPress={clearAllFilters} style={{ justifyContent: "center", minHeight: 40, paddingHorizontal: 8 }}>
                    <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "700" }}>{translateCopy("Temizle", language)}</Text>
                  </Pressable>
                ) : null}
              </HorizontalScroll>
            ) : null}

            {filterOpen ? (
              <CompactFilterPanel activeCount={activeFilterCount} onClear={clearAllFilters} onClose={() => setFilterOpen(false)} resultLabel={`${countLabel} ${translateCopy("sonucu göster", language)}`}>
                <CompactFilterSection id="price" label="Fiyat" badge={band ? 1 : 0}>
                  <FilterGroup title={translateCopy("Fiyat aralığı", language)}>
                    <FilterOptionGrid options={PRICE_BANDS.map(([mn, mx, lbl]) => {
                      const on = band?.[0] === mn && band?.[1] === mx;
                      return { key: lbl, label: lbl, active: on, onPress: () => setBand(on ? null : [mn, mx]) };
                    })} />
                  </FilterGroup>
                </CompactFilterSection>
                <CompactFilterSection id="location" label="Konum" badge={loc.provinceId != null ? 1 : 0}>
                  <FilterGroup title={translateCopy("Konum (İl / İlçe)", language)}>
                    <LocationSelector mode="filter" showNeighborhood={false} value={loc} onChange={setLoc} />
                    {loc.provinceId != null ? (
                      <Pressable accessibilityRole="button" onPress={() => setLoc({})} style={{ alignSelf: "flex-start", justifyContent: "center", minHeight: 40 }}>
                        <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "700" }}>{translateCopy("Konum filtresini temizle", language)}</Text>
                      </Pressable>
                    ) : null}
                  </FilterGroup>
                </CompactFilterSection>
                <CompactFilterSection id="partnership" label="Ortaklık" badge={onlyOpen ? 1 : 0}>
                  <FilterGroup title={translateCopy("Ortaklık", language)}>
                    <FilterToggleRow active={onlyOpen} icon="flash-outline" label={translateCopy("Anında ortak", language)} onPress={() => setOnlyOpen((v) => !v)} />
                    <Text style={{ color: colors.muted, fontSize: 12.5, lineHeight: 18 }}>{translateCopy("Yalnızca onay beklemeden ortak olabileceğin ilanları gösterir.", language)}</Text>
                  </FilterGroup>
                </CompactFilterSection>
                {filterFields.length || numFields.length ? (
                  <CompactFilterSection id="features" label="Özellikler" badge={attrSelectedCount + numActiveCount}>
                    {numFields.map((nf, index) => (
                      <FilterGroup key={nf.key} divided={index > 0} title={`${nf.label} aralığı`}>
                        <View style={{ alignItems: "center", flexDirection: "row", gap: 8, minWidth: 0 }}>
                          <TextInput accessibilityLabel={`${nf.label} — ${translateCopy("En az", language)}`} value={numRange[nf.key]?.min ?? ""} onChangeText={(v) => setNum(nf.key, "min", v)} keyboardType="numeric" inputMode="numeric" placeholder={translateCopy("En az", language)} placeholderTextColor={colors.subtle} style={rangeInputStyle} />
                          <View style={{ backgroundColor: colors.line, height: 1, width: 8 }} />
                          <TextInput accessibilityLabel={`${nf.label} — ${translateCopy("En çok", language)}`} value={numRange[nf.key]?.max ?? ""} onChangeText={(v) => setNum(nf.key, "max", v)} keyboardType="numeric" inputMode="numeric" placeholder={translateCopy("En çok", language)} placeholderTextColor={colors.subtle} style={rangeInputStyle} />
                        </View>
                      </FilterGroup>
                    ))}
                    {filterFields.map((f, index) => (
                      <FilterGroup key={f.key} divided={index > 0 || numFields.length > 0} title={f.label}>
                        <FilterOptionGrid options={(f.options ?? []).map((opt) => ({ key: opt, label: opt, active: (attrFilters[f.key] ?? []).includes(opt), onPress: () => toggleAttr(f.key, opt) }))} />
                      </FilterGroup>
                    ))}
                  </CompactFilterSection>
                ) : null}
              </CompactFilterPanel>
            ) : null}
            {sortOpen ? (
              <OptionSheet visible title={translateCopy("Sırala", language)} options={SORT_OPTIONS.map(([, lbl]) => translateCopy(lbl, language))} value={sortLabel} allowClear={false} searchable={false} onClose={() => setSortOpen(false)} onSelect={(picked) => { const hit = SORT_OPTIONS.find(([, lbl]) => translateCopy(lbl, language) === picked); if (hit) setSortMode(hit[0]); }} />
            ) : null}
          </View>
        ) : (
        /* GENİŞ EKRAN: sıralama + hızlı filtreler (değişmedi) */
        <View style={{ gap: 8 }}>
          <ScrollView style={{ flexGrow: 0 }} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingRight: 12 }}>
            {SORT_OPTIONS.map(([k, lbl]) => {
              const on = sortMode === k;
              return (
                <Pressable key={k} onPress={() => setSortMode(k)} style={{ backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 8 }}>
                  <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12.5, fontWeight: "800" }}>{translateCopy(lbl, language)}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <ScrollView style={{ flexGrow: 0 }} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, paddingRight: 12 }}>
            <Pressable onPress={() => setOnlyOpen((v) => !v)} style={{ alignItems: "center", backgroundColor: onlyOpen ? colors.primarySoft : colors.surface, borderColor: onlyOpen ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 12, paddingVertical: 7 }}>
              <MaterialCommunityIcons name="flash" size={13} color={onlyOpen ? colors.primaryDark : colors.muted} />
              <Text style={{ color: onlyOpen ? colors.primaryDark : colors.ink, fontSize: 12, fontWeight: "800" }}>{translateCopy("Anında ortak", language)}</Text>
            </Pressable>
            {PRICE_BANDS.map(([mn, mx, lbl]) => {
              const on = band?.[0] === mn && band?.[1] === mx;
              return (
                <Pressable key={lbl} onPress={() => setBand(on ? null : [mn, mx])} style={{ backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>{lbl}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Konum (81 il + ilçe) — keşfetle aynı seçici; kategori sayfasında eksikti. */}
          <Accordion title={`Konum${loc.provinceId != null ? ` · ${[getProvince(loc.provinceId)?.name, getDistrict(loc.districtId)?.name].filter(Boolean).join(" / ")}` : ""}`} icon="map-marker-outline">
            <LocationSelector mode="filter" showNeighborhood={false} value={loc} onChange={setLoc} />
            {loc.provinceId != null ? (
              <Pressable accessibilityRole="button" onPress={() => setLoc({})} style={{ alignSelf: "flex-start", marginTop: 8 }}>
                <Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>{translateCopy("Konum filtresini temizle", language)}</Text>
              </Pressable>
            ) : null}
          </Accordion>

          {/* Kategoriye özel özellik filtreleri (emlak: İlan tipi, Oda, İmar, Tapu…) */}
          {filterFields.length || numFields.length ? (
            <Accordion title={`Detaylı filtreler${Object.keys(attrFilters).length || numActiveCount ? ` · ${Object.values(attrFilters).reduce((a, v) => a + v.length, 0) + numActiveCount} seçili` : ""}`} icon="tune-variant">
              <View style={{ gap: 12 }}>
                {numFields.map((nf) => (
                  <View key={nf.key} style={{ gap: 6 }}>
                    <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "800" }}>{nf.label} aralığı</Text>
                    <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                      <TextInput value={numRange[nf.key]?.min ?? ""} onChangeText={(v) => setNum(nf.key, "min", v)} keyboardType="numeric" placeholder={translateCopy("En az", language)} placeholderTextColor={colors.subtle} style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1, color: colors.ink, flex: 1, fontSize: 13, minHeight: 40, paddingHorizontal: 12 }} />
                      <Text style={{ color: colors.subtle, fontSize: 13 }}>—</Text>
                      <TextInput value={numRange[nf.key]?.max ?? ""} onChangeText={(v) => setNum(nf.key, "max", v)} keyboardType="numeric" placeholder={translateCopy("En çok", language)} placeholderTextColor={colors.subtle} style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1, color: colors.ink, flex: 1, fontSize: 13, minHeight: 40, paddingHorizontal: 12 }} />
                    </View>
                  </View>
                ))}
                {filterFields.map((f) => (
                  <View key={f.key} style={{ gap: 6 }}>
                    <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "800" }}>{f.label}</Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                      {(f.options ?? []).map((opt) => {
                        const on = (attrFilters[f.key] ?? []).includes(opt);
                        return (
                          <Pressable key={opt} onPress={() => toggleAttr(f.key, opt)} style={{ alignItems: "center", backgroundColor: on ? colors.primarySoft : colors.surface, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 4, paddingHorizontal: 11, paddingVertical: 6 }}>
                            {on ? <MaterialCommunityIcons name="check" size={12} color={colors.primaryDark} /> : null}
                            <Text style={{ color: on ? colors.primaryDark : colors.ink, fontSize: 12, fontWeight: on ? "800" : "600" }}>{opt}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ))}
                {Object.keys(attrFilters).length || numActiveCount ? (
                  <Pressable onPress={() => { setAttrFilters({}); setNumRange({}); }} style={{ alignSelf: "flex-start", borderColor: colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6 }}>
                    <Text style={{ color: colors.accent, fontSize: 12, fontWeight: "800" }}>{translateCopy("Filtreleri temizle", language)}</Text>
                  </Pressable>
                ) : null}
              </View>
            </Accordion>
          ) : null}
        </View>
        )}

        {useSrv && srv.failed ? <RetryNotice message="Diğer ilanlar yüklenemedi. Mevcut sonuçlar korunuyor." onRetry={srv.retry} busy={srv.loadingMore} /> : null}
        {items.length === 0 && !useSrv && marketplaceLoadFailed && listings.length === 0 ? (
          // Katalog hiç yüklenemedi → "kategoride ilan yok" yerine yeniden-dene.
          <MarketplaceRetry onRetry={retryMarketplace} />
        ) : items.length === 0 && mountedGate && (srv.loading || srv.loadingMore) ? (
          // Sunucu sonucu yolda → erken "ilan yok" gösterme (mount sonrası; SSG çıktısı değişmez).
          <Text accessibilityRole="progressbar" style={{ color: colors.muted, fontSize: 13, fontWeight: "600", padding: 12 }}>{translateCopy("İlanlar yükleniyor…", language)}</Text>
        ) : items.length === 0 ? (
          band || onlyOpen || loc.provinceId != null || Object.keys(attrFilters).length || numActiveCount ? (
            <EmptyState title={translateCopy("Filtreye uyan ilan yok", language)} body={translateCopy("Filtreleri gevşetmeyi dene ya da farklı bir kategoriye göz at.", language)} mascot="thinking" />
          ) : (
            <View style={{ backgroundColor: colors.primarySoft, borderRadius: 16, gap: 12, padding: 20 }}>
              <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
                <MaterialCommunityIcons name="storefront-plus-outline" size={24} color={colors.primaryDark} />
                <Text style={{ color: colors.ink, flex: 1, fontSize: 16, fontWeight: "900" }}>{node.label} kategorisinde ilk ilanı sen ekle</Text>
              </View>
              <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600", lineHeight: 20 }}>
                {translateCopy("Bu kategoride henüz ilan yok. Ürününü ücretsiz ekle, komisyonunu belirle; ortaklar senin için satsın. İlk olan öne çıkar. Ya da bir ürüne ortak olup kazanmaya başla.", language)}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <Pressable onPress={() => router.push("/create")} style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 11, flexDirection: "row", gap: 6, paddingHorizontal: 18, paddingVertical: 11 }}>
                  <MaterialCommunityIcons name="plus" size={16} color="#FFFFFF" />
                  <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "900" }}>{translateCopy("Ücretsiz İlan Ver", language)}</Text>
                </Pressable>
                <Link href="/partner" asChild>
                  <Pressable style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 11, borderWidth: 1, flexDirection: "row", gap: 6, paddingHorizontal: 18, paddingVertical: 11 }}>
                    <MaterialCommunityIcons name="cash-multiple" size={16} color={colors.primaryDark} />
                    <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "900" }}>{translateCopy("Ortak Ol, Kazan", language)}</Text>
                  </Pressable>
                </Link>
              </View>
            </View>
          )
        ) : (
          <>
            <View dataSet={{ cardGrid: "1" }} style={{ gap: 12 }}>
              {items.slice(0, visible).map((l, index) => (
                <ListingCard key={l.id} listing={l} owner={resolveOwner(l.ownerId)} eager={index < 4} />
              ))}
            </View>
            {visible < items.length || (useSrv && srv.hasMore) ? (
              <Pressable disabled={useSrv && srv.loadingMore && visible >= items.length} onPress={() => setVisible((v) => v + PAGE)} style={({ pressed }) => ({ alignItems: "center", alignSelf: "center", backgroundColor: colors.surface, borderColor: colors.primary, borderRadius: 12, borderWidth: 1.5, flexDirection: "row", gap: 8, opacity: pressed ? 0.85 : 1, paddingHorizontal: 26, paddingVertical: 13 })}>
                <MaterialCommunityIcons name="chevron-down" size={18} color={colors.primaryDark} />
                <Text style={{ color: colors.primaryDark, fontSize: 13.5, fontWeight: "900" }}>{useSrv && srv.loadingMore && visible >= items.length ? translateCopy("Yükleniyor…", language) : `Daha fazla göster${!useSrv ? ` (${items.length - visible})` : srvExact ? ` (${groupThousands(Math.max(0, srv.total - visible))})` : items.length > visible ? ` (${items.length - visible}${srv.hasMore ? "+" : ""})` : ""}`}</Text>
              </Pressable>
            ) : null}
          </>
        )}

        {/* Şehre göre — derin iç bağlantı (şehir×kategori SEO sayfalarına) */}
        <View style={{ gap: 8, marginTop: 6 }}>
          <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900" }}>Şehre göre {node.label}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {SEO_CITY_SLUGS.map((c) => (
              <Link key={c} href={cityHref(node.slug, c)} asChild>
                <Pressable style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "800" }}>{findProvince(c)} {node.label}</Text>
                </Pressable>
              </Link>
            ))}
          </View>
        </View>

        {/* DAR EKRAN: iç-link rayları ilanların altında (üstteki kalabalığı azaltır, linkler korunur). */}
        {!isWideWeb && siblingLinks.length > 0 ? (
          <View style={{ gap: 8, marginTop: 4 }}>
            <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900" }}>{translateCopy("İlgili kategoriler", language)}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{siblingLinks}</View>
          </View>
        ) : null}
        {!isWideWeb ? (
          <View testID="category-roots" style={{ gap: 8, marginTop: 4 }}>
            <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900" }}>{translateCopy("Diğer kategoriler", language)}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{rootLinks}</View>
          </View>
        ) : null}

        {/* SSS — benzersiz içerik + FAQPage zengin sonuç */}
        <View style={{ gap: 10, marginTop: 4 }}>
          <Text style={{ color: colors.ink, fontSize: 18, fontWeight: "900" }}>{node.label} — Sık Sorulan Sorular</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            {faq.map((item) => (
              <View key={item.q} style={{ flexBasis: 240, flexGrow: 1, minWidth: 0, maxWidth: 720 }}>
                <Accordion title={item.q} icon="comment-question-outline">
                  <Text style={{ color: colors.ink, fontSize: 13.5, fontWeight: "500", lineHeight: 21 }}>{item.a}</Text>
                </Accordion>
              </View>
            ))}
          </View>
        </View>
      </WebContainer>
      <WebFooter />
    </ScrollView>
  );
}
