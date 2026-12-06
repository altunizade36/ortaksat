# Uygulama güncellemesi 1.0.3 — yayın paketi (TOPLU)

Durum (2026-12-06 17:02): iOS İNCELEMEDE (WAITING_FOR_REVIEW, derleme 15 bağlı) — GÖNDERİLDİ — kullanıcı "App Store'a gönder" dedi. EAS derlemesi a981b12e-6bae-4553-bbb0-decddf5c6c69 (iOS derleme 15, commit 1742b4747), ASC'de 1.0.3 kaydı açıldı (tr + en-GB Yenilikler), onaylanınca kendiliğinden yayımlanır. Android 1.0.3 henüz gönderilmedi (kullanıcı yalnız App Store dedi).
Mağazadaki son sürümler: iOS 1.0.2 (READY_FOR_SALE), Android 1.0.2 / vc6 `alpha` (üretim kanalı boş).
Önceki deneme derlemeleri (iOS 14 TestFlight, Android vc7 internal) ESKİ koddur (commit 3653418d4), mağazaya gönderilmez.
`app.json → expo.version` zaten `1.0.3`; derleme numaraları EAS'ta otomatik artar.

## Bu sürümde (1.0.2'den beri — uygulamaya giren her şey)

- Hesabım ekranlarının tamamı yeniden tasarlandı (~23 ekran): Profilim, Profili Düzenle, Hesap Ayarları, Güvenlik,
  Bildirim Ayarları, Güven Merkezi, Engellenenler, Destek, Şikâyetlerim, Yasal & Destek, Tekliflerim, Favori Aramalarım,
  Son Gezdiklerim, Fiyat Takibi, Karşılaştırma, Mağazam, Ortaklıklarım, Kazançlarım, İlanlarım, Favori Satıcılarım,
  Bildirimler, Davet Et.
- İlan haritası (illere göre ilan kabarcıkları, "Ortaklığa açık" filtresi; dokununca o ilin ilanları), Keşfet'te
  harita simgesi, "Yakınımda"da "Haritadan seç".
- Pazarlık geçmişi: teklif → karşı teklif → kabul/ret adımları Tekliflerim'de ve sohbetteki teklif kartında.
- İlan değişiklik geçmişi (fiyat, stok, fotoğraf, komisyon…) ilan sayfasında.
- Ortaklık süresi: kartlarda "N gün kaldı" (son 7 gün turuncu), süre uzatma.
- Haftalık özet bildirimi (açıp kapatılabilir), İlanlarım'a götürür.
- İlanlarım: stoku biten yayındaki ilan "Tükendi"; profil "Tahsil edilecek" komisyon doğru hesaplanır.
- Geçersiz (%90 üstü) komisyon oranı tutar/sıralama şişirmez; "Komisyonu satıcıya sor".
- İlan detayında Özet'teki bilgiler açıklama altında tekrarlanmaz.
- Fotoğraflar yüklemede otomatik ayarlanır (küçültme, HEIC, saydam PNG beyaz zemin).
- Kaydırınca beliren kartlar, parlayan iskelet; seçim sayfasında iç içe düğme uyarısı giderildi.
- Sızdırılmış şifre hatası Türkçe.
- (Sunucu — uygulama sürümünden bağımsız, zaten canlı) alıcı onay bağlantısı düzeltmesi, ilan/profil metninde emoji ve
  süs işareti temizliği, XML bağlantısı güvenliği.

## Yenilikler metni (App Store "What's New" + Play sürüm notu, ≤500 karakter)

```
Hesabım ekranları baştan tasarlandı: daha sade, daha hızlı. Yeni İlan Haritası ile illere göre ilanları gör, haritadan seç. Tekliflerde pazarlık geçmişi, ilanlarda değişiklik geçmişi artık görünür. Ortaklık kartlarında kalan süre, haftalık özet bildirimi, stoku biten ilanlar için Tükendi etiketi. Fotoğraflar yüklenirken otomatik ayarlanır. Birçok düzeltme ve iyileştirme.
```

## Yayın öncesi kontrol (2026-12-06 yapıldı)

- `tsc --noEmit` temiz; `npm run play:dogrula` geçti; `npm run magazalar` durumu yukarıdaki gibi.
- Uygulama önizlemesinde (EXPO_PUBLIC_MOBILE_PREVIEW=1) hesap ekranları turu hatasız (e2e/zz-account-sweep, SWEEP_VP=phone).
- Denenmeyen: gerçek iPhone/iPad'de harita dokunuşları, anlık bildirim dokunuşu.

## Adımlar ("yayınla" denince; Apple şifresi gerekmez; Node: `audit/runtime/node-v24.14.1-win-x64`)

1. Ön kontrol: `node node_modules/typescript/bin/tsc --noEmit`; `git status` temiz; `npm run magazalar`.
2. Derlemeler (bulut, paralel, ~20–40 dk) — ayrıntı RELEASE_1.0.2.md ile aynı:
   - iOS: ASC ortam değişkenleri + `npx eas-cli build -p ios --profile production --non-interactive --no-wait`
   - Android: `npx eas-cli build -p android --profile production --non-interactive --no-wait`
3. iOS: `npx eas-cli submit -p ios --profile production --id <derleme> --non-interactive` → ASC'de derleme
   numarası görünene kadar `node scripts/app-store-connect.mjs durum` → `yeni-surum 1.0.3` (kayıt yoksa) →
   Yenilikler metnini tr + en-GB yaz → `node scripts/app-store-connect.mjs gonder 1.0.3 <derleme no>`.
   409 ENTITY_STATE_INVALID → en-GB supportUrl/marketingUrl dolu mu bak.
4. Android: .aab indir → `node scripts/play-store.mjs durum` → `node scripts/play-store.mjs yukle <aab> alpha --not "<Yenilikler>"`
   (inceleme sürerken commit yapılmaz; bkz. Play edit kuralları).
5. Doğrulama: `npm run magazalar`.
