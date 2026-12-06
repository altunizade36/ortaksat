import { expect, test } from "@playwright/test";
import * as fs from "fs";
import { createConfirmedUser, runSql, seedListing, uniqueEmail } from "./helpers/supabase-admin";

/** İlan geçmişi: fiyat + başlık değişikliği ziyaretçiye ilan sayfasında açılır listede görünür (yalnız test hesabı). */
const OUT = process.env.LH_OUT || "e2e-artifacts/listing-history";
test.setTimeout(300_000);

test("ilan geçmişi ziyaretçiye görünür", async ({ browser }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const seller = await createConfirmedUser(uniqueEmail("lhS"), "GucluSifre123!", "Selin Arslan");
  const listing = await seedListing(seller, "Geçmiş Testi Monitör");
  await runSql(`update listings set price = 2900 where id = '${listing}';`);
  await runSql(`update listings set stock_count = 4 where id = '${listing}';`);
  for (const vp of [{ name: "desk", width: 1366, height: 1600, mobile: false }, { name: "phone", width: 390, height: 1600, mobile: true }]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, locale: "tr-TR" });
    await ctx.addInitScript(() => { try { window.localStorage.setItem("ortaksat.cookieConsent.v1", JSON.stringify({ v: 1, analytics: false, marketing: false, at: new Date().toISOString() })); } catch { /* yok */ } });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`/listing/${listing}`, { waitUntil: "networkidle" });
    const toggle = page.getByText("İlan geçmişi").first();
    await toggle.scrollIntoViewIfNeeded();
    await toggle.click();
    await expect(page.getByText(/Fiyat .*3\.200.*2\.900/).first()).toBeVisible({ timeout: 15_000 });
    await page.getByText(/Fiyat .*3\.200.*2\.900/).first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/${vp.name}.png` });
    expect(errors).toEqual([]);
    await ctx.close();
  }
});
