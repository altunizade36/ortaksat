# OrtakSat

**Ortak satış (partner-sales) pazaryeri.** Satıcılar ürün ilanı açar, komisyon belirler; ortaklar bu ürünleri kendi kanallarında tanıtır ve satış gerçekleşince komisyon kazanır. Tek kod tabanından **web + mobil-web + native** çalışır.

- 🌐 **Canlı:** [ortaksat.com](https://www.ortaksat.com) (web, Vercel + Supabase)
- 📱 **Mobil:** Expo/EAS ile iOS (App Store'da yayında) & Android (Google Play test kanalı)

> **Aracı platform modeli:** OrtakSat para tutmaz, komisyon kesmez, kargo/ödeme yapmaz. Ödeme ve teslimat taraflar arasındadır; platform yalnızca **doğrulanabilir yönlendirme + talep + komisyon takibi** sağlar.

---

## Teknoloji yığını

| Katman | Teknoloji |
|---|---|
| İstemci | Expo SDK 58 · React 19.3 · React Native 0.88 · **React Native Web** |
| Yönlendirme | expo-router (dosya-tabanlı) · web'de **statik export / SSG** · görünen adresler Türkçe (`data/url-aliases.json`) |
| Backend | **Supabase** — Postgres · Auth · Storage · RLS · RPC (SECURITY DEFINER) · Edge Functions (`supabase/functions/`) |
| Web hosting | **Vercel** (master'a push → otomatik build & deploy) |
| E2E test | **Playwright** (canlı ortama karşı) |
| Dil | TypeScript · TR/EN çok dilli (i18n) |

## Proje yapısı

```
app/                 expo-router rotaları (ekranlar). (tabs)/ = ana sekmeler
components/          paylaşılan UI bileşenleri (ListingCard, ui.tsx, header…)
lib/                 servisler & yardımcılar (live-service, supabase, search, i18n…)
data/                app-store.tsx — istemci durum yönetimi (store); url-aliases.json — Türkçe adres eşlemesi
supabase/migrations/ SQL migration'ları (şema + RLS + RPC; sürüm-versiyonlu)
scripts/             otomasyon (migration uygula, sitemap, OG, advisor, backfill…)
e2e/                 Playwright uçtan-uca testleri (canlıya karşı)
public/ assets/      statik varlıklar, ikonlar, maskot/logo
docs/                güncel belgeler (release/, deployment/, database/, trust-v1/…); eski notlar docs/archive/
store/               mağaza görselleri + Play sayfa metni (play-listing.json)
types/               tip yardımcıları
supabase/functions/  Edge Functions (XML akışı, hesap silme, Apple belirteci, profil resmi denetimi…)
```

Yerelde üretilen ve **git'e girmeyen** klasörler: `dist-web/` (web derlemesi), `audit/` (yerel çalışma zamanı: `audit/runtime/` içinde Node ve Playwright tarayıcıları; denetim çıktıları), `e2e-artifacts/` (test ekran görüntüleri), `android/` (yerel derleme için üretilen proje), `node_modules/`. Bunlar silinirse yeniden üretilir; `audit/runtime/` silinirse Node ve tarayıcıların yeniden kurulması gerekir.

---

## Kurulum & çalıştırma

```bash
npm install
cp .env.example .env       # değerleri kendi projene göre doldur (aşağıya bak)
npm start                  # Expo dev sunucusu (QR ile Expo Go / web)
```

Native geliştirme:

```bash
npm run android            # Android emülatör / cihaz
npm run ios                # iOS Simulator (macOS gerekir)
```

Web (statik export'u yerelde önizle):

```bash
npm run build:web          # dist-web/ üretir (OG map + sitemap + SEO enjeksiyonu dahil)
npm run serve:web          # dist-web'i http://localhost:8099 üzerinde sun
```

## Ortam değişkenleri

Gerçek değerler **`.env`** içindedir ve **git'e girmez** (`.gitignore`). Şablon için [`.env.example`](.env.example) dosyasına bak.

- `EXPO_PUBLIC_*` → uygulamaya gömülür (herkese açık): Supabase URL + publishable/anon key, Meta Pixel ID.
- Gizli değişkenler (`SUPABASE_MGMT_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`, `VERCEL_TOKEN`, DB URL'leri, OAuth/DNS/Resend anahtarları) **yalnız yerel otomasyon scriptleri** içindir — uygulamaya **asla** gömülmez.
- E2E testleri ayrı bir **`.env.e2e`** (gitignored) kullanır: `E2E_BASE_URL`, `E2E_SUPABASE_URL`, `E2E_SUPABASE_ANON`, `E2E_SUPABASE_MGMT`, `E2E_PROJECT_REF`.

> 🔒 **Güvenlik:** Hiçbir gizli anahtar repoya girmez. Depoda yalnız placeholder içeren `.env.example` bulunur. Yeni bir sır eklerken `.env`'e yaz, `.env.example`'a yalnız **placeholder** ekle.

---

## Kalite & test

```bash
npm run typecheck          # tsc --noEmit (sıfır hata koşulu)
npm run check:urls         # Türkçe adres eşlemesi + vercel.json uyumu
npm run quality            # encoding + adresler + eslint(hooks) + typecheck + expo-doctor
npx playwright test        # E2E (canlıya karşı; .env.e2e gerekir)
```

E2E testleri (`e2e/`) canlı ortama karşı çalışır: kayıt/giriş, ilan verme, favori, ortaklık, mesajlaşma, teklif, toplu yükleme (SKU upsert), satıcı/ortak panelleri, performans (LCP) ve mobil/masaüstü/tarayıcı (WebKit) pariteleri. Her test kendi verisini `e2e_` ön ekiyle oluşturur ve sonunda temizler; gerçek kullanıcı/ilan etkilenmez.

## Veritabanı (Supabase)

Şema, RLS politikaları ve RPC'ler **`supabase/migrations/`** içinde sürüm-versiyonlu SQL dosyalarıyla yönetilir.

```bash
npm run db:migrate           # tek migration uygula (Management API üzerinden)
npm run db:apply-all         # tüm bekleyen migration'ları uygula
npm run db:advisors          # Supabase güvenlik/performans advisor'larını tara
npm run backfill:thumbnails  # eksik kart-görsel varyantlarını üret (service_role gerekir)
```

- **RLS her tabloda açık.** Ayrıcalıklı işlemler `is_admin()` korumalı `SECURITY DEFINER` RPC'lerden geçer.
- Görseller `listing-images` Storage bucket'ına yüklenir; kart varyantı (`<uuid>-t.jpg`) yükleme anında üretilir.

---

## Dağıtım

### Web (Vercel)
`master` dalına push → Vercel otomatik build (`build:web`) + deploy. Statik export (SSG) + post-export SEO enjeksiyonu (title/description/canonical/OG, sitemap, IndexNow).

### Mobil (EAS)
Uygulamada OTA güncelleme yok: her uygulama değişikliği **yeni mağaza derlemesi** ister. Sürüm `app.json → expo.version`,
derleme numaraları EAS'ta (`appVersionSource: remote`, `autoIncrement`).

```bash
npm run magazalar          # tüm mağazaların sürüm/inceleme durumu (salt-okunur)
npm run build:ios          # / build:android — production derlemesi (EAS)
npm run submit:ios         # / submit:android — derlemeyi mağazaya yükle
npm run play:dogrula       # Play sayfa metni/görselleri ağa çıkmadan denetle
```
Adım adım akış ve kontrol listesi: [`docs/release/STORE_RELEASE_CHECKLIST.md`](docs/release/STORE_RELEASE_CHECKLIST.md),
sürüm notları `docs/release/RELEASE_<sürüm>.md`. Mağaza anahtarları depoda değil, `~/.ortaksat-keys` altındadır.

---

## Katkı & konvansiyonlar

- **Marka rengi mavi `#0645C9`** — `components/colors.ts` üzerinden token'lı; yeşil / turkuaz / mint tonları kullanılmaz.
- **Adresler:** rota dosyaları İngilizce kalır, görünen adres Türkçedir. Yeni rota eklerken `data/url-aliases.json`'u güncelle ve `node scripts/sync-url-aliases.mjs` çalıştır.
- **Yeni görsel eklerken dış siteden bağlama**; depoya ya da Supabase Storage'a koy.
- **Sahte veri yok.** Sayılar/istatistikler gerçek DB verisinden gelir.
- Tüm geliştirmeler **web + mobil-web + native + tablet** hepsinde tutarlı çalışmalı.
- Değişiklik öncesi `npm run typecheck` temiz olmalı; ilgili E2E ile doğrula.
