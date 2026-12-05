import { test, type Browser } from "@playwright/test";
import * as fs from "fs";
import { createConfirmedUser, resetAuthRateLimits, runSql, uniqueEmail, E2E_LISTING_TAG } from "./helpers/supabase-admin";

/**
 * SATIŞ & KAZANÇ EKRANLARI görsel turu: gerçekçi veriyle (satıcı: 6 ilan farklı durumlarda, ortak: 3 onaylı +
 * 1 bekleyen ortaklık, tıklamalar, siparişler, bekleyen/onaylı/ödenmiş komisyon) İlanlarım, Mağazam,
 * Ortak Satışlarım, Kazançlarım, Paylaşım Bağlantılarım ekranlarının masaüstü + telefon görüntüsünü alır.
 * Çalıştır: E2E_BASE_URL=http://localhost:8081 SALES_OUT=... npx playwright test zz-sales-screens
 * Uygulama görünümü için: E2E_BASE_URL=http://localhost:8090 (EXPO_PUBLIC_MOBILE_PREVIEW=1) SALES_VP=phone
 */
const PW = "GucluSifre123!";
const OUT = process.env.SALES_OUT || "e2e-artifacts/sales-screens";
const ONLY = process.env.SALES_VP; // "desk" | "phone"

async function ctxFor(browser: Browser, email: string, vp: { width: number; height: number; mobile: boolean }) {
  await resetAuthRateLimits();
  const url = process.env.E2E_SUPABASE_URL || "https://akyzzdwbzgsnhdircuce.supabase.co";
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: process.env.E2E_SUPABASE_ANON || "", "Content-Type": "application/json" }, body: JSON.stringify({ email: email.toLowerCase(), password: PW }) });
  const s = JSON.stringify(await res.json());
  const key = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, locale: "tr-TR" });
  await ctx.addInitScript(([k, v]) => { try { window.localStorage.setItem(k, v); window.localStorage.setItem("ortaksat.cookieConsent.v1", JSON.stringify({ v: 1, analytics: false, marketing: false, at: new Date().toISOString() })); } catch { /* yok */ } }, [key, s]);
  return ctx;
}

test.setTimeout(900_000);

test("satış & kazanç ekranları görsel tur", async ({ browser }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const sEmail = uniqueEmail("salesS"), pEmail = uniqueEmail("salesP");
  const seller = await createConfirmedUser(sEmail, PW, "Ayşe Teknoloji");
  const partner = await createConfirmedUser(pEmail, PW, "Mehmet Kaya");
  await runSql(`update profiles set bio='İstanbul Kadıköy''de 12 yıldır elektronik ve ev aletleri satıyoruz. Faturalı, garantili ürünler.', city='İstanbul' where id='${seller}'`);

  const defs: Array<[string, number, string, string, number]> = [
    ["Apple iPhone 14 128 GB Gece Yarısı Garantili", 32500, "active", "electronics", 8],
    ["Sony PlayStation 5 Slim Dijital Sürüm", 21900, "active", "games", 10],
    ["Dyson V12 Detect Slim Kablosuz Süpürge", 18750, "active", "home", 12],
    ["Canon EOS 250D 18-55 mm Kit Fotoğraf Makinesi", 24900, "paused", "camera", 7],
    ["Bosch Serie 6 Bulaşık Makinesi 60 cm", 27400, "pending_review", "home", 9],
    ["Xiaomi Redmi Note 13 Pro 256 GB", 14200, "sold", "electronics", 6]
  ];
  const pics = (await runSql<Array<{ u: string }>>(`select distinct cover_image_url u from listings where cover_image_url like '%/storage/v1/object/public/listing-images/%' and status='active' limit 6`)).map((r) => r.u);
  const IMG = (_: string, i: number) => pics[i % Math.max(1, pics.length)] ?? "";
  const ids: string[] = [];
  for (const [i, [title, price, status, img, rate]] of defs.entries()) {
    const r = await runSql<Array<{ id: string }>>(`insert into listings (owner_id, title, slug, description, price, commission_type, commission_value, category, location, status, partnership_mode, currency, stock_count, cover_image_url, created_at)
      values ('${seller}', '${title} ${E2E_LISTING_TAG}', 'e2e-sales-${Date.now()}-${i}', 'Sıfır ayarında, kutulu ve faturalı ürün. Kargo alıcıya aittir; elden teslim Kadıköy''de mümkündür.', ${price}, 'rate', ${rate}, 'Elektronik', 'İstanbul / Kadıköy', '${status}', 'open', 'TRY', ${status === "sold" ? 0 : 3}, '${IMG(img, i)}', now() - interval '${i * 3} days') returning id`);
    ids.push(r[0].id);
  }
  // Ortaklıklar: 3 onaylı + 1 bekleyen.
  const ps: string[] = [];
  for (const [i, lid] of ids.slice(0, 4).entries()) {
    const r = await runSql<Array<{ id: string }>>(`insert into partnerships (listing_id, partner_id, ref_code, status, approved_at, created_at, share_channel)
      values ('${lid}', '${partner}', 'e2e${Date.now().toString(36)}${i}', '${i === 3 ? "pending" : "active"}', ${i === 3 ? "null" : "now() - interval '" + (10 - i) + " days'"}, now() - interval '${11 - i} days', 'instagram') returning id`);
    ps.push(r[0].id);
  }
  // Tıklamalar (son 14 gün).
  await runSql(`insert into referral_clicks (listing_id, partnership_id, ref_code, created_at, channel)
    select p.listing_id, p.id, p.ref_code, now() - (g || ' hours')::interval, (array['instagram','whatsapp','direct'])[1 + g % 3]
    from partnerships p, generate_series(1, 60, 3) g where p.id in ('${ps[0]}','${ps[1]}','${ps[2]}')`);
  // Siparişler + komisyonlar: bekleyen, onaylı, ödenmiş.
  const sale = async (pi: number, li: number, amount: number, cstatus: string, daysAgo: number) => {
    const o = await runSql<Array<{ id: string }>>(`insert into orders (listing_id, seller_id, partnership_id, amount, status, created_at) values ('${ids[li]}', '${seller}', '${ps[pi]}', ${amount}, 'delivered', now() - interval '${daysAgo} days') returning id`);
    await runSql(`insert into commissions (order_id, listing_id, partnership_id, amount, sale_amount, quantity, buyer_name, status, created_at, approved_at, paid_at)
      values ('${o[0].id}', '${ids[li]}', '${ps[pi]}', ${Math.round(amount * defs[li][4] / 100)}, ${amount}, 1, 'Zeynep A.', '${cstatus}', now() - interval '${daysAgo} days',
      ${cstatus === "pending" ? "null" : "now() - interval '" + Math.max(0, daysAgo - 1) + " days'"}, ${cstatus === "paid" ? "now() - interval '" + Math.max(0, daysAgo - 2) + " days'" : "null"})`);
  };
  await sale(0, 0, 32500, "paid", 9);
  await sale(1, 1, 21900, "approved", 4);
  await sale(2, 2, 18750, "pending", 1);

  const vps = [
    { name: "desk", width: 1440, height: Number(process.env.SALES_H_DESK || 2800), mobile: false },
    { name: "phone", width: 390, height: Number(process.env.SALES_H_PHONE || 2600), mobile: true }
  ].filter((v) => !ONLY || v.name === ONLY);
  const shots: Array<[string, string, string]> = [
    [sEmail, "/seller", "1-ilanlarim"],
    [sEmail, `/store/${seller}`, "2-magazam"],
    [pEmail, "/partner", "3-ortak-satislarim"],
    [pEmail, "/partner?tab=active", "3b-ortakliklarim"],
    [pEmail, "/earnings", "4-kazanclarim"],
    [pEmail, "/partner?tab=links", "5-paylasim-baglantilarim"],
    [sEmail, "/earnings", "4b-kazanclarim-satici"]
  ];
  const only = (process.env.SALES_SHOTS || "").split(",").filter(Boolean);
  for (const vp of vps) {
    for (const [email, path, name] of shots.filter(([, , n]) => !only.length || only.some((o) => n.startsWith(o)))) {
      const ctx = await ctxFor(browser, email, vp);
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(9000);
      await page.screenshot({ path: `${OUT}/${vp.name}-${name}.png`, fullPage: true });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      // SALES_EVAL: tanı için sayfada çalıştırılacak ifade (ör. kart genişlikleri); sonucu .txt'ye yazılır.
      const probe = process.env.SALES_EVAL ? await page.evaluate(async (code) => { try { return JSON.stringify(await (0, eval)(code)); } catch (e) { return String(e); } }, process.env.SALES_EVAL) : "";
      fs.writeFileSync(`${OUT}/${vp.name}-${name}.txt`, `url=${page.url()}\noverflow=${overflow}\nerrors=${errors.join(" | ")}\nprobe=${probe}\n\n` + (await page.locator("body").innerText()).slice(0, 6000));
      await ctx.close();
    }
  }
  fs.writeFileSync(`${OUT}/ids.json`, JSON.stringify({ seller, partner, sEmail, pEmail, ids, ps }));
});
