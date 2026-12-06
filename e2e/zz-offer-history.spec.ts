import { expect, test, type Browser } from "@playwright/test";
import * as fs from "fs";
import { createConfirmedUser, resetAuthRateLimits, runSql, seedListing, uniqueEmail } from "./helpers/supabase-admin";

/** Pazarlık geçmişi: teklif → karşı teklif → kabul adımları Tekliflerim'de açılır listede görünür (yalnız test hesapları). */
const PW = "GucluSifre123!";
const OUT = process.env.OH_OUT || "e2e-artifacts/offer-history";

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

test.setTimeout(300_000);

test("pazarlık geçmişi adımları görünür", async ({ browser }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const sellerEmail = uniqueEmail("ohS"), buyerEmail = uniqueEmail("ohB");
  const seller = await createConfirmedUser(sellerEmail, PW, "Selin Arslan");
  const buyer = await createConfirmedUser(buyerEmail, PW, "Burak Tan");
  const listing = await seedListing(seller, "Pazarlık Testi Kulaklık");
  const [{ id: offer }] = await runSql<Array<{ id: string }>>(`insert into offers (listing_id, buyer_id, seller_id, amount, note) values ('${listing}', '${buyer}', '${seller}', 2500, 'Kargo dahil olur mu?') returning id;`);
  await runSql(`update offers set status = 'countered', counter_amount = 2900, responded_at = now() where id = '${offer}';`);
  await runSql(`update offers set status = 'accepted', amount = 2900, responded_at = now() where id = '${offer}';`);
  const steps = await runSql<Array<{ kind: string; amount: string }>>(`select kind, amount::text from offer_events where offer_id = '${offer}' order by id;`);
  expect(steps.map((s) => s.kind)).toEqual(["offer", "counter", "accepted"]);

  for (const vp of [{ name: "desk", width: 1366, height: 1000, mobile: false }, { name: "phone", width: 390, height: 1000, mobile: true }]) {
    const ctx = await ctxFor(browser, buyerEmail, vp);
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/offers", { waitUntil: "networkidle" });
    await page.getByText("Pazarlık geçmişi").first().click();
    await expect(page.getByText("Teklif verdin").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Satıcı karşı teklif verdi").first()).toBeVisible();
    await expect(page.getByText("Kabul ettin").first()).toBeVisible();
    await page.screenshot({ path: `${OUT}/${vp.name}.png` });
    expect(errors).toEqual([]);
    await ctx.close();
  }
});
