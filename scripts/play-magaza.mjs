#!/usr/bin/env node
/**
 * GOOGLE PLAY MAĞAZA SAYFASI — metin, görsel ve iletişim bilgisi (tarayıcı gerekmez).
 *
 *   node scripts/play-magaza.mjs dogrula
 *       → AĞA ÇIKMADAN kontrol: karakter sınırları, görsel ölçüleri, dosya boyutları.
 *   node scripts/play-magaza.mjs durum
 *       → Play'deki mevcut sayfanın durumu (metinler, görsel sayıları). Hiçbir şey değiştirmez.
 *   node scripts/play-magaza.mjs yaz [--gorseller] [--iletisim]
 *       → store/play-listing.json içeriğini Play'e yazar. Varsayılan: yalnız metinler.
 *         --gorseller : simge, öne çıkan görsel ve telefon ekran görüntülerini de yükler (eskileri siler)
 *         --iletisim  : destek e-postası ve site adresini de yazar
 *
 * Kaynak metin: docs/release/store-listing.md → store/play-listing.json
 * Anahtar: ~/.ortaksat-keys (bkz. scripts/lib/magaza-kimlik.mjs)
 *
 * API'nin KAPSAMADIĞI, Console'dan elle yapılacaklar: Veri Güvenliği formu, içerik derecelendirme
 * anketi, hedef kitle, kategori seçimi, gizlilik politikası alanı. `dogrula` bunları hatırlatır.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { PAKET, googleApi, googleJeton } from "./lib/magaza-kimlik.mjs";

const KOK = process.cwd();
const AYAR = JSON.parse(readFileSync(join(KOK, "store/play-listing.json"), "utf8"));
const UPLOAD = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PAKET}`;

const SINIR = { baslik: 30, kisa: 80, tam: 4000 };
const GORSEL_KURAL = {
  icon: { en: 512, boy: 512, maxMB: 1 },
  featureGraphic: { en: 1024, boy: 500, maxMB: 15 },
  phoneScreenshots: { minEn: 320, maxEn: 3840, minAdet: 2, maxAdet: 8, maxMB: 8 }
};

function pngOlcu(yol) {
  const b = Buffer.alloc(24);
  const fd = readFileSync(yol).subarray(0, 24);
  fd.copy(b);
  if (b.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return null;
  return { en: b.readUInt32BE(16), boy: b.readUInt32BE(20) };
}

function ekranGoruntuleri() {
  const dizin = join(KOK, AYAR.gorseller.phoneScreenshots);
  return readdirSync(dizin).filter((a) => /\.(png|jpg|jpeg)$/i.test(a)).sort().map((a) => join(dizin, a));
}

/* --------------------------------------------------------------- dogrula */

function dogrula() {
  let hata = 0;
  const sorun = (m) => { console.log(`  ✗ ${m}`); hata++; };
  const tamam = (m) => console.log(`  ✓ ${m}`);

  console.log("\nMETİNLER");
  for (const [dil, m] of Object.entries(AYAR.diller)) {
    for (const [alan, sinir] of Object.entries(SINIR)) {
      const uzunluk = [...(m[alan] ?? "")].length;
      if (!m[alan]) sorun(`${dil} ${alan}: boş`);
      else if (uzunluk > sinir) sorun(`${dil} ${alan}: ${uzunluk} karakter — sınır ${sinir}`);
      else tamam(`${dil} ${alan}: ${uzunluk}/${sinir}`);
    }
  }

  console.log("\nGÖRSELLER");
  for (const tur of ["icon", "featureGraphic"]) {
    const yol = join(KOK, AYAR.gorseller[tur]);
    const k = GORSEL_KURAL[tur];
    try {
      const o = pngOlcu(yol);
      const mb = statSync(yol).size / 1048576;
      if (!o) sorun(`${tur}: PNG okunamadı (${yol})`);
      else if (o.en !== k.en || o.boy !== k.boy) sorun(`${tur}: ${o.en}×${o.boy} — ${k.en}×${k.boy} olmalı`);
      else if (mb > k.maxMB) sorun(`${tur}: ${mb.toFixed(1)} MB — sınır ${k.maxMB} MB`);
      else tamam(`${tur}: ${o.en}×${o.boy}, ${mb.toFixed(2)} MB`);
    } catch { sorun(`${tur}: dosya yok (${yol})`); }
  }
  try {
    const liste = ekranGoruntuleri();
    const k = GORSEL_KURAL.phoneScreenshots;
    if (liste.length < k.minAdet) sorun(`telefon görseli: ${liste.length} adet — en az ${k.minAdet}`);
    else if (liste.length > k.maxAdet) sorun(`telefon görseli: ${liste.length} adet — en çok ${k.maxAdet}`);
    else tamam(`telefon görseli: ${liste.length} adet`);
    for (const y of liste) {
      const o = pngOlcu(y);
      const ad = y.split(/[\\/]/).pop();
      const oran = o ? o.en / o.boy : 0;
      if (!o) sorun(`${ad}: PNG okunamadı`);
      else if (Math.min(o.en, o.boy) < k.minEn || Math.max(o.en, o.boy) > k.maxEn) sorun(`${ad}: ${o.en}×${o.boy} — kenarlar ${k.minEn}–${k.maxEn} px arası olmalı`);
      else if (oran < 0.5 || oran > 2) sorun(`${ad}: en/boy oranı ${oran.toFixed(2)} — 1:2 ile 2:1 arasında olmalı`);
      else tamam(`${ad}: ${o.en}×${o.boy}`);
    }
  } catch (e) { sorun(`telefon görselleri okunamadı: ${e.message}`); }

  console.log("\nAPI KAPSAMI DIŞINDA — Play Console'dan elle (Uygulama içeriği bölümü):");
  for (const madde of [
    "Veri Güvenliği (Data safety) formu — store-listing.md §9 tablosu birebir girilecek",
    "İçerik derecelendirme anketi — hedef kitle 18+",
    "Hedef kitle ve içerik / Reklam içerir: HAYIR",
    "Gizlilik politikası alanı: https://www.ortaksat.com/gizlilik-politikasi",
    "Kategori: Alışveriş · Ülke: yalnız Türkiye",
    "Uygulama erişimi: inceleme hesabı (python scripts/review-account.py olustur)"
  ]) console.log(`  • ${madde}`);

  console.log(hata ? `\n${hata} sorun var — düzeltmeden 'yaz' çalıştırma.\n` : "\nTüm kontroller geçti. 'node scripts/play-magaza.mjs yaz --gorseller --iletisim' ile gönderebilirsin.\n");
  return hata;
}

/* ----------------------------------------------------------------- durum */

async function durum() {
  const jeton = await googleJeton();
  const edit = await googleApi(jeton, "POST", "/edits", {});
  try {
    const liste = await googleApi(jeton, "GET", `/edits/${edit.id}/listings`);
    const detay = await googleApi(jeton, "GET", `/edits/${edit.id}/details`).catch(() => ({}));
    console.log(`\nPlay sayfası — ${PAKET}`);
    console.log(`varsayılan dil: ${detay.defaultLanguage ?? "—"} · e-posta: ${detay.contactEmail ?? "YOK"} · site: ${detay.contactWebsite ?? "YOK"}\n`);
    if (!liste.listings?.length) console.log("Hiç dil kaydı yok — sayfa boş.");
    for (const l of liste.listings ?? []) {
      console.log(`${l.language}: "${l.title ?? ""}" · kısa ${[...(l.shortDescription ?? "")].length} · tam ${[...(l.fullDescription ?? "")].length} karakter`);
      for (const tur of ["icon", "featureGraphic", "phoneScreenshots"]) {
        const g = await googleApi(jeton, "GET", `/edits/${edit.id}/listings/${l.language}/${tur}`).catch(() => ({}));
        console.log(`   ${tur}: ${(g.images ?? []).length} adet`);
      }
    }
    console.log("");
  } finally {
    await googleApi(jeton, "DELETE", `/edits/${edit.id}`).catch(() => {});
  }
}

/* ------------------------------------------------------------------- yaz */

async function gorselYukle(jeton, editId, dil, tur, yol) {
  const res = await fetch(`${UPLOAD}/edits/${editId}/listings/${dil}/${tur}?uploadType=media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "image/png" },
    body: readFileSync(yol)
  });
  const metin = await res.text();
  if (!res.ok) throw new Error(`${tur} yüklenemedi (${yol.split(/[\\/]/).pop()}) → ${res.status} ${metin.slice(0, 250)}`);
}

async function yaz(gorsellerDe, iletisimDe) {
  if (dogrula() > 0) process.exit(1);
  const jeton = await googleJeton();
  const edit = await googleApi(jeton, "POST", "/edits", {});
  try {
    for (const [dil, m] of Object.entries(AYAR.diller)) {
      await googleApi(jeton, "PUT", `/edits/${edit.id}/listings/${dil}`, {
        language: dil,
        title: m.baslik,
        shortDescription: m.kisa,
        fullDescription: m.tam
      });
      console.log(`metin yazıldı: ${dil}`);
    }

    if (iletisimDe) {
      await googleApi(jeton, "PATCH", `/edits/${edit.id}/details`, {
        contactEmail: AYAR.iletisim.eposta,
        contactWebsite: AYAR.iletisim.site,
        defaultLanguage: AYAR.varsayilanDil
      });
      console.log("iletişim bilgisi yazıldı");
    }

    if (gorsellerDe) {
      const dil = AYAR.varsayilanDil;
      for (const tur of ["icon", "featureGraphic", "phoneScreenshots"]) {
        await googleApi(jeton, "DELETE", `/edits/${edit.id}/listings/${dil}/${tur}`).catch(() => {});
      }
      await gorselYukle(jeton, edit.id, dil, "icon", join(KOK, AYAR.gorseller.icon));
      await gorselYukle(jeton, edit.id, dil, "featureGraphic", join(KOK, AYAR.gorseller.featureGraphic));
      for (const y of ekranGoruntuleri()) await gorselYukle(jeton, edit.id, dil, "phoneScreenshots", y);
      console.log(`görseller yüklendi: ${dil} (simge, öne çıkan, ${ekranGoruntuleri().length} telefon görseli)`);
    }

    await googleApi(jeton, "POST", `/edits/${edit.id}:commit`);
    console.log("\nTamam — Play Console'da sayfa güncellendi. Kalan elle adımlar için: dogrula\n");
  } catch (e) {
    await googleApi(jeton, "DELETE", `/edits/${edit.id}`).catch(() => {});
    throw e;
  }
}

/* ---------------------------------------------------------------- komutlar */

const [komut, ...rest] = process.argv.slice(2);
try {
  if (komut === "dogrula") process.exit(dogrula() ? 1 : 0);
  else if (komut === "durum") await durum();
  else if (komut === "yaz") await yaz(rest.includes("--gorseller"), rest.includes("--iletisim"));
  else console.log("Komutlar: dogrula | durum | yaz [--gorseller] [--iletisim]");
} catch (e) {
  console.error(String(e?.message ?? e));
  process.exit(1);
}
