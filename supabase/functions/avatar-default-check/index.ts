/**
 * Google'ın OTOMATİK HARF RESMİNİ profil fotoğrafından ayıklar (kullanıcı onayı 2026-12-03).
 * Fotoğrafı olmayan Google hesapları için Google renkli zemin + harf ("MF", "m") resmi üretir; bu resim bizim
 * "yalnız adın ilk harfi" kuralını bozar (bkz. lib/name-initial.ts). Ayırt edici işaret (2026-12-03 ölçümü):
 * "=s256-c" boyutunda otomatik resim PNG ve < 8 KB; gerçek fotoğraf JPEG ve 17 KB+.
 * Otomatik resimse profiles.avatar_url boşaltılır (yalnız adres hâlâ aynıysa) → simgede tek baş harf görünür.
 * Kullanıcının kendi yüklediği fotoğraf (Supabase depolama) asla denetlenmez.
 * Her adres bir kez denetlenir (public.avatar_checks). pg_cron 5 dakikada bir çağırır (x-avatar-secret).
 */
const BASE = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SECRET = Deno.env.get("AVATAR_CHECK_SECRET") ?? "";
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

async function isGoogleDefault(url: string): Promise<boolean | null> {
  try {
    // Yalnız Google'ın resim sunucusu: adresin herhangi bir yerinde "googleusercontent.com" geçmesi yetmez.
    const target = new URL(url.split("=")[0] + "=s256-c");
    if (target.protocol !== "https:" || !(target.hostname === "googleusercontent.com" || target.hostname.endsWith(".googleusercontent.com"))) return null;
    const r = await fetch(target, { signal: AbortSignal.timeout(8000), redirect: "error" });
    if (!r.ok) return null;
    const bytes = (await r.arrayBuffer()).byteLength;
    const png = (r.headers.get("content-type") ?? "").includes("png");
    return png && bytes < 8000;
  } catch {
    return null;
  }
}

// Sabit sürede karşılaştırma (zamanlama ile gizli anahtar tahmini yapılamaz) — trust-maintenance ile aynı.
async function equalSecret(a: string, b: string) {
  const hashes = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
  const x = new Uint8Array(hashes[0]), y = new Uint8Array(hashes[1]);
  let mismatch = 0;
  for (let i = 0; i < x.length; i++) mismatch |= x[i] ^ y[i];
  return mismatch === 0;
}

Deno.serve(async (req) => {
  const supplied = req.headers.get("x-avatar-secret") ?? "";
  if (!SECRET || supplied.length > 256 || !(await equalSecret(SECRET, supplied))) return new Response("yetkisiz", { status: 401 });
  const profiles: Array<{ id: string; avatar_url: string }> = await fetch(`${BASE}/rest/v1/profiles?select=id,avatar_url&avatar_url=like.*googleusercontent.com*&limit=500`, { headers: H }).then((r) => r.json());
  const checked: Array<{ url: string }> = await fetch(`${BASE}/rest/v1/avatar_checks?select=url`, { headers: H }).then((r) => r.json());
  const seen = new Set(checked.map((c) => c.url));
  let cleared = 0;
  let kept = 0;
  for (const p of profiles.filter((x) => !seen.has(x.avatar_url)).slice(0, 60)) {
    const def = await isGoogleDefault(p.avatar_url);
    if (def === null) continue; // ağ hatası → sonraki turda yeniden denenir
    if (def) {
      await fetch(`${BASE}/rest/v1/profiles?id=eq.${p.id}&avatar_url=eq.${encodeURIComponent(p.avatar_url)}`, { method: "PATCH", headers: H, body: JSON.stringify({ avatar_url: null }) });
      cleared++;
    } else kept++;
    await fetch(`${BASE}/rest/v1/avatar_checks`, { method: "POST", headers: { ...H, Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ url: p.avatar_url, is_default: def }) });
  }
  return Response.json({ cleared, kept });
});
