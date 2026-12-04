# Uygulama güncellemesi 1.0.2 — yayın paketi

Durum (2026-12-04): GÖNDERİLDİ — iOS 1.0.2 (13) WAITING_FOR_REVIEW, Android 1.0.2 (vc6) alpha. en-GB sayfasında supportUrl boştu → Apple 409 verdi, dolduruldu. EAS derlemeleri: iOS 8b1a7868-6d68-4c93-9943-36df06f44ea5 (derleme 13), Android d210c8e9-3a8f-44b4-b819-bf1ed8a5ff25 (commit d2f663602). Eski derlemeler (7fd00e2f / derleme 12) ESKİ koddur, kullanılmaz.
Mağazadaki son sürümler: iOS 1.0.1 (yayında), Android 1.0.1 / versionCode 2 (kapalı test = `alpha`; üretim kanalı boş).

## Bu sürümde (1.0.1'den beri)

- Mesajlaşma: yanıtla (alıntıya dokununca mesaja gider), düzenle (15 dk), geri al (15 dk), kopyala,
  her emojiyle tepki (tam seçici + klavyeden yazma), sabitle / sessize al / arşivle (cihazlar arası),
  tıklanır bağlantı ve telefon, son görülme, okunmamış ayracı, kalıcı taslak, çoklu fotoğraf / kamera / PDF eki,
  en alta in düğmesi.
- Bildirimler: tek tek silme, "Okunanları temizle".
- Favoriler: ilan başına fiyat düşüş alarmı, yayından kalkanları toplu temizleme.
- Filtreleme yenilendi: masaüstünde kaldırılabilir filtre çipleri + Sırala menüsü + bölümlü panel,
  telefonda rozetli sekmeler, uygulamada kart bölümler.
- Hesap menüsü ve kategori arama turu (2026-12-01/02), Vasıta motor seviyesi, ayrıntılı ilan formları.
- Kayıtlı arama bildirimi (yeni ilan eşleşince; 3 saatte 1, günde en çok 10), satıcı yanıt süresi rozeti.
- Müşteri aşamaları: Randevu alındı + Teklif verildi (lib/lead-status.ts tek kaynak); Ortak Aranıyor kategori sayaçları.
- Profil simgesi: yalnız fotoğraf ya da adın ilk harfi; Google'ın otomatik harf resmi ayıklanır.
- Kısaltılmış bağlantılar (/ilan, /magaza, /sohbet…) "bulunamadı" yerine ilgili ekrana açılır.
- (Sunucu) ilan sınırı yalnız hedefli hesapta kategori kuralı; diğer herkes sınırsız.

Cihazda doğrulanan (Android emülatör, Expo Go, 2026-12-03): giriş, sohbet, alıntıya gitme, uzun bas menüsü,
tam emoji seçici + tepki, mesaj düzenleme, favori fiyat alarmı, gelen kutusu, bildirimler.
Denenmeyen: gerçek iPhone/iPad, kamera ve PDF seçimi (emülatörde dosya yok), anlık bildirim dokunuşu.

## Yenilikler metni (App Store "What's New" + Play sürüm notu, ≤500 karakter)

```
Kayıtlı aramana uyan yeni ilan çıkınca bildirim al. Satıcının genelde ne kadar sürede yanıt verdiğini gör. Ortaklar müşteri sürecini randevu ve teklif aşamalarıyla takip eder. Mesajlaşma güçlendi: yanıtla, 15 dakika içinde düzenle ya da geri al, emojiyle tepki ver; sohbetleri sabitle, sessize al, arşivle. Favorilerde fiyat düşüş alarmı, yenilenen filtreler, profilde fotoğraf ya da baş harf ve daha hızlı kategori araması.
```
(ASC'ye `aso-yaz` ile tr + en-GB whatsNew olarak yazıldı.)

## Adımlar (Apple şifresi gerekmez; Node yolu: `audit/runtime/node-v24.14.1-win-x64`)

1. Ön kontrol: `node node_modules/typescript/bin/tsc --noEmit`; `git status` (yalnız bilinen dosyalar; `lib/listing-seed.json` başka sürecin).
2. Derlemeler (bulut, ~20–40 dk, paralel):
   - iOS: ASC ortam değişkenleri (`EXPO_ASC_API_KEY_PATH`, `EXPO_ASC_KEY_ID`, `EXPO_ASC_ISSUER_ID`, `EXPO_APPLE_TEAM_ID`, `EXPO_APPLE_TEAM_TYPE=INDIVIDUAL`) +
     `npx eas-cli build -p ios --profile production --non-interactive --no-wait`
   - Android: `npx eas-cli build -p android --profile production --non-interactive --no-wait`
3. iOS: `npx eas-cli submit -p ios --profile production --id <derleme> --non-interactive --no-wait` →
   işlenince `node scripts/app-store-connect.mjs gonder 1.0.2 <derleme no>` (derlemeyi 1.0.2'ye bağlar + incelemeye gönderir;
   "henüz hazır değil" derse bekleyip yeniden çalıştır). Yenilikler metni 1.0.2 kaydına yazılır.
4. Android: .aab'yi indir → `node scripts/play-store.mjs durum` (Console'da bekleyen inceleme var mı?) →
   `node scripts/play-store.mjs yukle <dosya.aab> alpha --not "<Yenilikler>"`.
   Üretim erişimi açıldıysa kanal `production`. Mağaza metinlerine dokunulmaz.
5. Doğrulama: `node scripts/app-store-connect.mjs durum`, `node scripts/play-store.mjs durum`.

Hızlandırılmış inceleme isteği yalnız kullanıcı tarafından Apple web formundan yapılır.

## Mağaza araması (ASO) — 2026-12-03, 1.0.2 kaydına YAZILDI (sürüm onaylanınca canlı)

Ölçüm: `itunes.apple.com/search?country=tr` ile sıra (`python scripts/aso-rank.py "k1|k2"`). Genel kelimeler (ikinci el, ilan, emlak)
devlerin; hedef rekabeti düşük + niyeti yüksek kelimelerde ilk 3: satış ortaklığı (9 sonuç), satış ortağı (12),
ortaklık (12), ortak ol (21), ücretsiz ilan ver (8), link paylaş kazan (6), evden para kazan (15), komisyoncu (17),
komisyon kazan (biz 4.), sat kazan (biz 12.).

- tr ad: `OrtakSat: Ortak Ol, Sat Kazan` · alt başlık: `Satış ortaklığı, ücretsiz ilan`
- tr anahtar: `komisyon,ortağı,ortaklık,paylaş,ver,komisyoncu,evden,para,link,referans,emlak,vasıta,ikinci,el,gelir`
  (ad/alt başlıktaki kelimeler TEKRAR edilmez; Apple alanları birleştirir)
- en-GB sayfası EKLENDİ (Türkiye mağazasında ikinci dizinlenen dil): `OrtakSat: Affiliate Selling` /
  `Earn commission, free listings` / affiliate,commission,referral,marketplace,classifieds,sell,earn,partner,reseller,used,secondhand
- Okuma/yazma: `node scripts/app-store-connect.mjs aso | aso-yaz <json> | aso-dil <json>`
- Uygulama içi puan isteği (expo-store-review, YENİ yerel modül → bu derlemeyle gelir): `lib/review-prompt.ts`;
  ÖMÜR BOYU BİR KEZ: 3 farklı kullanım günü + ilk açılıştan ≥2 gün + oturumda 30 sn, ya da (≥2 gün sonra)
  ilan yayını / teklif kabulü / ortaklık onayı / satış kaydı sonrası. Yalnız uygulamada.
- Rakip marka adları (sahibinden, letgo, dolap…) anahtar kelimeye YAZILMAZ (Apple 2.3.7 reddi).
- Sonraki ölçüm: yayından 1–2 hafta sonra aso-rank.py ile aynı kelimeler; puan sayısı arttıkça genel kelimeler denenir.
