import { test, expect } from "@playwright/test";

/**
 * Mobil explore parite: mobil filtre panelinde artık il/ilçe (LocationSelector),
 * stok durumu ve onaylı-satıcı filtreleri var (önceden yalnız masaüstü toolbar'da).
 * Masaüstü feed'i etkilenmemeli (kontroller mobil-özel gate'li).
 */

test("Mobil explore filtre paneli: il/ilçe + stok + onaylı satıcı görünür", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/explore", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(4500);
  // "Filtre" butonuna dokun → sekmeli panel açılır (Fiyat / Konum / Komisyon / Satıcı / Diğer).
  await page.getByRole("button", { name: /Filtre/i }).first().click({ timeout: 8000 });
  await page.getByTestId("compact-filter-panel").waitFor({ timeout: 8000 });
  const panelText = async (tab: string) => { await page.getByTestId(`filter-tab-${tab}`).click(); await page.waitForTimeout(400); return page.getByTestId("compact-filter-panel").innerText(); };
  expect(await panelText("location"), "il/ilçe konum filtresi görünmeli").toContain("Konum (İl / İlçe)");
  expect(await panelText("other"), "stok durumu filtresi görünmeli").toContain("Stok Durumu");
  expect(await panelText("seller"), "onaylı satıcı filtresi görünmeli").toContain("Sadece onaylı satıcılar");
  await page.screenshot({ path: "e2e-artifacts/mobile-filters.png" });
});

test("Masaüstü explore feed regresyonsuz (mobil filtreler masaüstünü etkilemez)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/explore", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(6000);
  const n = await page.getByText(/₺\s?\d/).count();
  console.log("DESK cards=", n);
  expect(n, "masaüstü keşfet kartları render etmeli").toBeGreaterThan(0);
});
