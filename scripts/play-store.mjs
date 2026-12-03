#!/usr/bin/env node
/**
 * Google Play yayın betiği (bağımlılıksız; servis hesabı JWT'si Node crypto ile imzalanır).
 *
 *   node scripts/play-store.mjs durum
 *       Kanalların (internal/alpha/beta/production) sürüm durumunu gösterir. HİÇBİR ŞEY kaydetmez.
 *   node scripts/play-store.mjs yukle <dosya.aab> [kanal=production] [--taslak] [--not "Yenilikler metni"]
 *       .aab yükler, tr-TR sürüm notunu yazar, kanala atar ve kaydeder (commit).
 *       --taslak: sürüm "draft" olarak kalır (Console'dan elle yayınlanır).
 *
 * Anahtar: ~/.ortaksat-keys/mypay-57d2d-firebase-adminsdk-*.json (Play Console'da yalnız com.ortaksat.app yetkili).
 * KURAL (bkz. hafıza play-api-edit-rules): Console'da inceleme bekleyen değişiklik varken yükleme yapma;
 * mağaza başlık/açıklama metinlerine bu betik DOKUNMAZ.
 */
import { createSign } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const PKG = "com.ortaksat.app";
const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PKG}`;
const UPLOAD = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PKG}`;

function keyFile() {
  const dir = join(homedir(), ".ortaksat-keys");
  const f = readdirSync(dir).find((n) => /^mypay-57d2d-firebase-adminsdk-.*\.json$/.test(n));
  if (!f) throw new Error(`Play servis anahtarı bulunamadı: ${dir}`);
  return JSON.parse(readFileSync(join(dir, f), "utf8"));
}

async function token() {
  const k = keyFile();
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: k.client_email, scope: "https://www.googleapis.com/auth/androidpublisher", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3000 })}`;
  const sig = createSign("RSA-SHA256").update(unsigned).sign(k.private_key, "base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }) });
  const j = await r.json();
  if (!j.access_token) throw new Error(`Jeton alınamadı: ${JSON.stringify(j)}`);
  return j.access_token;
}

async function call(tok, method, url, body, raw) {
  const r = await fetch(url, { method, headers: { Authorization: `Bearer ${tok}`, ...(raw ? { "Content-Type": "application/octet-stream" } : body ? { "Content-Type": "application/json" } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${url.replace(API, "").replace(UPLOAD, "")} → ${r.status} ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : {};
}

async function durum() {
  const tok = await token();
  const edit = await call(tok, "POST", `${API}/edits`, {});
  try {
    const t = await call(tok, "GET", `${API}/edits/${edit.id}/tracks`);
    for (const tr of t.tracks ?? []) {
      const rel = (tr.releases ?? []).map((r) => `${r.name ?? "?"} [${(r.versionCodes ?? []).join(",")}] ${r.status}${r.userFraction ? ` %${r.userFraction * 100}` : ""}`).join(" | ");
      console.log(`${tr.track.padEnd(12)} ${rel || "—"}`);
    }
  } finally {
    await call(tok, "DELETE", `${API}/edits/${edit.id}`).catch(() => {});
  }
}

async function yukle(file, track = "production", draft = false, notes = "") {
  if (!file || !statSync(file).isFile()) throw new Error("Kullanım: yukle <dosya.aab> [kanal] [--taslak] [--not \"metin\"]");
  const tok = await token();
  const edit = await call(tok, "POST", `${API}/edits`, {});
  try {
    console.log(`Yükleniyor: ${file} (${(statSync(file).size / 1048576).toFixed(1)} MB)…`);
    const b = await call(tok, "POST", `${UPLOAD}/edits/${edit.id}/bundles?uploadType=media`, undefined, readFileSync(file));
    console.log(`Paket kabul edildi: versionCode ${b.versionCode}`);
    const release = { versionCodes: [String(b.versionCode)], status: draft ? "draft" : "completed", ...(notes ? { releaseNotes: [{ language: "tr-TR", text: notes.slice(0, 500) }] } : {}) };
    await call(tok, "PUT", `${API}/edits/${edit.id}/tracks/${track}`, { track, releases: [release] });
    await call(tok, "POST", `${API}/edits/${edit.id}:commit`);
    console.log(`Tamam: versionCode ${b.versionCode} → ${track} (${release.status}). Google incelemesinden sonra yayına girer.`);
  } catch (e) {
    await call(tok, "DELETE", `${API}/edits/${edit.id}`).catch(() => {});
    throw e;
  }
}

const [cmd, ...rest] = process.argv.slice(2);
const flag = (n) => rest.includes(n);
const opt = (n) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined; };
const positional = rest.filter((a, i) => !a.startsWith("--") && !(i > 0 && rest[i - 1] === "--not"));
try {
  if (cmd === "durum") await durum();
  else if (cmd === "yukle") await yukle(positional[0], positional[1] ?? "production", flag("--taslak"), opt("--not") ?? "");
  else console.log("Komutlar: durum | yukle <dosya.aab> [kanal] [--taslak] [--not \"metin\"]");
} catch (e) {
  console.error(String(e?.message ?? e));
  process.exit(1);
}
