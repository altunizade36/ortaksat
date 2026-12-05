import { expect, test, type Browser } from "@playwright/test";
import * as fs from "fs";
import { createConfirmedUser, resetAuthRateLimits, runSql, seedListing, uniqueEmail } from "./helpers/supabase-admin";

/**
 * FAVORİLER MERKEZİ + HESAP MENÜSÜ: favorisi, koleksiyonu, fiyatı düşen ilanı, kayıtlı araması ve
 * takip ettiği satıcısı olan bir hesapla /favorites, /following, kayıtlı aramalar ve hesap menülerini
 * masaüstü (1440) + telefon (390) genişliğinde dener; toplu seçim → kaldır akışını uçtan uca sınar.
 * Ekran görüntüleri FAV_OUT klasörüne. Çalıştır: E2E_BASE_URL=http://localhost:8081 npx playwright test zz-favorites-hub
 */
const PW = "GucluSifre123!";
const OUT = process.env.FAV_OUT || "e2e-artifacts/favorites-hub";

async function session(email: string): Promise<string> {
  await resetAuthRateLimits();
  const url = process.env.E2E_SUPABASE_URL || "https://akyzzdwbzgsnhdircuce.supabase.co";
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: process.env.E2E_SUPABASE_ANON || "", "Content-Type": "application/json" }, body: JSON.stringify({ email: email.toLowerCase(), password: PW }) });
  if (!res.ok) throw new Error("giriş başarısız " + res.status);
  return JSON.stringify(await res.json());
}

async function context(browser: Browser, email: string, vp: { width: number; height: number; mobile: boolean }) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, locale: "tr-TR" });
  const key = `sb-${new URL(process.env.E2E_SUPABASE_URL || "https://akyzzdwbzgsnhdircuce.supabase.co").hostname.split(".")[0]}-auth-token`;
  const s = await session(email);
  await ctx.addInitScript(([k, v]) => { try { window.localStorage.setItem(k, v); window.localStorage.setItem("ortaksat.cookieConsent.v1", JSON.stringify({ v: 1, analytics: false, marketing: false, at: new Date().toISOString() })); } catch { /* yok */ } }, [key, s]);
  return ctx;
}

test.setTimeout(600_000);

test("favoriler merkezi: sekmeler, toplu seçim, koleksiyon, takip, kayıtlı arama, hesap menüsü", async ({ browser }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const email = uniqueEmail("favhub");
  const me = await createConfirmedUser(email, PW, "Favori Deneme");
  const seller = await createConfirmedUser(uniqueEmail("favhubs"), PW, "Takip Satıcı");
  const ids: string[] = [];
  for (const t of ["E2E Fav Telefon", "E2E Fav Bisiklet", "E2E Fav Masa", "E2E Fav Kamera"]) ids.push(await seedListing(seller, t));
  // İlk ilan fiyatı düşmüş görünsün (kaydedilen 4000 > şimdiki 3200); ikisi koleksiyonda.
  await runSql(`insert into favorites (user_id, listing_id, saved_price, collection) values
    ('${me}','${ids[0]}',4000,'🎯 Fırsatlar'),('${me}','${ids[1]}',3200,'🎯 Fırsatlar'),('${me}','${ids[2]}',3200,null),('${me}','${ids[3]}',3200,null) on conflict do nothing;`);
  await runSql(`insert into follows (follower_id, seller_id) values ('${me}','${seller}') on conflict do nothing;`);
  await runSql(`insert into saved_searches (id, user_id, q, filters) values (gen_random_uuid(), '${me}', 'iphone 13', '{"cat":"Elektronik>Cep Telefonu","city":"İstanbul"}'::jsonb);`);

  const problems: string[] = [];
  for (const vp of [{ name: "desk", width: 1440, height: 900, mobile: false }, { name: "phone", width: 390, height: 844, mobile: true }]) {
    const ctx = await context(browser, email, vp);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => problems.push(`${vp.name} PAGEERROR ${e.message.slice(0, 160)}`));
    const overflow = async (label: string) => {
      const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (o > 12) problems.push(`${vp.name} ${label}: yatay taşma ${o}px`);
    };

    await page.goto("/favorites", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("favorites-hub-tabs")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(vp.name === "desk" ? "E2E Fav Kamera" : "E2E Fav Masa").first()).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: `${OUT}/${vp.name}-favorites.png`, fullPage: true });
    await overflow("favorites");

    // Fiyatı düşenler sekmesi yalnız ilk ilanı gösterir.
    await page.getByText(/^Fiyatı düşenler/).first().click();
    await expect(page.getByText("E2E Fav Telefon").first()).toBeVisible();
    await expect(page.getByText("E2E Fav Masa")).toHaveCount(0);
    await page.getByText(/^Tümü/).first().click();

    // Koleksiyon filtresi + düzenle düğmesi.
    await page.getByText(/^🎯 Fırsatlar \(2\)/).first().click();
    await expect(page.getByTestId("fav-collection-edit")).toBeVisible();
    await expect(page.getByText("E2E Fav Masa")).toHaveCount(0);
    await page.screenshot({ path: `${OUT}/${vp.name}-favorites-collection.png`, fullPage: true });
    await page.getByText(/^🎯 Fırsatlar \(2\)/).first().click();

    // Toplu seçim: masaüstünde Kamera'yı kaldır (telefonda yalnız seçim çubuğunu sına).
    await page.getByTestId("fav-select-toggle").click();
    await expect(page.getByTestId("fav-selection-bar")).toBeVisible();
    const cards = page.getByTestId("fav-select-card");
    await expect(cards.first()).toBeVisible();
    await page.screenshot({ path: `${OUT}/${vp.name}-favorites-select.png`, fullPage: true });
    if (vp.name === "desk") {
      await page.getByRole("checkbox", { name: /E2E Fav Kamera/ }).click();
      await page.getByTestId("fav-remove-selected").click();
      await page.getByRole("button", { name: "Kaldır", exact: true }).last().click();
      await expect(page.getByText("E2E Fav Kamera")).toHaveCount(0, { timeout: 15_000 });
    } else {
      await page.getByTestId("fav-select-all").click();
      await expect(page.getByText(/3 ilan seçildi/)).toBeVisible();
      await page.getByTestId("fav-select-toggle").click();
    }

    // Favori satıcılar sekmesi.
    await page.getByTestId("favorites-hub-sellers").click();
    await expect(page).toHaveURL(/following|takip/);
    await expect(page.getByText("Takip Satıcı").first()).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("following-filter-seller").first().click();
    await page.screenshot({ path: `${OUT}/${vp.name}-following.png`, fullPage: true });
    await overflow("following");

    // Favori aramalar sekmesi.
    await page.getByTestId("favorites-hub-searches").click();
    await expect(page).toHaveURL(/saved-searches|kayitli|kaydedilen/);
    await expect(page.getByText("iphone 13").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Cep Telefonu · İstanbul/).first()).toBeVisible();
    await page.screenshot({ path: `${OUT}/${vp.name}-saved-searches.png`, fullPage: true });
    await overflow("saved-searches");

    // Hesap menüsü: masaüstünde açılır menü, telefonda /menu.
    if (vp.name === "desk") {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Hesabım" }).first().click({ timeout: 60_000 });
      await expect(page.getByText("Favori Aramalarım").first()).toBeVisible();
      await page.screenshot({ path: `${OUT}/${vp.name}-account-menu.png` });
    } else {
      await page.goto("/menu", { waitUntil: "domcontentloaded" });
      await expect(page.getByText("Favori aramalarım").first()).toBeVisible({ timeout: 60_000 });
      await page.getByRole("button", { name: "Ayarlar ve hesap" }).click();
      await page.screenshot({ path: `${OUT}/${vp.name}-account-menu.png`, fullPage: true });
      await overflow("menu");
    }
    await ctx.close();
  }
  fs.writeFileSync(`${OUT}/problems.json`, JSON.stringify(problems, null, 2));
  expect(problems).toEqual([]);
});
