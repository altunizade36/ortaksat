import { expect, test, type Browser } from "@playwright/test";
import * as fs from "fs";
import { createConfirmedUser, resetAuthRateLimits, runSql, seedListing, uniqueEmail } from "./helpers/supabase-admin";

/** Ortaklık süresi: satıcı Koşullar sekmesinde süreyi görür/uzatır; ortak kartında "X gün kaldı" etiketi (yalnız test hesapları). */
const PW = "GucluSifre123!";
const OUT = process.env.PD_OUT || "e2e-artifacts/partnership-duration";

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

test("ortaklık süresi kartı ve etiketi", async ({ browser }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const sellerEmail = uniqueEmail("pdS"), partnerEmail = uniqueEmail("pdP");
  const seller = await createConfirmedUser(sellerEmail, PW, "Selin Arslan");
  const partner = await createConfirmedUser(partnerEmail, PW, "Burak Tan");
  const listing = await seedListing(seller, "Süre Testi Bisiklet");
  const [{ id: pid }] = await runSql<Array<{ id: string }>>(`insert into partnerships (id, listing_id, partner_id, ref_code, status) values (gen_random_uuid(), '${listing}', '${partner}', 'PD-'||substr(md5(random()::text),1,6), 'active') returning id;`);
  await runSql(`select set_config('app.trusted_end', '1', false); update partnerships set ends_at = now() + interval '5 days' where id = '${pid}';`);

  for (const vp of [{ name: "desk", width: 1366, height: 1100, mobile: false }, { name: "phone", width: 390, height: 1100, mobile: true }]) {
    const errors: string[] = [];
    const sctx = await ctxFor(browser, sellerEmail, vp);
    const sp = await sctx.newPage();
    sp.on("pageerror", (e) => errors.push(e.message));
    await sp.goto(`/partnership/${pid}`, { waitUntil: "networkidle" });
    await sp.getByText("Ortaklık Koşulları", { exact: true }).first().click();
    await expect(sp.getByText(/gün kaldı/).first()).toBeVisible({ timeout: 15_000 });
    await sp.screenshot({ path: `${OUT}/${vp.name}-seller-terms.png`, fullPage: true });
    await sctx.close();

    const pctx = await ctxFor(browser, partnerEmail, vp);
    const pp = await pctx.newPage();
    pp.on("pageerror", (e) => errors.push(e.message));
    await pp.goto("/partner?tab=active", { waitUntil: "networkidle" });
    await expect(pp.getByText(/gün kaldı/).first()).toBeVisible({ timeout: 15_000 });
    await pp.screenshot({ path: `${OUT}/${vp.name}-partner-list.png` });
    await pctx.close();
    expect(errors).toEqual([]);
  }
});
