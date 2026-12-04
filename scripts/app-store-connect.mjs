/**
 * APP STORE CONNECT — API ile yapılan işler (tarayıcı gerekmez).
 *
 *   node scripts/app-store-connect.mjs durum
 *       → sürüm, Türkçe sayfa, ekran görüntüsü setleri ve inceleme bilgisinin durumu
 *   node scripts/app-store-connect.mjs gorseller [--degistir]
 *       → store/screenshots/ios-6.9 ve ipad-13 görsellerini sürümün Türkçe sayfasına yükler
 *         (sette görsel varsa dokunmaz; --degistir önce eskileri siler)
 *   node scripts/app-store-connect.mjs inceleme-hesabi <dosya>
 *       → dosyadaki "E-posta:" ve "Şifre:" satırlarını inceleme bilgilerine (demo hesap) yazar, "giriş gerekli" açık.
 *         Şifre ekrana YAZILMAZ.
 *
 * Anahtar depoda DURMAZ: ASC_KEY_PATH (varsayılan ~/.ortaksat-keys/AuthKey_<KEY_ID>.p8), ASC_KEY_ID, ASC_ISSUER_ID.
 */
import { createHash, createPrivateKey, sign } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";

const APP_ID = "6839320320";
const KEY_ID = process.env.ASC_KEY_ID || "ZAAZ4C3NLL";
const ISSUER_ID = process.env.ASC_ISSUER_ID || "89f3c3c5-4303-43fe-b799-dbf72adefff2";
const KEY_PATH = process.env.ASC_KEY_PATH || join(homedir(), ".ortaksat-keys", `AuthKey_${KEY_ID}.p8`);
const LOCALE = "tr";
// Klasör → App Store Connect ekran türü (6,9" telefon seti 6,7" ile aynı türdür; 13" iPad = 12,9" 3. kuşak türü).
const SETS = [
  { dir: "store/screenshots/ios-6.9", type: "APP_IPHONE_67" },
  { dir: "store/screenshots/ipad-13", type: "APP_IPAD_PRO_3GEN_129" }
];

const b64url = (value) => Buffer.from(value).toString("base64url");
function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "ES256", kid: KEY_ID, typ: "JWT" }));
  const body = b64url(JSON.stringify({ iss: ISSUER_ID, iat: now, exp: now + 900, aud: "appstoreconnect-v1" }));
  const signature = sign("sha256", Buffer.from(`${head}.${body}`), { key: createPrivateKey(readFileSync(KEY_PATH, "utf8")), dsaEncoding: "ieee-p1363" });
  return `${head}.${body}.${signature.toString("base64url")}`;
}
async function api(path, method = "GET", body) {
  const res = await fetch(path.startsWith("http") ? path : `https://api.appstoreconnect.apple.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 400);
    try { detail = JSON.parse(text).errors.map((e) => `${e.code}: ${e.detail}`).join(" | "); } catch { /* ham metin */ }
    throw new Error(`${method} ${path.split("?")[0]} → ${res.status} ${detail}`);
  }
  return text ? JSON.parse(text) : null;
}

async function editableVersion() {
  const versions = (await api(`/v1/apps/${APP_ID}/appStoreVersions?filter[platform]=IOS&limit=10`)).data;
  if (!versions.length) throw new Error("Uygulamada iOS sürümü yok.");
  return versions.find((v) => /PREPARE_FOR_SUBMISSION|REJECTED|DEVELOPER_REJECTED|METADATA_REJECTED|INVALID_BINARY/.test(v.attributes.appStoreState)) ?? versions[0];
}
async function localization(versionId) {
  const list = (await api(`/v1/appStoreVersions/${versionId}/appStoreVersionLocalizations?limit=50`)).data;
  const found = list.find((l) => l.attributes.locale === LOCALE) ?? list.find((l) => l.attributes.locale.startsWith(LOCALE));
  if (!found) throw new Error(`Türkçe sayfa yok (mevcut: ${list.map((l) => l.attributes.locale).join(", ")}).`);
  return found;
}
async function screenshotSets(localizationId) {
  return (await api(`/v1/appStoreVersionLocalizations/${localizationId}/appScreenshotSets?include=appScreenshots&limit=50`));
}

async function status() {
  const version = await editableVersion();
  const loc = await localization(version.id);
  console.log(`Sürüm ${version.attributes.versionString} — ${version.attributes.appStoreState}; sayfa: ${loc.attributes.locale}`);
  const sets = await screenshotSets(loc.id);
  for (const set of sets.data) {
    const shots = (sets.included ?? []).filter((s) => set.relationships.appScreenshots.data.some((d) => d.id === s.id));
    console.log(`  ${set.attributes.screenshotDisplayType}: ${shots.length} görsel — ${shots.map((s) => s.attributes.assetDeliveryState?.state ?? "?").join(", ")}`);
  }
  if (!sets.data.length) console.log("  ekran görüntüsü seti yok");
  const review = await api(`/v1/appStoreVersions/${version.id}/appStoreReviewDetail`).catch(() => null);
  const a = review?.data?.attributes;
  console.log(a ? `İnceleme: iletişim ${a.contactEmail ? "var" : "YOK"}, demo hesap ${a.demoAccountName || "YOK"}, giriş gerekli: ${a.demoAccountRequired}, not ${a.notes ? "var" : "YOK"}` : "İnceleme bilgisi yok");
  const builds = (await api(`/v1/builds?filter[app]=${APP_ID}&limit=5&sort=-uploadedDate`)).data;
  console.log(builds.length ? `Yüklenen derlemeler: ${builds.map((b) => `${b.attributes.version} (${b.attributes.processingState})`).join(", ")}` : "Yüklenen derleme yok");
}

async function uploadScreenshots(replace) {
  const version = await editableVersion();
  const loc = await localization(version.id);
  const sets = await screenshotSets(loc.id);
  for (const { dir, type } of SETS) {
    const files = readdirSync(resolve(dir)).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort();
    let set = sets.data.find((s) => s.attributes.screenshotDisplayType === type);
    if (!set) {
      set = (await api("/v1/appScreenshotSets", "POST", { data: { type: "appScreenshotSets", attributes: { screenshotDisplayType: type }, relationships: { appStoreVersionLocalization: { data: { type: "appStoreVersionLocalizations", id: loc.id } } } } })).data;
    }
    const existing = set.relationships?.appScreenshots?.data ?? [];
    if (existing.length && !replace) { console.log(`${type}: sette zaten ${existing.length} görsel var, dokunulmadı (--degistir ile yenilenir)`); continue; }
    for (const shot of existing) await api(`/v1/appScreenshots/${shot.id}`, "DELETE");
    for (const file of files) {
      const path = resolve(dir, file);
      const bytes = readFileSync(path);
      const created = (await api("/v1/appScreenshots", "POST", { data: { type: "appScreenshots", attributes: { fileName: file, fileSize: statSync(path).size }, relationships: { appScreenshotSet: { data: { type: "appScreenshotSets", id: set.id } } } } })).data;
      for (const op of created.attributes.uploadOperations) {
        const headers = Object.fromEntries(op.requestHeaders.map((h) => [h.name, h.value]));
        const put = await fetch(op.url, { method: op.method, headers, body: bytes.subarray(op.offset, op.offset + op.length) });
        if (!put.ok) throw new Error(`${file} parça yüklenemedi: ${put.status}`);
      }
      await api(`/v1/appScreenshots/${created.id}`, "PATCH", { data: { type: "appScreenshots", id: created.id, attributes: { uploaded: true, sourceFileChecksum: createHash("md5").update(bytes).digest("hex") } } });
      console.log(`${type}: ${file} yüklendi`);
    }
  }
}

async function setReviewAccount(file) {
  const text = readFileSync(file, "utf8");
  const email = (text.match(/E-posta:\s*(\S+)/) || [])[1];
  const password = (text.match(/(?:Şifre|Yeni şifre):\s*(\S+)/) || [])[1];
  if (!email || !password) throw new Error("Dosyada 'E-posta:' ve 'Şifre:' satırları bulunamadı.");
  const version = await editableVersion();
  const attributes = { demoAccountName: email, demoAccountPassword: password, demoAccountRequired: true };
  const current = await api(`/v1/appStoreVersions/${version.id}/appStoreReviewDetail`).catch(() => null);
  if (current?.data?.id) await api(`/v1/appStoreReviewDetails/${current.data.id}`, "PATCH", { data: { type: "appStoreReviewDetails", id: current.data.id, attributes } });
  else await api("/v1/appStoreReviewDetails", "POST", { data: { type: "appStoreReviewDetails", attributes, relationships: { appStoreVersion: { data: { type: "appStoreVersions", id: version.id } } } } });
  console.log(`İnceleme demo hesabı yazıldı: ${email} (şifre gösterilmez), giriş gerekli: evet`);
}

// Yayındaki sürümün üstüne yeni sürüm kaydı açar (metinler ve görseller önceki sürümden kopyalanır), "Yenilikler" metnini yazar.
async function newVersion(versionString, whatsNew) {
  const versions = (await api(`/v1/apps/${APP_ID}/appStoreVersions?filter[platform]=IOS&limit=10`)).data;
  let version = versions.find((v) => v.attributes.versionString === versionString);
  if (!version) {
    version = (await api("/v1/appStoreVersions", "POST", { data: { type: "appStoreVersions", attributes: { platform: "IOS", versionString, releaseType: "AFTER_APPROVAL" }, relationships: { app: { data: { type: "apps", id: APP_ID } } } } })).data;
    console.log(`Sürüm ${versionString} açıldı (onaylanınca kendiliğinden yayımlanır).`);
  } else console.log(`Sürüm ${versionString} zaten var: ${version.attributes.appStoreState}`);
  if (whatsNew) {
    const loc = await localization(version.id);
    await api(`/v1/appStoreVersionLocalizations/${loc.id}`, "PATCH", { data: { type: "appStoreVersionLocalizations", id: loc.id, attributes: { whatsNew } } });
    console.log(`Yenilikler metni yazıldı (${loc.attributes.locale}).`);
  }
}

// Derlemeyi sürüme bağlar ve sürümü incelemeye gönderir. Derleme henüz işlenmediyse hata verip çıkar (yeniden çalıştır).
async function submitForReview(versionString, buildNumber) {
  const versions = (await api(`/v1/apps/${APP_ID}/appStoreVersions?filter[platform]=IOS&limit=10`)).data;
  const version = versions.find((v) => v.attributes.versionString === versionString);
  if (!version) throw new Error(`Sürüm ${versionString} yok; önce "yeni-surum".`);
  const builds = (await api(`/v1/builds?filter[app]=${APP_ID}&filter[version]=${buildNumber}&limit=5`)).data;
  const build = builds[0];
  if (!build) throw new Error(`Derleme ${buildNumber} App Store Connect'e henüz ulaşmadı.`);
  if (build.attributes.processingState !== "VALID") throw new Error(`Derleme ${buildNumber} henüz hazır değil: ${build.attributes.processingState}`);
  if (build.attributes.usesNonExemptEncryption == null) {
    await api(`/v1/builds/${build.id}`, "PATCH", { data: { type: "builds", id: build.id, attributes: { usesNonExemptEncryption: false } } });
  }
  await api(`/v1/appStoreVersions/${version.id}/relationships/build`, "PATCH", { data: { type: "builds", id: build.id } });
  console.log(`Derleme ${buildNumber} sürüm ${versionString}'e bağlandı.`);
  const open = (await api(`/v1/reviewSubmissions?filter[app]=${APP_ID}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW`)).data;
  const submission = open[0] ?? (await api("/v1/reviewSubmissions", "POST", { data: { type: "reviewSubmissions", attributes: { platform: "IOS" }, relationships: { app: { data: { type: "apps", id: APP_ID } } } } })).data;
  const items = (await api(`/v1/reviewSubmissions/${submission.id}/items?limit=20`)).data;
  if (!items.length) {
    await api("/v1/reviewSubmissionItems", "POST", { data: { type: "reviewSubmissionItems", relationships: { reviewSubmission: { data: { type: "reviewSubmissions", id: submission.id } }, appStoreVersion: { data: { type: "appStoreVersions", id: version.id } } } } });
  }
  const sent = (await api(`/v1/reviewSubmissions/${submission.id}`, "PATCH", { data: { type: "reviewSubmissions", id: submission.id, attributes: { submitted: true } } })).data;
  console.log(`İncelemeye gönderildi: ${sent.attributes.state}`);
}

/**
 * ASO (mağaza araması) — `aso`: ad, alt başlık, anahtar kelimeler, tanıtım metni (tüm diller) okunur.
 * `aso-yaz <dosya.json>`: {"tr": {"name","subtitle","keywords","promotionalText"}} biçiminde yazar.
 * Ad/alt başlık yalnız DÜZENLENEBİLİR appInfo'da (sürüm hazırlanırken) değişir; anahtar kelime sürüm sayfasındadır.
 * Tanıtım metni (promotionalText) incelemesiz, her an değişebilir. Sınırlar: ad 30, alt başlık 30, anahtar kelime 100.
 */
async function appInfoLocs() {
  const infos = (await api(`/v1/apps/${APP_ID}/appInfos`)).data;
  const editable = infos.find((i) => /PREPARE_FOR_SUBMISSION|WAITING_FOR_REVIEW|DEVELOPER_REJECTED|REJECTED/.test(i.attributes.appStoreState ?? i.attributes.state ?? "")) ?? infos[0];
  const locs = (await api(`/v1/appInfos/${editable.id}/appInfoLocalizations?limit=50`)).data;
  return { info: editable, locs };
}
async function asoRead() {
  const { info, locs } = await appInfoLocs();
  const version = await editableVersion();
  const vlocs = (await api(`/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations?limit=50`)).data;
  console.log(`appInfo durumu: ${info.attributes.appStoreState ?? info.attributes.state} · sürüm ${version.attributes.versionString} ${version.attributes.appStoreState}`);
  const cats = await api(`/v1/appInfos/${info.id}?include=primaryCategory,secondaryCategory`).catch(() => null);
  if (cats?.included) console.log(`Kategoriler: ${cats.included.map((c) => c.id).join(", ")}`);
  for (const l of locs) {
    const v = vlocs.find((x) => x.attributes.locale === l.attributes.locale)?.attributes ?? {};
    console.log(`
[${l.attributes.locale}]`);
    console.log(`  ad (${(l.attributes.name ?? "").length}/30): ${l.attributes.name}`);
    console.log(`  alt başlık (${(l.attributes.subtitle ?? "").length}/30): ${l.attributes.subtitle ?? "—"}`);
    console.log(`  anahtar kelimeler (${(v.keywords ?? "").length}/100): ${v.keywords ?? "—"}`);
    console.log(`  tanıtım metni (${(v.promotionalText ?? "").length}/170): ${v.promotionalText ?? "—"}`);
    console.log(`  açıklama: ${(v.description ?? "").length} karakter`);
  }
}
async function asoWrite(file) {
  const want = JSON.parse(readFileSync(resolve(file), "utf8"));
  const { locs } = await appInfoLocs();
  const version = await editableVersion();
  const vlocs = (await api(`/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations?limit=50`)).data;
  for (const [locale, w] of Object.entries(want)) {
    if (w.name && w.name.length > 30) throw new Error(`${locale} ad 30'u aşıyor`);
    if (w.subtitle && w.subtitle.length > 30) throw new Error(`${locale} alt başlık 30'u aşıyor`);
    if (w.keywords && w.keywords.length > 100) throw new Error(`${locale} anahtar kelime 100'ü aşıyor`);
    const l = locs.find((x) => x.attributes.locale === locale);
    if (l && (w.name || w.subtitle)) {
      await api(`/v1/appInfoLocalizations/${l.id}`, "PATCH", { data: { type: "appInfoLocalizations", id: l.id, attributes: { ...(w.name ? { name: w.name } : {}), ...(w.subtitle ? { subtitle: w.subtitle } : {}) } } });
      console.log(`[${locale}] ad/alt başlık yazıldı`);
    }
    const v = vlocs.find((x) => x.attributes.locale === locale);
    if (w.whatsNew && w.whatsNew.length > 4000) throw new Error(`${locale} yenilikler 4000'i aşıyor`);
    if (v && (w.keywords || w.promotionalText || w.whatsNew)) {
      await api(`/v1/appStoreVersionLocalizations/${v.id}`, "PATCH", { data: { type: "appStoreVersionLocalizations", id: v.id, attributes: { ...(w.keywords ? { keywords: w.keywords } : {}), ...(w.promotionalText ? { promotionalText: w.promotionalText } : {}), ...(w.whatsNew ? { whatsNew: w.whatsNew } : {}) } } });
      console.log(`[${locale}] anahtar kelime/tanıtım metni yazıldı (sürüm ${version.attributes.versionString})`);
    }
    if (!l && !v) console.log(`[${locale}] bu dilde sayfa yok — atlandı`);
  }
}

/** `aso-dil <dosya.json>`: {"en-GB": {name, subtitle, keywords, promotionalText, description, whatsNew}} — dil sayfası yoksa OLUŞTURUR
 *  (gizlilik/destek bağlantıları Türkçe sayfadan kopyalanır; ekran görüntüsü verilmezse birincil dilinkiler kullanılır). */
async function asoAddLocale(file) {
  const want = JSON.parse(readFileSync(resolve(file), "utf8"));
  const { info, locs } = await appInfoLocs();
  const version = await editableVersion();
  const vlocs = (await api(`/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations?limit=50`)).data;
  const trInfo = locs.find((l) => l.attributes.locale === LOCALE)?.attributes ?? {};
  const trVer = vlocs.find((l) => l.attributes.locale === LOCALE)?.attributes ?? {};
  for (const [locale, w] of Object.entries(want)) {
    for (const [k, lim] of [["name", 30], ["subtitle", 30], ["keywords", 100], ["promotionalText", 170]]) if (w[k] && w[k].length > lim) throw new Error(`${locale} ${k} ${lim}'u aşıyor`);
    let l = locs.find((x) => x.attributes.locale === locale);
    const infoAttrs = { name: w.name, subtitle: w.subtitle, privacyPolicyUrl: trInfo.privacyPolicyUrl };
    if (!l) {
      l = (await api("/v1/appInfoLocalizations", "POST", { data: { type: "appInfoLocalizations", attributes: { locale, ...infoAttrs }, relationships: { appInfo: { data: { type: "appInfos", id: info.id } } } } })).data;
      console.log(`[${locale}] uygulama bilgisi sayfası oluşturuldu`);
    } else {
      await api(`/v1/appInfoLocalizations/${l.id}`, "PATCH", { data: { type: "appInfoLocalizations", id: l.id, attributes: { name: w.name, subtitle: w.subtitle } } });
      console.log(`[${locale}] ad/alt başlık güncellendi`);
    }
    const verAttrs = { description: w.description, keywords: w.keywords, promotionalText: w.promotionalText, whatsNew: w.whatsNew, supportUrl: trVer.supportUrl, marketingUrl: trVer.marketingUrl };
    for (const k of Object.keys(verAttrs)) if (verAttrs[k] == null) delete verAttrs[k];
    const v = vlocs.find((x) => x.attributes.locale === locale);
    if (!v) {
      await api("/v1/appStoreVersionLocalizations", "POST", { data: { type: "appStoreVersionLocalizations", attributes: { locale, ...verAttrs }, relationships: { appStoreVersion: { data: { type: "appStoreVersions", id: version.id } } } } });
      console.log(`[${locale}] sürüm ${version.attributes.versionString} sayfası oluşturuldu`);
    } else {
      delete verAttrs.supportUrl; delete verAttrs.marketingUrl;
      await api(`/v1/appStoreVersionLocalizations/${v.id}`, "PATCH", { data: { type: "appStoreVersionLocalizations", id: v.id, attributes: verAttrs } });
      console.log(`[${locale}] sürüm sayfası güncellendi`);
    }
  }
}

const [command, ...rest] = process.argv.slice(2);
try {
  if (command === "durum") await status();
  else if (command === "yeni-surum" && rest[0]) await newVersion(rest[0], rest[1]);
  else if (command === "gonder" && rest[0] && rest[1]) await submitForReview(rest[0], rest[1]);
  else if (command === "gorseller") await uploadScreenshots(rest.includes("--degistir"));
  else if (command === "inceleme-hesabi" && rest[0]) await setReviewAccount(rest[0]);
  else if (command === "aso") await asoRead();
  else if (command === "aso-yaz" && rest[0]) await asoWrite(rest[0]);
  else if (command === "aso-dil" && rest[0]) await asoAddLocale(rest[0]);
  else { console.error("Kullanım: node scripts/app-store-connect.mjs durum | gorseller [--degistir] | inceleme-hesabi <dosya>"); process.exit(1); }
} catch (error) {
  console.error("HATA:", error.message);
  process.exit(1);
}
