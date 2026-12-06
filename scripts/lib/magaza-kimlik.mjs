/**
 * Mağaza kimlik doğrulama yardımcıları (bağımlılık yok, Node 24+).
 *
 * Anahtarlar depoda DURMAZ; hepsi ~/.ortaksat-keys altında okunur.
 * Her fonksiyon ya jeton döner ya da { yok: "anlaşılır sebep" } atar —
 * hesabı olmayan mağaza panelde satır olarak görünür, betiği çökertmez.
 */
import { createPrivateKey, createSign, sign } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const ANAHTAR_DIZINI = process.env.ORTAKSAT_KEYS || join(homedir(), ".ortaksat-keys");
export const PAKET = "com.ortaksat.app";
export const ASC_APP_ID = "6839320320";

/** Kurulmamış mağazayı panelde satır olarak göstermek için kullanılan hata türü. */
export class EksikKurulum extends Error {
  constructor(mesaj) {
    super(mesaj);
    this.eksik = true;
  }
}

const b64url = (deger) => Buffer.from(deger).toString("base64url");

function anahtarDosyasi(desen, aciklama) {
  if (!existsSync(ANAHTAR_DIZINI)) throw new EksikKurulum(`anahtar dizini yok: ${ANAHTAR_DIZINI}`);
  const bulunan = readdirSync(ANAHTAR_DIZINI).find((ad) => desen.test(ad));
  if (!bulunan) throw new EksikKurulum(`${aciklama} bulunamadı (${ANAHTAR_DIZINI})`);
  return join(ANAHTAR_DIZINI, bulunan);
}

/* ---------------------------------------------------------------- Apple */

export function appleJeton() {
  const keyId = process.env.ASC_KEY_ID || "ZAAZ4C3NLL";
  const issuer = process.env.ASC_ISSUER_ID || "89f3c3c5-4303-43fe-b799-dbf72adefff2";
  const yol = process.env.ASC_KEY_PATH || join(ANAHTAR_DIZINI, `AuthKey_${keyId}.p8`);
  if (!existsSync(yol)) throw new EksikKurulum(`App Store Connect anahtarı yok: ${yol}`);
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" }));
  const body = b64url(JSON.stringify({ iss: issuer, iat: now, exp: now + 900, aud: "appstoreconnect-v1" }));
  const imza = sign("sha256", Buffer.from(`${head}.${body}`), {
    key: createPrivateKey(readFileSync(yol, "utf8")),
    dsaEncoding: "ieee-p1363"
  });
  return `${head}.${body}.${imza.toString("base64url")}`;
}

export async function appleApi(yol, method = "GET", govde) {
  const res = await fetch(yol.startsWith("http") ? yol : `https://api.appstoreconnect.apple.com${yol}`, {
    method,
    headers: { Authorization: `Bearer ${appleJeton()}`, ...(govde ? { "Content-Type": "application/json" } : {}) },
    body: govde ? JSON.stringify(govde) : undefined
  });
  const metin = await res.text();
  if (!res.ok) {
    let ayrinti = metin.slice(0, 300);
    try { ayrinti = JSON.parse(metin).errors.map((e) => `${e.code}: ${e.detail}`).join(" | "); } catch { /* ham metin */ }
    throw new Error(`Apple ${method} ${yol.split("?")[0]} → ${res.status} ${ayrinti}`);
  }
  return metin ? JSON.parse(metin) : null;
}

/* --------------------------------------------------------------- Google */

export async function googleJeton() {
  const yol = anahtarDosyasi(/^mypay-57d2d-firebase-adminsdk-.*\.json$/, "Play servis hesabı anahtarı");
  const k = JSON.parse(readFileSync(yol, "utf8"));
  const now = Math.floor(Date.now() / 1000);
  const imzasiz = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({
    iss: k.client_email,
    scope: "https://www.googleapis.com/auth/androidpublisher",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3000
  }))}`;
  const imza = createSign("RSA-SHA256").update(imzasiz).sign(k.private_key, "base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${imzasiz}.${imza}` })
  });
  const j = await res.json();
  if (!j.access_token) throw new Error(`Google jetonu alınamadı: ${JSON.stringify(j).slice(0, 200)}`);
  return j.access_token;
}

const PLAY_API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PAKET}`;

export async function googleApi(jeton, method, yol, govde) {
  const res = await fetch(`${PLAY_API}${yol}`, {
    method,
    headers: { Authorization: `Bearer ${jeton}`, ...(govde ? { "Content-Type": "application/json" } : {}) },
    body: govde ? JSON.stringify(govde) : undefined
  });
  const metin = await res.text();
  if (!res.ok) throw new Error(`Google ${method} ${yol} → ${res.status} ${metin.slice(0, 300)}`);
  return metin ? JSON.parse(metin) : {};
}

/* -------------------------------------------------------------- Samsung */
/* Seller Portal API: servis hesabı JWT'si → erişim jetonu.
   seller.samsungapps.com > Assist > API Service hesabı açılınca
   ~/.ortaksat-keys/samsung.json = { "serviceAccountId": "...", "privateKeyFile": "samsung-private.pem" } */

export function samsungYapilandirma() {
  const yol = join(ANAHTAR_DIZINI, "samsung.json");
  if (!existsSync(yol)) throw new EksikKurulum("Samsung Seller Portal hesabı/anahtarı yok (samsung.json)");
  return JSON.parse(readFileSync(yol, "utf8"));
}

export async function samsungJeton() {
  const cfg = samsungYapilandirma();
  const pemYolu = join(ANAHTAR_DIZINI, cfg.privateKeyFile || "samsung-private.pem");
  if (!existsSync(pemYolu)) throw new EksikKurulum(`Samsung özel anahtarı yok: ${pemYolu}`);
  const now = Math.floor(Date.now() / 1000);
  const imzasiz = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({
    iss: cfg.serviceAccountId,
    scopes: ["publishing", "gss"],
    iat: now,
    exp: now + 1200
  }))}`;
  const imza = createSign("RSA-SHA256").update(imzasiz).sign(readFileSync(pemYolu, "utf8"), "base64url");
  const res = await fetch("https://devapi.samsungapps.com/auth/accessToken", {
    method: "POST",
    headers: { Authorization: `Bearer ${imzasiz}.${imza}`, "Content-Type": "application/json" }
  });
  const j = await res.json().catch(() => ({}));
  const jeton = j?.createdItem?.accessToken;
  if (!jeton) throw new Error(`Samsung jetonu alınamadı: ${JSON.stringify(j).slice(0, 200)}`);
  return { jeton, serviceAccountId: cfg.serviceAccountId, contentId: cfg.contentId };
}

/* --------------------------------------------------------------- Huawei */
/* AppGallery Connect: client_id + client_secret → token.
   ~/.ortaksat-keys/huawei.json = { "clientId": "...", "clientSecret": "...", "appId": "..." } */

export function huaweiYapilandirma() {
  const yol = join(ANAHTAR_DIZINI, "huawei.json");
  if (!existsSync(yol)) throw new EksikKurulum("Huawei AppGallery hesabı/anahtarı yok (huawei.json)");
  return JSON.parse(readFileSync(yol, "utf8"));
}

export async function huaweiJeton() {
  const cfg = huaweiYapilandirma();
  const res = await fetch("https://connect-api.cloud.huawei.com/api/oauth2/v1/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grant_type: "client_credentials", client_id: cfg.clientId, client_secret: cfg.clientSecret })
  });
  const j = await res.json().catch(() => ({}));
  if (!j.access_token) throw new Error(`Huawei jetonu alınamadı: ${JSON.stringify(j).slice(0, 200)}`);
  return { jeton: j.access_token, clientId: cfg.clientId, appId: cfg.appId };
}

/* --------------------------------------------------------------- Xiaomi */
/* GetApps açık API'si RSA imzalı ve başvuru gerektirir.
   ~/.ortaksat-keys/xiaomi.json = { "email": "...", "privateKeyFile": "xiaomi-private.pem" } */

export function xiaomiYapilandirma() {
  const yol = join(ANAHTAR_DIZINI, "xiaomi.json");
  if (!existsSync(yol)) throw new EksikKurulum("Xiaomi GetApps hesabı/anahtarı yok (xiaomi.json)");
  return JSON.parse(readFileSync(yol, "utf8"));
}
