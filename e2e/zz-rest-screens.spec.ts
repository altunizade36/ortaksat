import { test, type Browser } from "@playwright/test";
import * as fs from "fs";
import { createConfirmedUser, resetAuthRateLimits, runSql, uniqueEmail } from "./helpers/supabase-admin";

/**
 * HESABIM SON GRUP görsel turu: Bildirimler, Kurumsal Bilgiler, Davet Et.
 * Çalıştır: E2E_BASE_URL=http://localhost:8081 SET_OUT=... npx playwright test zz-settings-screens
 * Uygulama görünümü: E2E_BASE_URL=http://localhost:8090 (EXPO_PUBLIC_MOBILE_PREVIEW=1) SET_VP=phone
 * SET_SHOTS=ad-öneki filtresi, SET_H_DESK / SET_H_PHONE görünüm yüksekliği.
 */
const PW = "GucluSifre123!";
const OUT = process.env.REST_OUT || "e2e-artifacts/rest-screens";
const ONLY = process.env.REST_VP;

async function ctxFor(browser: Browser, email: string, vp: { width: number; height: number; mobile: boolean }) {
  await resetAuthRateLimits();
  const url = process.env.E2E_SUPABASE_URL || "https://akyzzdwbzgsnhdircuce.supabase.co";
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: process.env.E2E_SUPABASE_ANON || "", "Content-Type": "application/json" }, body: JSON.stringify({ email: email.toLowerCase(), password: PW }) });
  const s = JSON.stringify(await res.json());
  const key = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, locale: "tr-TR" });
  await ctx.addInitScript(([k, v]) => {
    try {
      window.localStorage.setItem(k, v);
      window.localStorage.setItem("ortaksat.cookieConsent.v1", JSON.stringify({ v: 1, analytics: false, marketing: false, at: new Date().toISOString() }));
    } catch { /* yok */ }
  }, [key, s]);
  return ctx;
}

test.setTimeout(900_000);

test("bildirimler, kurumsal, davet görsel tur", async ({ browser }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const email = uniqueEmail("restU");
  const me = await createConfirmedUser(email, PW, "Deniz Kaya");
  if (process.env.REST_FULL) {
    await runSql(`insert into notifications (user_id, type, title, body, read, created_at) values
      ('${me}', 'message', 'Yeni mesaj', 'Mert Yıldız: PS5 hâlâ satılık mı?', false, now() - interval '12 minutes'),
      ('${me}', 'application', 'Ortaklık başvurusu', 'Ayşe Demir “Nintendo Switch OLED” ilanına ortak olmak istiyor.', false, now() - interval '3 hours'),
      ('${me}', 'sale', 'Satış kaydedildi', 'Ortak bağlantınızdan bir satış geldi. Komisyon: ₺1.750', true, now() - interval '1 day'),
      ('${me}', 'review', 'Yeni değerlendirme', 'Mert Yıldız sizi 5 yıldızla değerlendirdi.', true, now() - interval '3 days'),
      ('${me}', 'price_drop', 'Fiyat düştü', 'Takip ettiğiniz “iPhone 15 128 GB” ilanının fiyatı ₺42.000 oldu.', true, now() - interval '9 days')`);
  }
  const vps = [
    { name: "desk", width: 1440, height: Number(process.env.REST_H_DESK || 1300), mobile: false },
    { name: "phone", width: 390, height: Number(process.env.REST_H_PHONE || 1400), mobile: true }
  ].filter((v) => !ONLY || v.name === ONLY);
  const shots: Array<[string, string]> = [
    ["/notifications", "30-bildirimler"],
    ["/kurumsal-bilgiler", "31-kurumsal"],
    ["/davet", "32-davet"]
  ];
  const only = (process.env.REST_SHOTS || "").split(",").filter(Boolean);
  for (const vp of vps) {
    for (const [path, name] of shots.filter(([, n]) => !only.length || only.some((o) => n.startsWith(o)))) {
      const ctx = await ctxFor(browser, email, vp);
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(9000);
      if (/Requiring unknown module/.test(await page.locator("body").innerText().catch(() => ""))) { await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForTimeout(9000); }
      await page.screenshot({ path: `${OUT}/${vp.name}-${name}${process.env.REST_FULL ? "-dolu" : ""}.png`, fullPage: true });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      fs.writeFileSync(`${OUT}/${vp.name}-${name}.txt`, `url=${page.url()}\noverflow=${overflow}\nerrors=${errors.join(" | ")}\n\n` + (await page.locator("body").innerText()).slice(0, 5000));
      await ctx.close();
    }
  }
});
