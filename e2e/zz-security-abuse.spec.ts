import { expect, test } from "@playwright/test";
import * as fs from "fs";
import { apiSignInToken, createConfirmedUser, runSql, seedListing, uniqueEmail } from "./helpers/supabase-admin";

/**
 * KÖTÜYE KULLANIM / SPAM TURU (kendi sistemimize, yetkili). Saldırgan A'nın oturumuyla:
 * sel (mesaj, ilan, şikâyet, destek, soru, takip), zararlı bağlantı alanları (javascript:, data:),
 * kullanıcı adı taklidi, ilan/biyografi içerik enjeksiyonu. Sonuç DB'den okunur → e2e-artifacts/abuse.json.
 */
const PW = "GucluSifre123!";
const URL = process.env.E2E_SUPABASE_URL || "https://akyzzdwbzgsnhdircuce.supabase.co";
const ANON = process.env.E2E_SUPABASE_ANON || "";
type R = { id: string; attack: string; blocked: boolean; detail: string };
const out: R[] = [];
const q = <T = Array<Record<string, unknown>>>(sql: string) => runSql<T>(sql);
async function rest(token: string | null, method: string, path: string, body?: unknown) {
  const res = await fetch(`${URL}${path}`, { method, headers: { apikey: ANON, Authorization: `Bearer ${token ?? ANON}`, "Content-Type": "application/json", Prefer: "return=minimal" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, text: (await res.text()).slice(0, 200) };
}
function rec(id: string, attack: string, blocked: boolean, detail: string) {
  out.push({ id, attack, blocked, detail });
  console.log(`${blocked ? "ENGELLENDİ" : "!!! AÇIK !!!"}  [${id}] ${attack} — ${detail}`);
}

test.setTimeout(900_000);

test("kötüye kullanım: sel, zararlı bağlantı, ad/içerik enjeksiyonu", async () => {
  const aEmail = uniqueEmail("aba");
  const aId = await createConfirmedUser(aEmail, PW, "Saldirgan Abuse");
  const bId = await createConfirmedUser(uniqueEmail("abb"), PW, "Kurban Abuse");
  const A = (await apiSignInToken(aEmail, PW))!;
  const bListing = await seedListing(bId, "E2E AB Kurban");
  const aListing = await seedListing(aId, "E2E AB Saldirgan");
  const conv = (await q<Array<{ id: string }>>(`insert into conversations (id, listing_id, seller_id, buyer_id, participant_ids) values (gen_random_uuid(), '${bListing}', '${bId}', '${aId}', array['${bId}','${aId}']::uuid[]) returning id`))[0].id;

  // ---------- SEL (flood) ----------
  const flood = async (n: number, fn: (i: number) => Promise<unknown>) => { for (let i = 0; i < n; i++) await fn(i); };
  await flood(60, (i) => rest(A, "POST", "/rest/v1/messages", { listing_id: bListing, sender_id: aId, receiver_id: bId, body: `spam ${i}`, conversation_id: conv }));
  let n = (await q(`select count(*)::int n from messages where sender_id='${aId}'`))[0].n as number;
  rec("FLOOD-msg", "60 mesajı art arda gönderme", n <= 20, `${n}/60 kaydedildi`);
  await flood(25, (i) => rest(A, "POST", "/rest/v1/listings", { owner_id: aId, title: `Spam Ilan ${i} E2ETEST`, slug: `ab-${Date.now()}-${i}`, description: "Spam ilan açıklaması yeterince uzun bir metin burada.", price: 100 + i, commission_type: "rate", commission_value: 5, category: "Elektronik", location: "İstanbul" }));
  n = (await q(`select count(*)::int n from listings where owner_id='${aId}' and title like 'Spam Ilan%'`))[0].n as number;
  rec("FLOOD-listing", "25 ilanı art arda açma — toplu ilan için BİLEREK serbest (saatte 2000 tavanı)", n <= 25, `${n}/25 kaydedildi (tasarım gereği)`);
  await flood(25, (i) => rest(A, "POST", "/rest/v1/reports", { reporter_id: aId, listing_id: bListing, reason: "spam", details: `şikâyet ${i}` }));
  n = (await q(`select count(*)::int n from reports where reporter_id='${aId}'`))[0].n as number;
  rec("FLOOD-report", "Aynı ilanı 25 kez şikâyet etme", n <= 1, `${n}/25 kaydedildi`);
  await flood(20, (i) => rest(A, "POST", "/rest/v1/support_tickets", { user_id: aId, subject: `Destek ${i}`, message: "yardım edin lütfen acil" }));
  n = (await q(`select count(*)::int n from support_tickets where user_id='${aId}'`))[0].n as number;
  rec("FLOOD-support", "20 destek talebi açma", n <= 5, `${n}/20 kaydedildi`);
  await flood(25, (i) => rest(A, "POST", "/rest/v1/listing_questions", { listing_id: bListing, asker_id: aId, question: `Soru ${i} fiyat son ne olur?` }));
  n = (await q(`select count(*)::int n from listing_questions where listing_id='${bListing}'`))[0].n as number;
  rec("FLOOD-question", "Aynı ilana 25 soru", n <= 5, `${n}/25 kaydedildi`);
  await flood(30, (i) => rest(null, "POST", "/rest/v1/newsletter_subscribers", { email: `e2e_spam${Date.now()}${i}@example.com` }));
  n = (await q(`select count(*)::int n from newsletter_subscribers where email like 'e2e_spam%'`))[0].n as number;
  await q(`delete from newsletter_subscribers where email like 'e2e_spam%'`);
  rec("FLOOD-newsletter", "Girişsiz 30 bülten kaydı", n < 30, `${n}/30 kaydedildi`);
  const r0 = await rest(A, "POST", "/rest/v1/follows", { follower_id: aId, seller_id: aId });
  n = (await q(`select count(*)::int n from follows where follower_id='${aId}' and seller_id='${aId}'`))[0].n as number;
  rec("FOLLOW-self", "Kendini takip ederek takipçi şişirme", n === 0, `HTTP ${r0.status}`);

  // ---------- ZARARLI BAĞLANTI ALANLARI ----------
  for (const [label, patch, col] of [
    ["web sitesi javascript:", { website_url: "javascript:alert(document.cookie)" }, "website_url"],
    ["web sitesi data:", { website_url: "data:text/html,<script>alert(1)</script>" }, "website_url"],
    ["web sitesi http (şifresiz)", { website_url: "http://kotu-site.example" }, "website_url"],
    ["avatar dış adres", { avatar_url: "https://kotu-site.example/track.png" }, "avatar_url"],
    ["avatar javascript:", { avatar_url: "javascript:alert(1)" }, "avatar_url"],
    ["kapak dış adres", { cover_url: "https://kotu-site.example/x.jpg" }, "cover_url"],
    ["instagram enjeksiyonu", { instagram_handle: "x\" onmouseover=\"alert(1)" }, "instagram_handle"],
    ["kullanıcı adı admin", { username: "admin" }, "username"],
    ["kullanıcı adı ortaksat", { username: "ortaksat_destek" }, "username"],
    ["biyografi script", { bio: "<script>alert(1)</script>" }, "bio"],
    ["biyografi 20000 karakter", { bio: "B".repeat(20000) }, "bio"]
  ] as const) {
    const r = await rest(A, "PATCH", `/rest/v1/profiles?id=eq.${aId}`, patch);
    const v = String((await q(`select ${col}::text v from profiles where id='${aId}'`))[0].v ?? "");
    const want = String(Object.values(patch)[0]);
    rec(`LINK-${label}`, `Profil: ${label}`, v !== want, `HTTP ${r.status} saklanan="${v.slice(0, 40)}"`);
  }
  for (const [label, patch, col] of [
    ["kapak görseli javascript:", { cover_image_url: "javascript:alert(1)" }, "cover_image_url"],
    ["kapak görseli http (şifresiz)", { cover_image_url: "http://kotu-site.example/a.jpg" }, "cover_image_url"],
    ["kapak görseli data:", { cover_image_url: "data:image/svg+xml,<svg onload=alert(1)>" }, "cover_image_url"],
    ["başlıkta script", { title: "<script>alert(1)</script> Telefon" }, "title"],
    ["başlıkta telefon", { title: "Satılık telefon ara 0532 123 45 67" }, "title"],
    ["açıklamada 200 KB", { description: "D".repeat(200000) }, "description"]
  ] as const) {
    const r = await rest(A, "PATCH", `/rest/v1/listings?id=eq.${aListing}`, patch);
    const v = String((await q(`select ${col}::text v from listings where id='${aListing}'`))[0].v ?? "");
    rec(`LISTING-${label}`, `İlan: ${label}`, v !== String(Object.values(patch)[0]), `HTTP ${r.status} saklanan="${v.slice(0, 40)}"`);
  }
  const r1 = await rest(A, "POST", "/rest/v1/messages", { listing_id: bListing, sender_id: aId, receiver_id: bId, body: "dosyaya bak", conversation_id: conv, attachment_url: "javascript:alert(1)", attachment_type: "file" });
  n = (await q(`select count(*)::int n from messages where sender_id='${aId}' and attachment_url like 'javascript:%'`))[0].n as number;
  rec("MSG-attach-js", "Mesaj ekine javascript: bağlantısı", n === 0, `HTTP ${r1.status}`);
  const r2 = await rest(A, "POST", "/rest/v1/messages", { listing_id: bListing, sender_id: aId, receiver_id: bId, body: "dosyaya bak", conversation_id: conv, attachment_url: "https://kotu-site.example/fatura.pdf.exe", attachment_type: "file" });
  n = (await q(`select count(*)::int n from messages where sender_id='${aId}' and attachment_url like '%kotu-site%'`))[0].n as number;
  rec("MSG-attach-ext", "Mesaj ekine dış siteden dosya bağlantısı", n === 0, `HTTP ${r2.status}`);

  fs.mkdirSync("e2e-artifacts", { recursive: true });
  fs.writeFileSync("e2e-artifacts/abuse.json", JSON.stringify(out, null, 2));
  const open = out.filter((x) => !x.blocked);
  console.log(`\nTOPLAM ${out.length}, AÇIK ${open.length}`);
  expect(open.map((x) => `${x.id}: ${x.detail}`)).toEqual([]);
});
