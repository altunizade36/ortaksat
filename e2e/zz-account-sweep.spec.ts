import { test } from "@playwright/test";
import * as fs from "fs";
import { createConfirmedUser, uniqueEmail, resetAuthRateLimits, runSql, seedListing, seedSale } from "./helpers/supabase-admin";

/**
 * GİRİŞLİ EKRAN TARAMASI (görsel denetim aracı, doğrulama değil): satıcı + ortak olan bir hesapla
 * hesap ekranlarını masaüstü (1440) ve telefon (390) genişliğinde gezer; her ekranın görüntüsünü
 * SWEEP_OUT klasörüne kaydeder ve ölçü sorunlarını (yatay taşma, ekran dışına kesilen öğe, konsol
 * hatası, 4xx/5xx Supabase isteği) sweep.json'a yazar. Çalıştır: npx playwright test zz-account-sweep
 */

const PW = "GucluSifre123!";
const OUT = process.env.SWEEP_OUT || "e2e-artifacts/sweep";
const PAGES: string[] = process.env.SWEEP_PAGES ? JSON.parse(process.env.SWEEP_PAGES) : [
  "/profile", "/offers", "/favorites", "/following", "/messages", "/notifications-tab", "/seller", "/partner",
  "/partner?tab=earning", "/earnings", "/profile-edit", "/account-settings", "/account-security", "/notification-settings",
  "/trust", "/engellenenler", "/legal", "/support", "/reports", "/create", "/menu", "/magaza-sirasi", "/buyer-requests",
];

/** Arayüz yerine oturumu doğrudan yazar (giriş ekranı düzeni değişse de tarama çalışsın). */
async function sessionJson(email: string): Promise<string> {
  await resetAuthRateLimits();
  const url = process.env.E2E_SUPABASE_URL || "https://akyzzdwbzgsnhdircuce.supabase.co";
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { apikey: process.env.E2E_SUPABASE_ANON || "", "Content-Type": "application/json" },
    body: JSON.stringify({ email: email.toLowerCase(), password: PW }),
  });
  if (!res.ok) throw new Error("giriş başarısız " + res.status);
  return JSON.stringify(await res.json());
}

test.setTimeout(900_000);

test("girişli ekran taraması (masaüstü + telefon)", async ({ browser }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const email = uniqueEmail("sweep");
  const me = await createConfirmedUser(email, PW, "Deneme Kullanıcı");
  const other = await createConfirmedUser(uniqueEmail("sweepo"), PW, "Diğer Satıcı");
  const mine = await seedListing(me, "E2E Tarama Ürünüm");
  const theirs = await seedListing(other, "E2E Tarama Ortaklık Ürünü");
  await seedSale(me, other, mine);   // ben satıcıyım, karşı taraf ortağım
  await seedSale(other, me, theirs); // ben ortağım, komisyon kazancım var
  await runSql(`insert into follows (follower_id, seller_id) values ('${me}', '${other}') on conflict do nothing;`); // takip şeridi
  const report: unknown[] = [];

  // SWEEP_VP=phone|desk → yalnız o görünüm (uygulama önizlemesinde masaüstü anlamsız ve yavaş).
  for (const vp of [{ name: "desk", width: 1440, height: 900, mobile: false }, { name: "phone", width: 390, height: 844, mobile: true }].filter((v) => !process.env.SWEEP_VP || v.name === process.env.SWEEP_VP)) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: process.env.SWEEP_TALL ? Number(process.env.SWEEP_TALL) : vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, locale: "tr-TR" });
    const session = await sessionJson(email);
    const key = `sb-${new URL(process.env.E2E_SUPABASE_URL || "https://akyzzdwbzgsnhdircuce.supabase.co").hostname.split(".")[0]}-auth-token`;
    await ctx.addInitScript(([k, v]) => { try { window.localStorage.setItem(k, v); } catch { /* yok */ } }, [key, session]);
    const page = await ctx.newPage();
    const errs: string[] = [];
    page.on("pageerror", (e) => errs.push("PAGEERROR " + e.message.slice(0, 160)));
    page.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 160)); });
    page.on("response", (r) => { if (r.status() >= 400 && /supabase\.co/.test(r.url())) errs.push(`${r.status()} ${r.url().replace(/^https:\/\/[^/]+/, "").slice(0, 140)}`); });
    for (const path of PAGES) {
      errs.length = 0;
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(4500);
      if (process.env.SWEEP_FULL === "1") await page.getByText("Tümünü Reddet", { exact: true }).first().click({ timeout: 1500 }).catch(() => {});
      const metrics = await page.evaluate(() => {
        const de = document.documentElement, vw = de.clientWidth;
        const clipped: string[] = [];
        for (const el of Array.from(document.querySelectorAll("body *"))) {
          const r = el.getBoundingClientRect();
          if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > window.innerHeight * 2) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility === "hidden" || cs.opacity === "0") continue;
          if ((r.left < -1 || r.right > vw + 1) && cs.position !== "fixed" && !el.closest("[data-hscroll],[style*='overflow-x']")) {
            const t = (el.textContent || "").trim().slice(0, 30);
            if (t) clipped.push(`${el.tagName.toLowerCase()} L${Math.round(r.left)} R${Math.round(r.right)} "${t}"`);
          }
          if (clipped.length > 5) break;
        }
        return { overflow: de.scrollWidth - vw, clipped, h1: Array.from(document.querySelectorAll("h1")).map((h) => (h.textContent || "").trim().slice(0, 40)), url: location.pathname + location.search };
      });
      const file = `${vp.name}_${path.replace(/[/?=&]+/g, "_").replace(/^_/, "")}.png`;
      await page.screenshot({ path: `${OUT}/${file}`, fullPage: process.env.SWEEP_FULL === "1" });
      report.push({ vp: vp.name, path, file, ...metrics, errs: Array.from(new Set(errs)).slice(0, 5) });
    }
    if (!vp.mobile) {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(3000);
      await page.getByRole("button", { name: "Hesabım" }).first().click().catch(() => {});
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${OUT}/desk_account_menu.png` });
    }
    await ctx.close();
  }
  fs.writeFileSync(`${OUT}/sweep.json`, JSON.stringify(report, null, 1));
});
