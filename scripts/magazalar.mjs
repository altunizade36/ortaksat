#!/usr/bin/env node
/**
 * MAĞAZA PANELİ — tüm mağazaların güncel sürüm ve inceleme durumunu tek ekranda gösterir.
 * Sadece OKUR; hiçbir şey yüklemez, göndermez, değiştirmez.
 *
 *   node scripts/magazalar.mjs            → tablo
 *   node scripts/magazalar.mjs --json     → makine okunur çıktı (yayınla.mjs bunu kullanır)
 *
 * Hesabı/anahtarı olmayan mağaza "kurulum yok" satırı olarak görünür, betiği çökertmez.
 */
import process from "node:process";
import {
  ASC_APP_ID, EksikKurulum, PAKET,
  appleApi, googleApi, googleJeton,
  huaweiJeton, samsungJeton, xiaomiYapilandirma
} from "./lib/magaza-kimlik.mjs";

const JSON_CIKTI = process.argv.includes("--json");

/* ------------------------------------------------------------------ Apple */

async function apple() {
  const surumler = (await appleApi(`/v1/apps/${ASC_APP_ID}/appStoreVersions?filter[platform]=IOS&limit=10&include=build`)).data;
  const canli = surumler.find((v) => /READY_FOR_SALE|READY_FOR_DISTRIBUTION/.test(v.attributes.appStoreState));
  const hazirlanan = surumler.find((v) => !/READY_FOR_SALE|READY_FOR_DISTRIBUTION|REPLACED_WITH_NEW_VERSION/.test(v.attributes.appStoreState));
  const derlemeler = (await appleApi(`/v1/builds?filter[app]=${ASC_APP_ID}&limit=5&sort=-uploadedDate`)).data
    .map((b) => ({ numara: b.attributes.version, surum: b.attributes.processingState }));

  let bagliDerleme = null;
  if (hazirlanan) {
    const b = await appleApi(`/v1/appStoreVersions/${hazirlanan.id}/build`).catch(() => null);
    bagliDerleme = b?.data?.attributes?.version ?? null;
  }
  return {
    canliSurum: canli?.attributes?.versionString ?? null,
    hazirlananSurum: hazirlanan?.attributes?.versionString ?? null,
    durum: hazirlanan?.attributes?.appStoreState ?? canli?.attributes?.appStoreState ?? "—",
    bagliDerleme,
    derlemeler
  };
}

/* ----------------------------------------------------------------- Google */

async function google() {
  const jeton = await googleJeton();
  const edit = await googleApi(jeton, "POST", "/edits", {});
  try {
    const t = await googleApi(jeton, "GET", `/edits/${edit.id}/tracks`);
    const kanallar = (t.tracks ?? []).map((tr) => ({
      kanal: tr.track,
      yayinlar: (tr.releases ?? []).map((r) => ({
        ad: r.name ?? "?",
        kodlar: r.versionCodes ?? [],
        durum: r.status,
        oran: r.userFraction ? `%${Math.round(r.userFraction * 100)}` : null
      }))
    }));
    return { paket: PAKET, kanallar };
  } finally {
    await googleApi(jeton, "DELETE", `/edits/${edit.id}`).catch(() => {});
  }
}

/* ---------------------------------------------------------------- Samsung */

async function samsung() {
  const { jeton, serviceAccountId, contentId } = await samsungJeton();
  const res = await fetch("https://devapi.samsungapps.com/seller/contentList", {
    method: "GET",
    headers: { Authorization: `Bearer ${jeton}`, "service-account-id": serviceAccountId }
  });
  const metin = await res.text();
  if (!res.ok) throw new Error(`Samsung contentList → ${res.status} ${metin.slice(0, 200)}`);
  const liste = JSON.parse(metin);
  const bizim = (Array.isArray(liste) ? liste : []).find(
    (u) => u.contentId === contentId || u.contentName?.toLowerCase().includes("ortaksat")
  );
  return bizim
    ? { ad: bizim.contentName, surum: bizim.contentVersion ?? "—", durum: bizim.contentStatus ?? "—" }
    : { ad: "—", surum: "—", durum: "mağazada kayıt yok (ilk yükleme bekleniyor)" };
}

/* ----------------------------------------------------------------- Huawei */

async function huawei() {
  const { jeton, clientId, appId } = await huaweiJeton();
  const res = await fetch(`https://connect-api.cloud.huawei.com/api/publish/v2/app-info?appId=${appId}`, {
    headers: { Authorization: `Bearer ${jeton}`, client_id: clientId }
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.ret?.code) throw new Error(`Huawei app-info → ${res.status} ${JSON.stringify(j.ret ?? j).slice(0, 200)}`);
  return { surum: j.appInfo?.versionNumber ?? "—", durum: String(j.appInfo?.releaseState ?? "—") };
}

/* ----------------------------------------------------------------- Xiaomi */

async function xiaomi() {
  xiaomiYapilandirma();
  // Anahtar varsa bile GetApps açık API'si başvuru onayı ister; durum okuma uçları hesaba göre açılır.
  return { durum: "anahtar var — durum ucu hesap onayından sonra bağlanacak" };
}

/* ------------------------------------------------------------------ Çıktı */

const MAGAZALAR = [
  ["App Store", apple],
  ["Google Play", google],
  ["Samsung", samsung],
  ["Huawei", huawei],
  ["Xiaomi", xiaomi]
];

function yaz(ad, veri, hata) {
  const etiket = ad.padEnd(13);
  if (hata?.eksik) return console.log(`${etiket}kurulum yok — ${hata.message}`);
  if (hata) return console.log(`${etiket}HATA — ${hata.message}`);

  if (ad === "App Store") {
    const d = veri.derlemeler.map((b) => `${b.numara} (${b.surum})`).join(", ") || "yok";
    console.log(`${etiket}hazırlanan ${veri.hazirlananSurum ?? "—"} [${veri.durum}] · bağlı derleme: ${veri.bagliDerleme ?? "YOK"}`);
    console.log(`${"".padEnd(13)}canlı ${veri.canliSurum ?? "—"} · yüklenen derlemeler: ${d}`);
    return;
  }
  if (ad === "Google Play") {
    const satirlar = veri.kanallar
      .filter((k) => k.yayinlar.length)
      .map((k) => `${k.kanal}: ${k.yayinlar.map((r) => `${r.ad} [${r.kodlar.join(",")}] ${r.durum}${r.oran ? ` ${r.oran}` : ""}`).join(" | ")}`);
    console.log(`${etiket}${satirlar.shift() ?? "yayın yok"}`);
    for (const s of satirlar) console.log(`${"".padEnd(13)}${s}`);
    return;
  }
  console.log(`${etiket}${Object.entries(veri).map(([k, v]) => `${k}: ${v}`).join(" · ")}`);
}

const sonuc = {};
const isler = MAGAZALAR.map(async ([ad, fn]) => {
  try { sonuc[ad] = { tamam: true, veri: await fn() }; }
  catch (e) { sonuc[ad] = { tamam: false, eksik: e instanceof EksikKurulum, hata: e.message }; }
});
await Promise.all(isler);

if (JSON_CIKTI) {
  console.log(JSON.stringify(sonuc, null, 2));
} else {
  console.log(`\nMAĞAZA DURUMU — OrtakSat (${PAKET})  ${new Date().toLocaleString("tr-TR")}\n`);
  for (const [ad] of MAGAZALAR) {
    const s = sonuc[ad];
    yaz(ad, s.veri, s.tamam ? null : Object.assign(new Error(s.hata), { eksik: s.eksik }));
  }
  console.log("");
}
