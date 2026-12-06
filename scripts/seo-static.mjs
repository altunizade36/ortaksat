// Statik export SEO düzeltmesi.
//
// SORUN: expo-router/head (`<Head>`/`<Seo>`) statik export'ta HTML'e YAZILMIYOR
// — her sayfa +html.tsx'teki varsayılan başlıkla çıkıyor. Bu, JS çalıştırmayan
// crawler'lar (WhatsApp/Twitter/Facebook/LinkedIn/Slack + Bing ilk tarama) için
// TÜM sayfaların aynı başlık/açıklamayı göstermesi demek. Referans linki paylaşımı
// bu platformun büyüme motoru olduğundan bu kritik.
//
// ÇÖZÜM: export'tan sonra her bilinen statik rotanın HTML'indeki <title>, meta
// description, canonical ve OG/Twitter etiketlerini gerçek/benzersiz değerlerle
// güncelleriz. Dinamik /listing/:id zaten middleware.ts ile crawler'lara özel
// meta veriyor; burası statik landing/bilgi/blog sayfalarını kapsar.
import fs from "node:fs";
import { rewriteHtmlUrls } from "./url-aliases.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, "..", "dist-web");
const BASE = "https://www.ortaksat.com";
const OG_IMG = `${BASE}/og-cover.png`;

// category-tree.ts'i yükle (typescript+vm) → kategori hub başlıklarını GERÇEK etiketlerle
// (Türkçe diakritik: "İş Yeri", "Dizüstü", "Beyaz Eşya" — slug türevi "Is Yeri" DEĞİL) + kök-duyarlı
// niyet modifikatörüyle ("Satılık & Kiralık Konut", "Satılık Otomobil") üret. Yüklenemezse slug'a düşer.
const MODIFIER_LABELS = new Set(["Satılık", "Kiralık", "Devren Satılık", "Devren Kiralık", "Devren", "Kat Karşılığı Satılık", "Diğer"]);
const TRAIL_BY_SLUG = new Map();
let AMBIGUOUS_LABELS = new Set();
(function loadCategoryTree() {
  try {
    const require = createRequire(import.meta.url);
    const ts = require("typescript");
    const src = fs.readFileSync(path.join(__dirname, "..", "lib", "category-tree.ts"), "utf8");
    const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
    const mod = { exports: {} };
    const sandbox = { module: mod, exports: mod.exports, require, console };
    vm.createContext(sandbox);
    new vm.Script(js).runInContext(sandbox);
    AMBIGUOUS_LABELS = mod.exports.AMBIGUOUS_LABELS instanceof Set ? mod.exports.AMBIGUOUS_LABELS : new Set();
    (function walk(nodes, trail) {
      for (const n of nodes) {
        const t = [...trail, n];
        if (!TRAIL_BY_SLUG.has(n.slug)) TRAIL_BY_SLUG.set(n.slug, t);
        if (n.children) walk(n.children, t);
      }
    })(mod.exports.categoryTree || [], []);
  } catch (err) {
    console.warn(`seo-static: category-tree yüklenemedi (${err?.message ?? err}) — slug-türevi etiketlere düşülüyor.`);
  }
})();

// Bir kategori slug'ı için GERÇEK-etiketli + kök-duyarlı niyet modifikatörlü başlık + temiz etiket.
// Niyet ("Satılık & Kiralık"/"Satılık") YALNIZ net (ambiguous olmayan, zaten niyet-içermeyen) hub'larda
// → "Satılık Satılık"/"Satılık Vasıta Motosiklet" gibi çakışma/garabet önlenir (7467 slug'da 0 redundant).
function catTitleFor(slug) {
  const trail = TRAIL_BY_SLUG.get(slug);
  if (!trail || !trail.length) { const l = slugToLabel(slug); return { label: l, title: `${l} ilanları — Ortak satış | OrtakSat` }; }
  const node = trail[trail.length - 1];
  const parentLabel = trail.length >= 2 ? trail[trail.length - 2].label : "";
  const needsCtx = Boolean(parentLabel && AMBIGUOUS_LABELS.has(node.label));
  const modifierFirst = MODIFIER_LABELS.has(node.label);
  const label = needsCtx ? (modifierFirst ? `${node.label} ${parentLabel}` : `${parentLabel} ${node.label}`) : node.label;
  const rootSlug = trail[0]?.slug ?? "";
  const alreadyIntent = /satılık|kiralık|devren|ikinci el|sıfır|yedek/.test(label.toLocaleLowerCase("tr-TR"));
  let prefix = "";
  if (!needsCtx && !alreadyIntent) {
    if (rootSlug === "emlak") prefix = "Satılık & Kiralık ";
    else if (rootSlug === "vasita") prefix = "Satılık ";
  }
  return { label, title: `${prefix}${label} ilanları — Ortak satış | OrtakSat` };
}

// Envanter-gate'li şehir×kategori kombolarını (generate-sitemap üretir: ≥3 gerçek ilan) oku →
// yalnız bunlar index; gerisi noindex (thin-content). Tek doğruluk kaynağı sitemap ile aynı JSON.
let INDEXABLE_CITY = new Set();
try {
  const p = path.join(__dirname, "..", "lib", "indexable-city-pages.json");
  if (fs.existsSync(p)) { const arr = JSON.parse(fs.readFileSync(p, "utf8")); if (Array.isArray(arr)) INDEXABLE_CITY = new Set(arr); }
} catch { /* yoksa boş → hepsi noindex (güvenli varsayılan) */ }

// Her rota: dosya adı → { title, description, canonical, noindex?, jsonld? }
// Başlıklar benzersiz + anahtar-kelime odaklı; açıklamalar 150-165 karakter.
const ROUTES = {
  "index.html": {
    title: "OrtakSat — Ortak satışla kazan: ilan ver, paylaş, komisyon al",
    description:
      "İlanını ücretsiz aç, ortaklar kendi yöntemiyle tanıtsın, satış gerçekleşince komisyon kazan. Emlak, vasıta, elektronik, moda ve daha fazlası tek platformda.",
    canonical: "/"
  },
  "explore.html": {
    title: "İlanları keşfet — Emlak, vasıta, elektronik, moda | OrtakSat",
    description:
      "Binlerce ilan arasında ara ve filtrele; beğendiğin ürüne ortak ol, kendi yönteminle tanıt, satışta komisyon kazan. OrtakSat'ta keşfet.",
    canonical: "/explore"
  },
  "kategoriler.html": {
    title: "Tüm kategoriler — Emlak, vasıta, elektronik, ev & yaşam | OrtakSat",
    description:
      "OrtakSat'taki tüm kategorileri keşfet: emlak, vasıta, elektronik, moda, ev & yaşam, anne & bebek, spor ve daha fazlası. İlan ver ya da ortak ol, kazan.",
    canonical: "/kategoriler"
  },
  "harita.html": {
    title: "İlan haritası — İllere göre ilanlar | OrtakSat",
    description:
      "Türkiye genelinde OrtakSat ilanlarının illere göre dağılımı. Haritada bir ile dokun, o ildeki ilanları ve ortaklığa açık fırsatları gör.",
    canonical: "/harita"
  },
  // /ortaklar dizini — export yolu belirsiz (folder-index) → iki olası dosya adı da tanımlı, patch()
  // var olanı yamalar, olmayan sessizce atlanır.
  "ortaklar.html": {
    title: "Ortaklar — Ürün paylaşıp komisyon kazanan satış ortakları | OrtakSat",
    description:
      "OrtakSat satış ortaklarını keşfet: kategori ve performansa göre filtrele, güvendiğin ortağın önerdiği komisyonlu ürünleri incele. Ortak ol, birlikte kazanın.",
    canonical: "/ortaklar"
  },
  "ortaklar/index.html": {
    title: "Ortaklar — Ürün paylaşıp komisyon kazanan satış ortakları | OrtakSat",
    description:
      "OrtakSat satış ortaklarını keşfet: kategori ve performansa göre filtrele, güvendiğin ortağın önerdiği komisyonlu ürünleri incele. Ortak ol, birlikte kazanın.",
    canonical: "/ortaklar"
  },
  // PILLAR / cornerstone — niş bilgi head-term'leri ("ortak satış nedir" vb) + FAQ zengin sonucu.
  "ortak-satis-nedir.html": {
    title: "Ortak Satış Nedir? Komisyonla Satış ve Satış Ortaklığı Rehberi | OrtakSat",
    description:
      "Ortak satış nedir, nasıl çalışır ve komisyonla satış nasıl yapılır? Satıcı, ortak ve alıcı için sermayesiz, risksiz ortak satış modelini adım adım öğren. OrtakSat aracı platformdur.",
    canonical: "/ortak-satis-nedir",
    jsonld: JSON.stringify({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        ["Ortak satış nedir?", "Ortak satış, bir satıcının ürününü kendi takipçisi veya çevresiyle tanıtan 'ortaklar' aracılığıyla sattığı modeldir. Satış gerçekleşince ortak, satıcının önceden belirlediği komisyonu kazanır. Sermaye, stok veya ön ödeme gerektirmez."],
        ["Ortak satış ile bayilik/dropshipping aynı şey mi?", "Hayır. Bayilikte ürünü satın alıp yeniden satarsın; dropshipping'de siparişi sen yönetirsin. Ortak satışta ise ürün ve satış satıcıda kalır — sen yalnızca tanıtır, yönlendirir ve satış olunca komisyon alırsın. Risk ve maliyet yok."],
        ["Komisyonla satış nasıl yapılır?", "Satıcı ilanını açar ve komisyon oranını (yüzde ya da sabit tutar) belirler. Ortak, ürünü Instagram, TikTok, WhatsApp veya kendi yöntemiyle tanıtır. Alıcı satıcıyla iletişime geçip satın alır; satış onaylanınca ortak komisyonunu satıcıdan alır."],
        ["OrtakSat para veya kargo işine karışıyor mu?", "Hayır. OrtakSat aracı bir ilan ve eşleşme platformudur; para tutmaz, ödeme almaz, kargo yapmaz. Ödeme ve teslimat her zaman alıcı ile satıcı arasında yapılır."],
        ["Ortak olmak için ne gerekir?", "Ücretsiz bir hesap yeterli. Beğendiğin ürüne 'Ortak Ol' talebi gönderirsin; satıcı kabul edince paylaşıma başlarsın. Zorunlu link, minimum takipçi veya aidat yoktur."]
      ].map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } }))
    })
  },
  "create.html": {
    title: "Ücretsiz ilan ver — Komisyonunu belirle, ortakların sattırsın | OrtakSat",
    description:
      "İlanını dakikalar içinde oluştur, ortaklara vereceğin komisyonu belirle. Ortaklar ürününü paylaşsın, sen sadece satış gerçekleştiğinde komisyon öde.",
    canonical: "/create"
  },
  "partner.html": {
    title: "Ortak ol — Ürün paylaş, satışta komisyon kazan | OrtakSat",
    description:
      "Sermaye yok, stok yok, risk yok. Beğendiğin ürüne ortak ol, kendi yönteminle tanıt, sattığında komisyonunu kazan. Ücretsiz, zorunlu link/takip yok.",
    canonical: "/partner"
  },
  "ortak-kazanc.html": {
    title: "Komisyon Hesaplama & Ortak Kazanç Hesaplayıcı — Ne Kadar Kazanırsın? | OrtakSat",
    description:
      "Ücretsiz komisyon ve ortak kazanç hesaplayıcı: takipçi sayını, aylık paylaşımını ve ortalama komisyonu gir, ortak satışla aylık tahmini kazancını gör. Sermaye ve stok gerekmez.",
    canonical: "/ortak-kazanc",
    jsonld: JSON.stringify([
      {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        name: "OrtakSat Ortak Kazanç & Komisyon Hesaplayıcı",
        url: "https://www.ortaksat.com/ortak-kazanc",
        applicationCategory: "FinanceApplication",
        operatingSystem: "Web",
        offers: { "@type": "Offer", price: 0, priceCurrency: "TRY" },
        description: "Takipçi sayını, aylık paylaşımını ve ortalama komisyonu gir; ortak satışla aylık tahmini kazancını ücretsiz hesapla."
      },
      {
        "@context": "https://schema.org",
        "@type": "HowTo",
        name: "Ortak satış kazancı nasıl hesaplanır?",
        step: [
          { "@type": "HowToStep", name: "Takipçi sayını gir", text: "Ürünü tanıtacağın kitleyi (takipçi/çevre) belirle." },
          { "@type": "HowToStep", name: "Aylık paylaşımını gir", text: "Ayda kaç ürün/paylaşım yapacağını seç." },
          { "@type": "HowToStep", name: "Ortalama komisyonu gir", text: "Satış başına alacağın ortalama komisyonu (₺) belirle." },
          { "@type": "HowToStep", name: "Sonucu gör", text: "Tahmini aylık kazancını anında gör. OrtakSat garanti vermez; komisyonu satıcı doğrudan öder." }
        ]
      }
    ])
  },
  "kurumsal.html": {
    title: "Kurumsal Satıcılar — XML ile Toplu İlan ve Komisyonlu Satış Ağı | OrtakSat",
    description:
      "Ürün XML bağlantını ya da CSV dosyanı OrtakSat'a bağla; fiyat ve stoklar kendiliğinden güncellensin, ortaklar ürünlerini tanıtsın. Ücretsiz; yalnız satışta komisyon ödersin.",
    canonical: "/kurumsal"
  },
  "satici-ol.html": {
    title: "Satıcı ol — Ürününü ortaklarla daha çok kişiye sattır | OrtakSat",
    description:
      "İlanını aç, komisyonunu belirle, yüzlerce ortak ürününü paylaşsın. Reklam bütçesi yakmadan, yalnız satış olduğunda komisyon ödeyerek büyü.",
    canonical: "/satici-ol"
  },
  "sosyal-medya-kazanc.html": {
    title: "Sosyal medyadan para kazan — Takipçilerinle komisyon kazan | OrtakSat",
    description:
      "Instagram, TikTok, YouTube veya WhatsApp gruplarındaki kitleni gelire dönüştür. Ürün seç, kendi yönteminle tanıt, satışta komisyon kazan.",
    canonical: "/sosyal-medya-kazanc"
  },
  "alici.html": {
    title: "Alıcılar için — Güvenli, şeffaf ve avantajlı alışveriş | OrtakSat",
    description:
      "OrtakSat'ta ürünleri keşfet, satıcı ve ortaklarla güvenle iletişim kur. Şeffaf komisyon, doğrulanmış satıcılar ve güven odaklı bir pazar.",
    canonical: "/alici"
  },
  "trust.html": {
    title: "Güven Merkezi — Doğrulama, şeffaflık ve şikayet | OrtakSat",
    description:
      "Satıcı/ortak doğrulama, güven puanı, şikayet yönetimi ve şeffaf süreçler. OrtakSat'ı güvenli bir ortak satış ortamı yapan ilkeler ve araçlar.",
    canonical: "/trust"
  },
  "guvenli-alisveris.html": {
    title: "Güvenli alışveriş rehberi — Dolandırıcılıktan korun | OrtakSat",
    description:
      "Ödeme, teslimat ve iletişimde nelere dikkat etmelisin? OrtakSat'ta güvenli alışveriş için pratik ipuçları ve kırmızı bayraklar.",
    canonical: "/guvenli-alisveris"
  },
  "nasil-calisir.html": {
    title: "OrtakSat nasıl çalışır? Satıcı, ortak ve alıcı için | OrtakSat",
    description:
      "Satıcı ilan verir ve komisyonu belirler, ortak ürünü tanıtır, satışta komisyonu satıcıdan alır. OrtakSat para tutmaz, pay almaz. Adım adım anlatım ve sık sorulanlar.",
    canonical: "/nasil-calisir",
    jsonld: howItWorksLd()
  },
  "hakkimizda.html": {
    title: "Hakkımızda — OrtakSat ortak satış pazaryeri",
    description:
      "OrtakSat; satıcıyı, ortağı ve alıcıyı buluşturan bir ortak satış pazaryeridir. Misyonumuz, şeffaf komisyonla herkese kazandıran güvenli bir pazar kurmak.",
    canonical: "/hakkimizda"
  },
  "iletisim.html": {
    title: "İletişim ve destek — destek@ortaksat.com | OrtakSat",
    description:
      "OrtakSat ile iletişime geç: destek, şikayet, dolandırıcılık bildirimi ve KVKK talepleri için destek@ortaksat.com. Sorularını yanıtlıyoruz.",
    canonical: "/iletisim"
  },
  "sss.html": {
    title: "Sıkça Sorulan Sorular — Komisyon, ortaklık, ödeme | OrtakSat",
    description:
      "OrtakSat hakkında merak edilenler: komisyon kim belirler, ortaklık ücretli mi, ödemeni nasıl alırsın, hangi ürünler satılabilir? Cevaplar burada.",
    canonical: "/sss",
    jsonld: faqJsonLd()
  },
  "blog.html": {
    title: "Blog — Ortak satış, komisyon ve e-ticaret rehberleri | OrtakSat",
    description:
      "Ortak satış, komisyonla kazanç, sosyal medya pazarlaması ve güvenli e-ticaret üzerine pratik rehberler ve gerçek ipuçları. OrtakSat blog.",
    canonical: "/blog"
  },
  "legal.html": {
    title: "Yasal & Destek — Sözleşmeler, KVKK, gizlilik | OrtakSat",
    description:
      "OrtakSat kullanıcı sözleşmesi, gizlilik politikası, KVKK aydınlatma metni ve mesafeli hizmet koşulları. Tüm yasal belgeler tek sayfada.",
    canonical: "/legal"
  },
  "kvkk.html": {
    title: "KVKK ve Veri Talepleri — Kişisel veri hakların | OrtakSat",
    description:
      "Kişisel verilerinin işlenmesi, saklanması ve haklarının kullanımı. KVKK kapsamında veri talebi için destek@ortaksat.com üzerinden başvurabilirsin.",
    canonical: "/kvkk"
  },
  "hesap-silme.html": {
    title: "Hesap Silme — Hesabını ve verilerini sil | OrtakSat",
    description:
      "OrtakSat hesabını ve kişisel verilerini nasıl sileceğin, nelerin silinip nelerin saklandığı ve 30 günlük geri alma süresi. Giriş yaparak ya da destek@ortaksat.com üzerinden talep açabilirsin.",
    canonical: "/hesap-silme"
  }
};

// Arama sonuçlarına girmemesi gereken hesap/aksiyon sayfaları → noindex.
const NOINDEX = [
  "auth.html", "admin.html", "profile.html", "profile-edit.html", "favorites.html",
  "notifications.html", "notifications-tab.html", "earnings.html", "messages.html",
  "menu.html", "hosgeldin.html", "seller.html", "create-action.html", "trust-action.html", "magaza-sirasi.html",
  // 2026-11-14: giriş gerektiren / kişisel sayfalar dizine açık kalmıştı (hepsi aynı genel başlıkla listelenebiliyordu).
  "account-security.html", "account-settings.html", "notification-settings.html", "engellenenler.html", "following.html",
  "offers.html", "buyer-requests.html", "report.html", "reports.html", "review.html", "support.html", "toplu-ilan.html",
  "market-tools.html", "mobile-tools.html", "_sitemap.html", "+not-found.html", "404.html"
];

function faqJsonLd() {
  const faq = [
    ["ortaksat ürünü kendisi mi satıyor?", "Hayır. ortaksat alıcıyı satıcıya ve ortağa bağlayan bir pazardır. Satış ve teslimat satıcı ile alıcı arasında gerçekleşir; platform süreci ve komisyonu takip eder."],
    ["Ortak olmak için ücret ödüyor muyum?", "Hayır. Ortaklık ücretsizdir. Sadece satış gerçekleştiğinde, satıcının ilanında belirttiği komisyonu kazanırsın."],
    ["Komisyonu kim belirler?", "Komisyon oranını veya sabit tutarını ilanı açan satıcı belirler. Ortak, bağlantıyı paylaşmadan önce kazancını ilan detayında görür."],
    ["Hangi ürünler satılabilir?", "Yasal her ürün ve hizmet: emlak, elektronik, moda, ev & yaşam, anne & bebek, spor, hediye ve daha fazlası. Yasak veya sahte ürünler moderasyon tarafından kaldırılır."],
    ["Ödememi nasıl alırım?", "Kazandığın komisyonlar ortak panelinde bekliyor/onaylandı/ödendi olarak listelenir. Ödeme akışı ilk sürümde manuel takip edilir; ödeme sağlayıcı entegrasyonu yol haritasındadır."]
  ];
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } }))
  });
}

// "Nasıl Çalışır" sayfasının sık sorulan soruları → FAQPage yapısal verisi. Metin TEK yerde durur:
// app/nasil-calisir.tsx içindeki FAQ dizisinden okunur (elle kopya tutulursa sayfayla ayrışır).
// İşlev bildirimi olarak yazıldı: ROUTES nesnesi modül yüklenirken çağırır (const yardımcılar henüz tanımsız).
function howItWorksLd() {
  try {
    const src = fs.readFileSync(path.join(__dirname, "..", "app", "nasil-calisir.tsx"), "utf8");
    const start = src.indexOf("const FAQ:");
    const end = start < 0 ? -1 : src.indexOf("\n];", start);
    if (start < 0 || end < 0) return undefined;
    const block = src.slice(start, end);
    const plain = (s) => s.replace(/\\"/g, '"');
    const items = [...block.matchAll(/\{\s*q:\s*"((?:[^"\\]|\\.)*)",\s*a:\s*"((?:[^"\\]|\\.)*)"\s*\}/g)].map((m) => [plain(m[1]), plain(m[2])]);
    if (items.length === 0) return undefined;
    return JSON.stringify({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: items.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } }))
    });
  } catch {
    return undefined;
  }
}

// JSON-LD gövdesinde "</script" dizisi etiketi erken kapatıp HTML enjeksiyonuna yol açar (ör. blog başlığı).
const ldSafe = (j) => String(j).replace(/</g, "\\u003c");
const escText = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s) => escText(s).replace(/"/g, "&quot;");

// property="og:title" veya name="description" içeren <meta> etiketinin content'ini değiştir.
function setMeta(html, attr, key, content) {
  const re = new RegExp(`<meta\\b[^>]*\\b${attr}="${key}"[^>]*>`, "i");
  return html.replace(re, (tag) => {
    if (/content="/i.test(tag)) return tag.replace(/content="[^"]*"/i, `content="${escAttr(content)}"`);
    return tag.replace(/\s*\/?>\s*$/, ` content="${escAttr(content)}">`);
  });
}

function patch(file, meta) {
  const fp = path.join(DIST, file);
  if (!fs.existsSync(fp)) return false;
  let html = fs.readFileSync(fp, "utf8");
  const { title, description, canonical, noindex, jsonld } = meta;

  if (title) {
    html = html.replace(/<title>[^<]*<\/title>/i, `<title>${escText(title)}</title>`);
    html = setMeta(html, "property", "og:title", title);
    html = setMeta(html, "name", "twitter:title", title);
  }
  if (description) {
    html = setMeta(html, "name", "description", description);
    html = setMeta(html, "property", "og:description", description);
    html = setMeta(html, "name", "twitter:description", description);
  }

  const inject = [];
  if (canonical) {
    const url = canonical === "/" ? BASE : `${BASE}${canonical}`;
    html = setMeta(html, "property", "og:url", url);
    if (!/rel="canonical"/i.test(html)) inject.push(`<link rel="canonical" href="${escAttr(url)}"/>`);
  }
  if (noindex && !/name="robots"/i.test(html)) inject.push('<meta name="robots" content="noindex, follow"/>');
  if (jsonld) inject.push(`<script type="application/ld+json">${ldSafe(jsonld)}</script>`);

  if (inject.length) html = html.replace(/<\/head>/i, `${inject.join("")}</head>`);

  fs.writeFileSync(fp, html, "utf8");
  return true;
}

// lib/blog.ts'ten slug + title + excerpt + author + date + image çıkar (statik blog SEO'su).
// Blok-tabanlı: her `slug:` ile bir sonrakine kadarki metinden alanları tek tek çeker
// (bazı alanlar eksik olsa da yazı atlanmaz).
const TR_MONTHS = { ocak: "01", "şubat": "02", subat: "02", mart: "03", nisan: "04", "mayıs": "05", mayis: "05", haziran: "06", temmuz: "07", "ağustos": "08", agustos: "08", "eylül": "09", eylul: "09", "ekim": "10", "kasım": "11", kasim: "11", "aralık": "12", aralik: "12" };
function trDateToIso(s) {
  if (!s) return null;
  const m = String(s).trim().match(/^(\d{1,2})\s+([A-Za-zçÇğĞıİöÖşŞüÜ]+)\s+(\d{4})$/);
  if (!m) return null;
  const mo = TR_MONTHS[m[2].toLocaleLowerCase("tr-TR")];
  if (!mo) return null;
  return `${m[3]}-${mo}-${String(m[1]).padStart(2, "0")}`;
}
const unesc = (s) => (s == null ? s : s.replace(/\\"/g, '"'));
function field(block, key, re) {
  const m = block.match(re);
  return m ? unesc(m[1]) : null;
}
function blogPosts() {
  try {
    const src = fs.readFileSync(path.join(__dirname, "..", "lib", "blog.ts"), "utf8");
    const posts = [];
    const slugRe = /slug:\s*"([^"]+)"/g;
    const marks = [];
    let sm;
    while ((sm = slugRe.exec(src))) marks.push({ slug: sm[1], idx: sm.index });
    for (let i = 0; i < marks.length; i++) {
      const block = src.slice(marks[i].idx, i + 1 < marks.length ? marks[i + 1].idx : marks[i].idx + 4000);
      const title = field(block, "title", /title:\s*"((?:[^"\\]|\\.)*)"/);
      const excerpt = field(block, "excerpt", /excerpt:\s*"((?:[^"\\]|\\.)*)"/);
      if (!title || !excerpt) continue;
      posts.push({
        slug: marks[i].slug,
        title,
        excerpt,
        author: field(block, "author", /author:\s*"((?:[^"\\]|\\.)*)"/) || "OrtakSat Editör Ekibi",
        date: field(block, "date", /date:\s*"([^"]+)"/)
      });
    }
    return posts;
  } catch {
    return [];
  }
}

// Blog yazısı için BlogPosting + BreadcrumbList JSON-LD (tek <script>'te dizi olarak).
function blogArticleLd(p) {
  const url = `${BASE}/blog/${p.slug}`;
  const iso = trDateToIso(p.date);
  // Yazı kapakları kodla çizilir (components/blog-cover.tsx); paylaşım görseli olarak sitenin kendi kapağı kullanılır.
  const image = OG_IMG;
  const article = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: p.title,
    description: p.excerpt,
    image,
    author: { "@type": "Organization", name: p.author, url: BASE },
    publisher: { "@type": "Organization", name: "OrtakSat", logo: { "@type": "ImageObject", url: `${BASE}/icon.png` } },
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    inLanguage: "tr-TR",
    ...(iso ? { datePublished: iso, dateModified: iso } : {})
  };
  const crumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Ana Sayfa", item: `${BASE}/` },
      { "@type": "ListItem", position: 2, name: "Blog", item: `${BASE}/blog` },
      { "@type": "ListItem", position: 3, name: p.title, item: url }
    ]
  };
  return JSON.stringify([article, crumbs]);
}

// --- Dinamik landing sayfaları (kategori + şehir): expo-router/head data-rh
// etiketlerini TEK VE TEMİZ hale getir + yapısal veri (Breadcrumb/CollectionPage/FAQ)
// enjekte et. Bu ~176 sayfa (56 kategori + ~120 şehir) SEO'nun en büyük fırsatı:
// önceden generic dublike <title>/description ile çıkıyorlardı. ---

// HTML entity'lerini düz metne çöz — data-rh değerleri zaten HTML-escaped'dir;
// escText/escAttr yeniden encode edeceği için önce çözmezsek çift-encode olur
// (ör. "İstanbul&#x27;da" → "İstanbul&amp;#x27;da").
function decodeEntities(s) {
  return s == null ? s : s
    .replace(/&#x27;/gi, "'").replace(/&#39;/g, "'").replace(/&apos;/gi, "'")
    .replace(/&quot;/gi, '"').replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&"); // &amp; EN SON (aksi halde &amp;#x27; yanlış çözülür)
}

// react-helmet (expo-router/head) data-rh etiketinden gerçek/hesaplanmış değeri çek (entity çözülmüş).
function extractRh(html, re) {
  const m = html.match(re);
  return m ? decodeEntities(m[1]) : null;
}

// Bir dinamik sayfanın TÜM SEO head'ini yeniden yaz: dublike title/desc/og temizle,
// tek temiz set + canonical + robots(index) + JSON-LD dizisi enjekte et.
function rewriteSeoHead(fp, { title, description, canonicalUrl, jsonld, noindex, ogImage }) {
  const shareImg = ogImage || OG_IMG; // sayfaya özel görsel varsa onu, yoksa marka OG kartı
  if (!fs.existsSync(fp)) return false;
  let html = fs.readFileSync(fp, "utf8");

  // 1) Tüm <title>…</title> (generic + data-rh) ve ilgili meta/canonical/robots'ları SİL.
  html = html.replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, "");
  html = html.replace(/<meta\b[^>]*\bname="description"[^>]*>/gi, "");
  html = html.replace(/<meta\b[^>]*\bname="robots"[^>]*>/gi, "");
  html = html.replace(/<meta\b[^>]*\bproperty="og:(?:title|description|url|image)"[^>]*>/gi, "");
  html = html.replace(/<meta\b[^>]*\bname="twitter:(?:title|description|image|card)"[^>]*>/gi, "");
  html = html.replace(/<link\b[^>]*\brel="canonical"[^>]*>/gi, "");

  // 2) Tek temiz SEO bloğu kur.
  const block = [
    `<title>${escText(title)}</title>`,
    `<meta name="description" content="${escAttr(description)}"/>`,
    `<link rel="canonical" href="${escAttr(canonicalUrl)}"/>`,
    `<meta name="robots" content="${noindex ? "noindex, follow" : "index, follow"}"/>`,
    `<meta property="og:title" content="${escAttr(title)}"/>`,
    `<meta property="og:description" content="${escAttr(description)}"/>`,
    `<meta property="og:url" content="${escAttr(canonicalUrl)}"/>`,
    `<meta property="og:image" content="${escAttr(shareImg)}"/>`,
    `<meta name="twitter:card" content="summary_large_image"/>`,
    `<meta name="twitter:title" content="${escAttr(title)}"/>`,
    `<meta name="twitter:description" content="${escAttr(description)}"/>`,
    `<meta name="twitter:image" content="${escAttr(shareImg)}"/>`,
    ...jsonld.map((j) => `<script type="application/ld+json">${ldSafe(j)}</script>`)
  ].join("");

  html = html.replace(/<\/head>/i, `${block}</head>`);
  fs.writeFileSync(fp, html, "utf8");
  return true;
}

const RH_TITLE = /<title data-rh="true">([^<]*)<\/title>/i;
const RH_DESC = /<meta data-rh="true" name="description" content="([^"]*)"/i;

function breadcrumbLd(items) {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: it.url }))
  });
}
function collectionLd(name, description, url, crumbs) {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name,
    description,
    url,
    isPartOf: { "@type": "WebSite", name: "OrtakSat", url: BASE },
    breadcrumb: { "@type": "BreadcrumbList", itemListElement: crumbs.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: it.url })) }
  });
}
function catFaqLd(label) {
  const faq = [
    [`${label} ilanları OrtakSat'ta nasıl satılır?`, "İlanını ücretsiz eklersin ve komisyon oranını kendin belirlersin. Ortaklar ürününü kendi takipçisiyle paylaşır; satış olursa komisyonu anlaştığın kanaldan doğrudan ortağa ödersin. Ödeme ve teslimat alıcı ile satıcı arasında yapılır."],
    [`${label} kategorisinde komisyon oranını kim belirler?`, "İlanı açan satıcı belirler — yüzde (%) veya sabit tutar (₺) olarak. Ortak, paylaşmadan önce kazancını ilanda net görür."],
    [`OrtakSat ${label.toLocaleLowerCase("tr-TR")} alım satımında ödeme veya kargo yapar mı?`, "Hayır. OrtakSat aracı bir ilan ve eşleşme platformudur; para tutmaz, kargo yapmaz. Ödeme ve teslimatı alıcı ile satıcı kendi arasında yapar."],
    [`${label} ürününü ortak olarak nasıl paylaşırım?`, "Ürüne ortak olursun; satıcı onaylayınca ürünü Instagram, TikTok veya WhatsApp'ta KENDİ yönteminle tanıtırsın. Sattığında anlaştığın komisyonu satıcıdan alırsın. Zorunlu link veya takip yoktur."]
  ];
  return JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
}

// slug → okunur etiket (data-rh yoksa yedek). Örn "cep-telefonu" → "Cep Telefonu".
function slugToLabel(slug) {
  return slug.split("-").map((w) => (w ? w[0].toLocaleUpperCase("tr-TR") + w.slice(1) : w)).join(" ");
}

function patchCategoryHub(fp, slug) {
  // Başlık/etiket ARTIK category-tree'den (gerçek Türkçe etiket + niyet modifikatörü). expo-router/head
  // statik export'a YAZMADIĞI için eski rhTitle hep boştu → slug-türevi bozuk-Türkçe başlık kullanılıyordu.
  const { label, title } = catTitleFor(slug);
  const description = `${label} kategorisindeki ortak satış ilanlarını keşfet. Komisyonlu ürünleri incele, ortak ol ve kazan. OrtakSat aracıdır; ödeme ve teslimat taraflar arasındadır.`;
  const url = `${BASE}/kategori/${slug}`;
  const crumbs = [
    { name: "Ana Sayfa", url: `${BASE}/` },
    { name: "Kategoriler", url: `${BASE}/kategoriler` },
    { name: label, url }
  ];
  return rewriteSeoHead(fp, { title, description, canonicalUrl: url, jsonld: [breadcrumbLd(crumbs), collectionLd(title, description, url, crumbs), catFaqLd(label)] });
}

function patchCityPage(fp, slug, citySlug) {
  const city = slugToLabel(citySlug);
  const label = catTitleFor(slug).label; // gerçek Türkçe kategori etiketi (slug-türevi bozuk-Türkçe değil)
  const title = `${city}'da Komisyonla ${label} İlanları | OrtakSat`;
  const description = `${city}'da komisyonlu ${label.toLocaleLowerCase("tr-TR")} ürünlerini keşfet. ${city} için ${label} kategorisindeki ortak satış ilanlarını incele, ortak ol ve kazan. OrtakSat aracıdır; ödeme ve teslimat taraflar arasındadır.`;
  const url = `${BASE}/kategori/${slug}/${citySlug}`;
  const crumbs = [
    { name: "Ana Sayfa", url: `${BASE}/` },
    { name: "Kategoriler", url: `${BASE}/kategoriler` },
    { name: label, url: `${BASE}/kategori/${slug}` },
    { name: `${city} ${label}`, url }
  ];
  // Envanter-gate: ≥3 gerçek ilanı olan şehir×kategori kombosu index'lenir; gerisi noindex
  // (ince/yinelenen içerik — yine de follow: hub'a link akışı korunur). Envanter büyüdükçe OTO-açılır.
  const indexable = INDEXABLE_CITY.has(`${slug}/${citySlug}`);
  return rewriteSeoHead(fp, { title, description, canonicalUrl: url, jsonld: [breadcrumbLd(crumbs), collectionLd(title, description, url, crumbs)], noindex: !indexable });
}

// Export yapısı: kategori/<slug>/index.html = HUB, kategori/<slug>/<sehir>.html = şehir.
// (kategori/[slug] ve kategori/[slug].html dinamik fallback şablonlarıdır → atla.)
function patchDynamicSeo() {
  const katDir = path.join(DIST, "kategori");
  if (!fs.existsSync(katDir)) return { hubs: 0, cities: 0 };
  let hubs = 0, cities = 0;

  for (const slug of fs.readdirSync(katDir)) {
    if (slug.startsWith("[")) continue; // [slug] / [slug].html fallback şablonları
    const sub = path.join(katDir, slug);
    if (!fs.statSync(sub).isDirectory()) continue;
    for (const f of fs.readdirSync(sub)) {
      if (!f.endsWith(".html")) continue;
      const fp = path.join(sub, f);
      if (f === "index.html") {
        if (patchCategoryHub(fp, slug)) hubs++;
      } else {
        if (patchCityPage(fp, slug, f.replace(/\.html$/, ""))) cities++;
      }
    }
  }
  return { hubs, cities };
}

// ───────────── SDK 58: expo-router/head (react-helmet) artık statik HTML'e YAZMIYOR ─────────────
// SDK 54'te <Head>/<Seo> etiketleri export edilen HTML'in <head> BAŞINA `data-rh="true"` ile
// basılıyordu (ilk etiket geçerli olduğundan +html.tsx'teki genel başlığı eziyordu). SDK 58'de
// bu etiketler yalnız JS yüklenince ekleniyor → JS çalıştırmayan okuyucular (paylaşım önizlemesi,
// bazı botlar) ROUTES/blog/kategori yamalarının DIŞINDA kalan sayfalarda genel başlığı görürdü.
// Aynı etiketleri aynı yere ve aynı `data-rh` işaretiyle burada basıyoruz: çıktı SDK 54 ile eş,
// istemcide react-helmet bu etiketleri eskisi gibi devralır (çift meta oluşmaz).
// DİKKAT: metinler ilgili sayfadaki <Seo>/<Head> ile AYNI kalmalı (sayfa metni değişirse burayı da güncelle).
const RH_DEFAULT_TITLE = "OrtakSat — Ortak satış ve ilan platformu"; // app/_layout.tsx varsayılan <Head>
const RH_DEFAULT_DESC = "OrtakSat: ürünlerini ortak sat, komisyon kazan. Emlak, vasıta, elektronik ve daha fazlası. Aracı platform — ödeme ve teslimat taraflar arasında gerçekleşir.";
const rhMark = (tag) => tag.replace(/^<(\w+)/, '<$1 data-rh="true"');

// components/seo.tsx <Seo> ile AYNI etiketler, AYNI sıra.
function rhSeo({ title, description, path: p, noindex }) {
  const url = p ? `${BASE}${p}` : null;
  return [
    `<title>${escText(title)}</title>`,
    `<meta name="description" content="${escAttr(description)}"/>`,
    noindex ? '<meta name="robots" content="noindex, follow"/>' : null,
    '<meta property="og:type" content="website"/>',
    '<meta property="og:site_name" content="OrtakSat"/>',
    `<meta property="og:title" content="${escAttr(title)}"/>`,
    `<meta property="og:description" content="${escAttr(description)}"/>`,
    url ? `<meta property="og:url" content="${escAttr(url)}"/>` : null,
    `<meta property="og:image" content="${OG_IMG}"/>`,
    '<meta name="twitter:card" content="summary_large_image"/>',
    `<meta name="twitter:title" content="${escAttr(title)}"/>`,
    `<meta name="twitter:description" content="${escAttr(description)}"/>`,
    `<meta name="twitter:image" content="${OG_IMG}"/>`,
    url ? `<link rel="canonical" href="${escAttr(url)}"/>` : null
  ].filter(Boolean);
}
// Doğrudan <Head> kullanan sayfalar: yalnız başlık/açıklama (+ robots/canonical).
function rhBasic({ title = RH_DEFAULT_TITLE, description = RH_DEFAULT_DESC, noindex, canonical }) {
  return [
    `<title>${escText(title)}</title>`,
    `<meta name="description" content="${escAttr(description)}"/>`,
    noindex ? '<meta name="robots" content="noindex, follow"/>' : null,
    canonical ? `<link rel="canonical" href="${escAttr(canonical)}"/>` : null
  ].filter(Boolean);
}
const RH_PAGES = {
  "auth.html": rhSeo({ title: "Giriş yap veya ücretsiz üye ol | OrtakSat", description: "OrtakSat hesabına giriş yap ya da saniyeler içinde ücretsiz üye ol; ilan ver, ortak ol, kazanmaya başla.", path: "/auth", noindex: true }),
  "cerez-politikasi.html": rhSeo({ title: "Çerez Politikası | OrtakSat", description: "OrtakSat, sizi izleyen üçüncü taraf çerezleri kullanmaz. Yalnızca hizmetin çalışması için gerekli işlevsel depolamayı kullanırız.", path: "/cerez-politikasi" }),
  "gizlilik-politikasi.html": rhSeo({ title: "Gizlilik Politikası | OrtakSat", description: "Gizliliğiniz bizim için önemlidir. Bu politika, OrtakSat'ı kullanırken kişisel verilerinizin nasıl toplandığını, işlendiğini ve korunduğunu açıklar.", path: "/gizlilik-politikasi" }),
  "kullanim-sartlari.html": rhSeo({ title: "Kullanım Şartları | OrtakSat", description: "OrtakSat'ı kullanmadan önce lütfen bu şartları okuyun. Platform aracı bir hizmettir; satış, ödeme ve teslimat kullanıcılar arasındaki anlaşmalardan ibarettir.", path: "/kullanim-sartlari" }),
  "guven-merkezi.html": rhSeo({ title: "Güven ve İşlem Merkezi | OrtakSat", description: "Anlaşmalarını, satış ve komisyon sürecini takip et.", noindex: true }),
  "guven-profili.html": rhSeo({ title: "Güven Karnesi | OrtakSat", description: "Gerçek ve doğrulanmış işlem geçmişine dayanan rol bazlı değerlendirmeler.", noindex: true }),
  "guven-yonlendirme.html": rhSeo({ title: "Alıcı Yönlendirme | OrtakSat", description: "Alıcı yönlendirmesini doğrula.", noindex: true }),
  "i/[slug].html": rhSeo({ title: "Ürüne yönlendiriliyorsun — OrtakSat", description: "OrtakSat ürün sayfası.", path: "/i", noindex: true }),
  "onay/[token].html": rhSeo({ title: "Satış onayı — OrtakSat", description: "OrtakSat satış onay sayfası.", path: "/onay", noindex: true }),
  "hosgeldin.html": rhBasic({ title: "Hoş geldin — Nasıl başlamak istersin? | OrtakSat", description: "OrtakSat'a hoş geldin. Satıcı olarak ürününü komisyonla sattır, ortak olarak sosyal medyadan komisyon kazan, ya da ürünleri keşfet.", noindex: true, canonical: `${BASE}/hosgeldin` }),
  "davet/index.html": rhBasic({ title: "Arkadaşını Davet Et | OrtakSat" }),
  "davet/[code].html": rhBasic({ title: "Bir arkadaşın seni OrtakSat'a davet etti", noindex: true }),
  "(tabs)/index.html": rhBasic({ title: "OrtakSat — Komisyonla Ortak Satış Platformu | İlan Ver, Ortak Ol Kazan", description: "OrtakSat: ürününü ücretsiz listele, komisyonunu belirle; ortaklar kendi yöntemiyle tanıtıp senin için satsın. Sıfır sermaye ile ortak ol, satışta komisyon kazan.", canonical: `${BASE}/` })
};
// <Seo> kullanan ve rewriteSeoHead ile yamalanan bilgi sayfaları: başlık/açıklama orada yeniden
// yazılır; <Seo>'dan geriye og:type + og:site_name kalırdı.
const RH_SITE_PAGES = ["hakkimizda.html", "hesap-silme.html", "iletisim.html", "kvkk.html", "legal.html", "sss.html", "trust.html"];
const RH_SITE_TAGS = ['<meta property="og:type" content="website"/>', '<meta property="og:site_name" content="OrtakSat"/>'];
// Blog yazıları (app/blog/[slug].tsx): makale türü + site adı + yerel ayar kalırdı.
const RH_BLOG_TAGS = ['<meta property="og:type" content="article"/>', '<meta property="og:site_name" content="OrtakSat"/>', '<meta property="og:locale" content="tr_TR"/>'];

function injectHelmetHead() {
  const blogFiles = new Set(blogPosts().map((p) => `blog/${p.slug}.html`));
  let n = 0;
  (function walk(dir, rel) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      const fp = path.join(dir, e.name);
      if (e.isDirectory()) { walk(fp, r); continue; }
      if (!e.name.endsWith(".html") || r === "_sitemap.html") continue;
      let html = fs.readFileSync(fp, "utf8");
      // Yalnız uygulama sayfaları (public/ kopyaları — offline.html — hariç); tekrar çalıştırmada atla.
      if (!html.includes('id="root"') || html.includes('data-rh="true"')) continue;
      const tags = RH_PAGES[r] ?? (blogFiles.has(r) ? RH_BLOG_TAGS : RH_SITE_PAGES.includes(r) ? RH_SITE_TAGS : rhBasic({}));
      const block = tags.map(rhMark).join("");
      const next = html.replace(/<head>(<meta charSet="utf-8"\/>)?/i, (m) => m + block);
      if (next === html) continue;
      fs.writeFileSync(fp, next, "utf8");
      n++;
    }
  })(DIST, "");
  return n;
}

// ANA SAYFA — JS ÇALIŞTIRMAYAN OKUYUCULAR İÇİN GERÇEK İLANLAR.
// Ana sayfadaki ilan ızgarası istemcide çizilir; JS çalıştırmayan okuyucu (yapay zekâ asistanları, bağlantı
// önizleyiciler, bazı arama tarayıcıları) yalnız başlık + kategori adlarını görüyor, "sitede ilan yok" sanıyordu
// (dış inceleme, 2026-11-14). Derleme anındaki ilan görüntüsünden (lib/listing-seed.json — kategori sayfalarının
// kullandığı AYNI gerçek veri) iki şey yazılır: <head>'e ItemList yapısal verisi, gövdeye <noscript> içinde
// bağlantılı ilan listesi. <noscript> React kökünün DIŞINDADIR (hidrasyonu etkilemez) ve JS açıkken hiç
// çizilmez; içerik JS'li kullanıcının gördüğüyle aynıdır (gizli/farklı içerik değil). Tanıtım (demo) kayıtları
// alınmaz; ilan yoksa hiçbir şey yazılmaz (uydurma veri yok).
function cleanListingTitle(value) {
  return String(value ?? "").normalize("NFC")
    .replace(/[︀-️⃐-⃿]/gu, "").replace(/<[^>]*>/g, " ")
    .replace(/[^\p{L}\p{M}0-9²³ .,'’"()/:+&%\-]/gu, " ")
    .replace(/[.,'’"()/:+&%\-]{3,}/gu, " ")
    .replace(/\s+/g, " ").trim();
}
function patchHomeListings() {
  const fp = path.join(DIST, "index.html");
  const seedPath = path.join(__dirname, "..", "lib", "listing-seed.json");
  if (!fs.existsSync(fp) || !fs.existsSync(seedPath)) return 0;
  let rows = [];
  try { rows = JSON.parse(fs.readFileSync(seedPath, "utf8")); } catch { return 0; }
  const items = (Array.isArray(rows) ? rows : [])
    .filter((r) => r && r.demo !== true && r.status === "active" && /^[0-9a-f-]{36}$/i.test(String(r.id)))
    .map((r) => ({ ...r, cleanTitle: cleanListingTitle(r.title) }))
    .filter((r) => r.cleanTitle)
    .slice(0, 24);
  let html = fs.readFileSync(fp, "utf8");
  if (!items.length || html.includes('id="os-home-listings"')) return 0;
  const money = (n, cur) => `${!cur || cur === "TRY" ? "₺" : `${cur} `}${Number(n || 0).toLocaleString("tr-TR")}`;
  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "OrtakSat'ta güncel ilanlar",
    numberOfItems: items.length,
    itemListElement: items.map((r, i) => ({ "@type": "ListItem", position: i + 1, url: `${BASE}/listing/${r.id}`, name: r.cleanTitle }))
  };
  const lis = items.map((r) => {
    const price = Number(r.price || 0);
    const comm = Number(r.commission_tl || 0);
    // Komisyon yalnız fiyatın altında anlamlı bir tutarsa yazılır (birim fiyatlı hizmet ilanlarında toplam iş
    // üzerinden hesaplanan komisyon birim fiyatı aşabiliyor → yan yana yanıltıcı durur).
    const parts = [price > 0 ? money(price, r.currency) : "", comm > 0 && comm < price ? `ortak komisyonu ${money(comm, r.currency)}` : "", r.category ? escText(r.category) : ""].filter(Boolean);
    return `<li><a href="/listing/${escAttr(r.id)}">${escText(r.cleanTitle)}</a>${parts.length ? ` — ${parts.join(" · ")}` : ""}</li>`;
  }).join("");
  const block =
    `<noscript><section id="os-home-listings"><h2>Güncel ilanlar</h2><ul>${lis}</ul>` +
    `<p><a href="/explore">Tüm ilanları gör</a> · <a href="/create">Ücretsiz ilan ver</a> · <a href="/partner">Ortak satıcı ol</a> · <a href="/auth">Kayıt ol / giriş yap</a> · <a href="/sss">Sık sorulan sorular</a></p>` +
    `<p>OrtakSat aracı bir platformdur: satıcı ilanını ücretsiz açar ve komisyonunu belirler, ortak ilanı kendi bağlantısıyla paylaşır, satış gerçekleşince komisyonu satıcıdan alır. Ödeme ve teslimat taraflar arasında gerçekleşir.</p>` +
    `</section></noscript>`;
  const ldTag = `<script type="application/ld+json">${JSON.stringify(itemList).replace(/<\/(script)/gi, "<\\/$1")}</script>`;
  if (!/<\/head>/i.test(html) || !/<\/body>/i.test(html)) return 0;
  html = html.replace(/<\/head>/i, `${ldTag}</head>`).replace(/<\/body>/i, `${block}</body>`);
  fs.writeFileSync(fp, html, "utf8");
  return items.length;
}


export function patchSeo() {
  // İLK adım: SDK 54'ün statik çıktısındaki react-helmet etiketlerini geri koy; aşağıdaki
  // yamalar (rewriteSeoHead / patch) girdiyi SDK 54'teki haliyle görsün.
  const rhN = injectHelmetHead();
  console.log(`post-export: sayfa <head> etiketleri (expo-router/head eşleniği) yazıldı — ${rhN} html`);
  let n = 0;
  // Statik landing/bilgi sayfaları: rewriteSeoHead → +html.tsx'ten kalan GENERIC og/desc/title
  // dubleleri SİLİNİR (patch() sadece ilkini değiştirip ikinciyi bırakıyordu → çift meta).
  for (const [file, meta] of Object.entries(ROUTES)) {
    const fp = path.join(DIST, file);
    if (meta.title && meta.description) {
      const canonicalUrl = meta.canonical
        ? (meta.canonical === "/" ? BASE : `${BASE}${meta.canonical}`)
        : (`${BASE}/${file.replace(/index\.html$/, "").replace(/\.html$/, "")}`.replace(/\/$/, "") || BASE);
      if (rewriteSeoHead(fp, { title: meta.title, description: meta.description, canonicalUrl, jsonld: meta.jsonld ? [meta.jsonld] : [], noindex: meta.noindex })) n++;
    } else if (patch(file, meta)) n++;
  }
  for (const file of NOINDEX) if (patch(file, { noindex: true })) n++;

  // Blog yazıları: rewriteSeoHead → tek temiz makale OG/title/canonical + BlogPosting JSON-LD;
  // generic ana-sayfa OG dublesi silinir (paylaşım kartı = büyüme motoru, doğru kart şart).
  let blogN = 0;
  for (const p of blogPosts()) {
    const fp = path.join(DIST, "blog", `${p.slug}.html`);
    const title = `${p.title} | OrtakSat Blog`;
    // Blog paylaşımında GENERIC değil GERÇEK yazı görseli (paylaşım CTR'si + link-değeri).
    const ogImage = OG_IMG;
    if (rewriteSeoHead(fp, { title, description: p.excerpt, canonicalUrl: `${BASE}/blog/${p.slug}`, jsonld: [blogArticleLd(p)], ogImage })) blogN++;
  }

  const dyn = patchDynamicSeo();
  // Ana sayfa: derleme anındaki gerçek ilanlar (rewriteSeoHead'den SONRA — o adım <head>'i yeniden kurar).
  const homeN = patchHomeListings();
  console.log(`post-export: ana sayfaya ${homeN} gerçek ilan yazıldı (ItemList + noscript)`);

  // SOFT-404 → NOINDEX: bilinmeyen/yanlış kategori slug'ları (bilinen sluglar kendi
  // index.html'inden index alır) `[slug]` fallback şablonundan 200 ile servis ediliyordu →
  // generic indekslenebilir kabuk (index şişmesi). Fallback şablonlarına noindex enjekte et.
  let nx = 0;
  for (const fb of ["kategori/[slug].html", "kategori/[slug]/index.html", "kategori/[slug]/[sehir].html"]) {
    if (patch(fb, { noindex: true })) nx++;
  }

  // TÜRKÇE ADRESLER (son adım): tüm sayfalarda site içi bağlantılar, kanonik adres, og:url ve yapısal veri
  // içindeki tam adresler Türkçe karşılığına çevrilir (bkz. data/url-aliases.json). JS çalıştırmayan tarayıcı botları
  // ve bağlantı önizleyiciler de yalnız Türkçe adres görür; eski İngilizce adresler sunucuda kalıcı yönlenir.
  let aliased = 0;
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const fp = path.join(dir, e.name);
      if (e.isDirectory()) { walk(fp); continue; }
      if (!e.name.endsWith(".html")) continue;
      const html = fs.readFileSync(fp, "utf8");
      const next = rewriteHtmlUrls(html);
      if (next !== html) { fs.writeFileSync(fp, next, "utf8"); aliased++; }
    }
  })(DIST);
  console.log(`post-export: Türkçe adresler yazıldı — ${aliased} html`);

  console.log(`post-export: SEO meta yazıldı — ${n} statik rota + ${blogN} blog yazısı + ${dyn.hubs} kategori + ${dyn.cities} şehir sayfası + ${nx} fallback noindex`);
}
