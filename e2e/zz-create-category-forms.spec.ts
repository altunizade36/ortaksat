import { test, expect, type Page } from "@playwright/test";
import { createConfirmedUser, uniqueEmail, resetAuthRateLimits } from "./helpers/supabase-admin";

/**
 * İLAN VER — kategoriye özgü form alanları açılıyor mu? (2026-12-02 Vasıta özel formları + motor seviyesi)
 * Kategori aramasından seçilen yolun formu, o kategoriye özel alanları göstermeli.
 */
const PW = "GucluSifre123!";
const SUPA = process.env.E2E_SUPABASE_URL || "https://akyzzdwbzgsnhdircuce.supabase.co";

async function signIn(page: Page, email: string) {
  await resetAuthRateLimits();
  const res = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { apikey: process.env.E2E_SUPABASE_ANON || "", "Content-Type": "application/json" },
    body: JSON.stringify({ email: email.toLowerCase(), password: PW }),
  });
  const session = JSON.stringify(await res.json());
  const key = `sb-${new URL(SUPA).hostname.split(".")[0]}-auth-token`;
  await page.context().addInitScript(([k, v]) => { try { window.localStorage.setItem(k, v); } catch { /* yok */ } }, [key, session]);
}

async function pickCategory(page: Page, query: string, resultText: RegExp) {
  await page.goto("/create", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3500);
  await page.getByText("Tümünü Reddet", { exact: true }).first().click({ timeout: 1500 }).catch(() => {});
  const search = page.getByTestId("listing-category-search");
  await search.fill(query);
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: resultText }).first().click();
  await page.waitForTimeout(1200);
}

test.setTimeout(240_000);

test("İlan Ver: elektrikli araç, karavan ve motor seviyesi alanları açılır", async ({ page }) => {
  const email = uniqueEmail("catforms");
  await createConfirmedUser(email, PW, "Form Deneme");
  await signIn(page, email);

  await pickCategory(page, "elektrikli otomobil", /Elektrikli Otomobil/);
  await expect(page.getByText("Menzil (WLTP)").first()).toBeVisible();
  await expect(page.getByText("Batarya sağlığı (SoH)").first()).toBeVisible();

  await pickCategory(page, "hobby", /Hobby/); // Karavan › Çekme Karavan › Hobby (marka seviyesi yaprak)
  await expect(page.getByText("Karavan tipi").first()).toBeVisible();
  await expect(page.getByText("Yatak kapasitesi (kişi)").first()).toBeVisible();

  await pickCategory(page, "clio 1.5 dci", /1\.5 dCi/);
  await expect(page.getByTestId("listing-category-path")).toContainText("Clio");
  await expect(page.getByTestId("listing-category-path")).toContainText("1.5 dCi");
});
