// Depo hijyeni (gece pg_cron ile, ya da yönetici elle): büyük pazar yerlerinin yaptığı gibi
//  1) hiçbir ilana / profile / mesaja bağlı olmayan dosyaları (silinen ilan, vazgeçilen taslak, değiştirilen
//     profil fotoğrafı) ÇÖP KUTUSUNA taşır: `_trash/<gün>/<eski yol>` — 30 gün geri alınabilir;
//  2) son yüklenenlerin İLK BAYTLARINA bakar: gerçek görsel değilse (yeniden adlandırılmış dosya, bozuk/boş
//     yükleme) çöpe taşır (depo yalnız beyan edilen türe bakıyordu);
//  3) çöpte 30 günü dolanları kalıcı siler.
// "Hangi dosya kullanılmıyor" kararını SQL verir (public.storage_cleanup_candidates: public şemadaki TÜM
// metin/jsonb kolonları taranır, 8 günden genç dosyaya dokunulmaz). Burada yalnız Storage API işlemi var.
//
// Yetki: x-janitor-secret (pg_cron) veya etkin yönetici oturumu. {"dry_run": true} → hiçbir şey taşımaz/silmez.
import { createClient } from "npm:@supabase/supabase-js@2.107.0";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SECRET = Deno.env.get("STORAGE_JANITOR_SECRET") ?? "";
const MAX_MOVES = 300;

type Obj = { bucket: string; name: string; size?: number | null; mimetype?: string | null };

function isImage(b: Uint8Array): boolean {
  if (b.length < 12) return false;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true; // JPEG
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return true; // PNG
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return true; // GIF
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return true; // WebP
  return false;
}

async function headBytes(bucket: string, name: string): Promise<Uint8Array | null> {
  const path = name.split("/").map(encodeURIComponent).join("/");
  try {
    const res = await fetch(`${URL_}/storage/v1/object/${bucket}/${path}`, {
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, Range: "bytes=0-15" }
    });
    if (!res.ok && res.status !== 206) return null; // okunamadı → karar verme (silme yok)
    return new Uint8Array(await res.arrayBuffer()).slice(0, 16);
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
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const admin = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });

  // Yetki: cron sırrı ya da etkin yönetici.
  const given = req.headers.get("x-janitor-secret") ?? "";
  let allowed = !!SECRET && !!given && given.length <= 256 && await equalSecret(given, SECRET);
  if (!allowed) {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer /i, "");
    if (jwt && jwt.length < 4096 && jwt !== KEY) {
      const { data } = await admin.auth.getUser(jwt);
      if (data?.user) {
        const { data: p } = await admin.from("profiles").select("role, status").eq("id", data.user.id).maybeSingle();
        allowed = !!p && p.status === "active" && ["admin", "super_admin"].includes(p.role);
      }
    }
  }
  if (!allowed) return json({ error: "yetkisiz" }, 401);

  let body: { dry_run?: boolean } = {};
  try { body = await req.json(); } catch { /* boş gövde */ }
  const dry = body.dry_run === true;
  const day = new Date().toISOString().slice(0, 10);
  const report = { dry_run: dry, trashed: [] as string[], trashed_bytes: 0, invalid: [] as string[], purged: 0, errors: [] as string[] };

  const toTrash = async (o: Obj, why: "orphan" | "invalid") => {
    if (report.trashed.length + report.invalid.length >= MAX_MOVES) return;
    const label = `${o.bucket}/${o.name}`;
    if (why === "orphan") { report.trashed.push(label); report.trashed_bytes += Number(o.size ?? 0); }
    else report.invalid.push(label);
    if (dry) return;
    const { error } = await admin.storage.from(o.bucket).move(o.name, `_trash/${day}/${o.name}`);
    if (error) report.errors.push(`${label}: ${error.message}`);
  };

  // 1) Sahipsiz dosyalar.
  const { data: cands, error: cErr } = await admin.rpc("storage_cleanup_candidates", { p_min_age: "8 days" });
  if (cErr) return json({ error: cErr.message }, 500);
  for (const o of (cands ?? []) as Obj[]) await toTrash(o, "orphan");

  // 2) Son 3 günün yüklemelerinde içerik denetimi (yalnız görsel kovaları; video ayrı kovada).
  const since = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
  const { data: recent } = await admin.rpc("storage_recent_objects", { p_since: since });
  const already = new Set(report.trashed);
  for (const o of (recent ?? []) as Obj[]) {
    if (already.has(`${o.bucket}/${o.name}`)) continue;
    const head = await headBytes(o.bucket, o.name);
    if (head && !isImage(head)) await toTrash(o, "invalid");
  }

  // 3) Çöpte 30 günü dolanlar → kalıcı sil.
  const { data: expired } = await admin.rpc("storage_trash_expired", { p_keep: "30 days" });
  const byBucket = new Map<string, string[]>();
  for (const o of (expired ?? []) as Obj[]) byBucket.set(o.bucket, [...(byBucket.get(o.bucket) ?? []), o.name]);
  for (const [bucket, names] of byBucket) {
    report.purged += names.length;
    if (dry) continue;
    for (let i = 0; i < names.length; i += 100) {
      const { error } = await admin.storage.from(bucket).remove(names.slice(i, i + 100));
      if (error) report.errors.push(`${bucket} purge: ${error.message}`);
    }
  }

  await admin.from("storage_janitor_runs").insert({
    dry_run: dry, trashed: report.trashed.length, trashed_bytes: report.trashed_bytes,
    invalid: report.invalid.length, purged: report.purged,
    detail: { trashed: report.trashed.slice(0, 200), invalid: report.invalid, errors: report.errors }
  });
  return json(report);
});
