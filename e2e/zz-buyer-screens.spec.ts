import { test, type Browser } from "@playwright/test";
import * as fs from "fs";
import { createConfirmedUser, resetAuthRateLimits, runSql, uniqueEmail, E2E_LISTING_TAG } from "./helpers/supabase-admin";

/**
 * ALIŞVERİŞ & TAKİP EKRANLARI görsel turu (Hesabım ikinci grup): gerçekçi veriyle Tekliflerim (alıcı + satıcı),
 * Favori Aramalarım, Favori Satıcılarım, Son Gezdiğim İlanlar, Fiyat Takibi, İlan Karşılaştırma.
 * Çalıştır: E2E_BASE_URL=http://localhost:8081 BUY_OUT=... npx playwright test zz-buyer-screens
 * Uygulama görünümü: E2E_BASE_URL=http://localhost:8090 (EXPO_PUBLIC_MOBILE_PREVIEW=1) BUY_VP=phone
 * BUY_SHOTS=ad-öneki filtresi, BUY_H_DESK / BUY_H_PHONE görünüm yüksekliği.
 */
const PW = "GucluSifre123!";
const OUT = process.env.BUY_OUT || "e2e-artifacts/buyer-screens";
const ONLY = process.env.BUY_VP;

async function ctxFor(browser: Browser, email: string, vp: { width: number; height: number; mobile: boolean }, local: Record<string, string>) {
  await resetAuthRateLimits();
  const url = process.env.E2E_SUPABASE_URL || "https://akyzzdwbzgsnhdircuce.supabase.co";
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: process.env.E2E_SUPABASE_ANON || "", "Content-Type": "application/json" }, body: JSON.stringify({ email: email.toLowerCase(), password: PW }) });
  const s = JSON.stringify(await res.json());
  const key = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, locale: "tr-TR" });
  await ctx.addInitScript(([k, v, extra]) => {
    try {
      window.localStorage.setItem(k, v);
      window.localStorage.setItem("ortaksat.cookieConsent.v1", JSON.stringify({ v: 1, analytics: false, marketing: false, at: new Date().toISOString() }));
      for (const [a, b] of Object.entries(JSON.parse(extra) as Record<string, string>)) window.localStorage.setItem(a, b);
    } catch { /* yok */ }
  }, [key, s, JSON.stringify(local)]);
  return ctx;
}

test.setTimeout(900_000);

test("alışveriş & takip ekranları görsel tur", async ({ browser }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const sEmail = uniqueEmail("buyS"), bEmail = uniqueEmail("buyB");
  const seller = await createConfirmedUser(sEmail, PW, "Ayşe Teknoloji");
  const buyer = await createConfirmedUser(bEmail, PW, "Zeynep Arslan");
  await runSql(`update profiles set bio='Kadıköy''de elektronik ve ev aletleri. Faturalı, garantili ürünler.', city='İstanbul' where id='${seller}'`);
  const defs: Array<[string, number]> = [
    ["Apple iPhone 14 128 GB Gece Yarısı Garantili", 32500],
    ["Sony PlayStation 5 Slim Dijital Sürüm", 21900],
    ["Dyson V12 Detect Slim Kablosuz Süpürge", 18750],
    ["Canon EOS 250D 18-55 mm Kit Fotoğraf Makinesi", 24900],
    ["Bosch Serie 6 Bulaşık Makinesi 60 cm", 27400]
  ];
  const pics = (await runSql<Array<{ u: string }>>(`select distinct cover_image_url u from listings where cover_image_url like '%/storage/v1/object/public/listing-images/%' and status='active' limit 6`)).map((r) => r.u);
  const ids: string[] = [];
  for (const [i, [title, price]] of defs.entries()) {
    const r = await runSql<Array<{ id: string }>>(`insert into listings (owner_id, title, slug, description, price, commission_type, commission_value, category, location, status, partnership_mode, currency, stock_count, cover_image_url, attributes, created_at)
      values ('${seller}', '${title} ${E2E_LISTING_TAG}', 'e2e-buy-${Date.now()}-${i}', 'Sıfır ayarında, kutulu ve faturalı ürün. Kargo alıcıya aittir.', ${price}, 'rate', 8, 'Elektronik', 'İstanbul / Kadıköy', 'active', 'open', 'TRY', 3, '${pics[i % Math.max(1, pics.length)] ?? ""}', '{"durum":"Sıfır","garanti":"Var"}'::jsonb, now() - interval '${i * 2} days') returning id`);
    ids.push(r[0].id);
  }
  // Favoriler: kaydedilen fiyat farklı → fiyat takibinde düşen / artan / aynı.
  const saved = [36000, 21900, 17500, 26900];
  for (const [i, sp] of saved.entries()) await runSql(`insert into favorites (listing_id, user_id, saved_price, created_at) values ('${ids[i]}', '${buyer}', ${sp}, now() - interval '${i + 1} days')`);
  await runSql(`insert into follows (follower_id, seller_id) values ('${buyer}', '${seller}')`);
  await runSql(`insert into saved_searches (id, user_id, q, filters) values
    ('ss-${Date.now()}-1', '${buyer}', 'iphone 14', '{"cat":"Elektronik > Cep Telefonu","city":"İstanbul","price":"20000-35000"}'::jsonb),
    ('ss-${Date.now()}-2', '${buyer}', '', '{"cat":"Ev & Yaşam > Beyaz Eşya","open":true}'::jsonb)`);
  // Teklifler: bekleyen, karşı teklif, kabul, red.
  await runSql(`insert into offers (listing_id, buyer_id, seller_id, amount, note, status, counter_amount, responded_at, created_at) values
    ('${ids[0]}', '${buyer}', '${seller}', 30000, 'Bugün elden alabilirim.', 'pending', null, null, now() - interval '3 hours'),
    ('${ids[1]}', '${buyer}', '${seller}', 19500, null, 'countered', 20800, now() - interval '1 hours', now() - interval '1 days'),
    ('${ids[2]}', '${buyer}', '${seller}', 18000, null, 'accepted', null, now() - interval '2 days', now() - interval '3 days'),
    ('${ids[3]}', '${buyer}', '${seller}', 20000, 'Kutusuz olsa da olur.', 'rejected', null, now() - interval '4 days', now() - interval '5 days')`);

  const local = { ortaksat_recent_v1: JSON.stringify(ids.slice(0, 5)), ortaksat_compare_v1: JSON.stringify(ids.slice(0, 3)) };
  const vps = [
    { name: "desk", width: 1440, height: Number(process.env.BUY_H_DESK || 1800), mobile: false },
    { name: "phone", width: 390, height: Number(process.env.BUY_H_PHONE || 2000), mobile: true }
  ].filter((v) => !ONLY || v.name === ONLY);
  const shots: Array<[string, string, string]> = [
    [bEmail, "/offers", "6-tekliflerim"],
    [sEmail, "/offers", "6b-tekliflerim-satici"],
    [bEmail, "/mobile-tools?mode=saved-searches", "7-favori-aramalar"],
    [bEmail, "/following", "8-favori-saticilar"],
    [bEmail, "/mobile-tools?mode=recent", "9-son-gezdiklerim"],
    [bEmail, "/mobile-tools?mode=price-watch", "10-fiyat-takibi"],
    [bEmail, "/mobile-tools?mode=compare", "11-karsilastirma"]
  ];
  const only = (process.env.BUY_SHOTS || "").split(",").filter(Boolean);
  for (const vp of vps) {
    for (const [email, path, name] of shots.filter(([, , n]) => !only.length || only.some((o) => n.startsWith(o)))) {
      const ctx = await ctxFor(browser, email, vp, local);
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(9000);
      // Geliştirme sunucusu yeniden derlemeden sonraki ilk istekte "unknown module" hatası verebiliyor → bir kez yenile.
      if (/Requiring unknown module/.test(await page.locator("body").innerText().catch(() => ""))) { await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForTimeout(9000); }
      await page.screenshot({ path: `${OUT}/${vp.name}-${name}.png`, fullPage: true });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      fs.writeFileSync(`${OUT}/${vp.name}-${name}.txt`, `url=${page.url()}\noverflow=${overflow}\nerrors=${errors.join(" | ")}\n\n` + (await page.locator("body").innerText()).slice(0, 5000));
      await ctx.close();
    }
  }
});
