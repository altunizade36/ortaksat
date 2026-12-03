import { test, expect, devices, type Page } from "@playwright/test";
import { createConfirmedUser, uniqueEmail, resetAuthRateLimits, runSql } from "./helpers/supabase-admin";

/**
 * MESAJLAŞMA GÜÇLENDİRME (2026-12-03): yanıtla · geri al · sessize al (sunucuda) · bildirim sil.
 * Telefon (dokunmatik, uzun bas) ve masaüstü (üzerine gel düğmeleri) ayrı ayrı denenir.
 */
const PW = "GucluSifre123!";
const one = async <T,>(sql: string): Promise<T | undefined> => (await runSql<T[]>(sql))[0];

async function login(page: Page, email: string) {
  await resetAuthRateLimits();
  await page.goto("/auth", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  await page.getByPlaceholder(/eposta|@/i).first().fill(email);
  await page.getByPlaceholder(/şifre/i).first().fill(PW);
  await page.getByRole("button", { name: "E-posta ile giriş yap" }).last().click();
  await page.waitForTimeout(5500);
}

async function seed(tag: string) {
  const sellerId = await createConfirmedUser(uniqueEmail(`${tag}seller`), PW, "E2E Yanit Satici");
  const buyerEmail = uniqueEmail(`${tag}buyer`);
  const buyerId = await createConfirmedUser(buyerEmail, PW, "E2E Yanit Alici");
  const l = await one<{ id: string }>(`insert into listings
    (id, owner_id, title, slug, location, description, category, price, commission_type, commission_value, status, stock_count, demo, partnership_mode)
    values (gen_random_uuid(), '${sellerId}', 'E2E YANIT URUNU', 'e2e-reply-' || substr(md5(random()::text),1,8), 'İstanbul',
            'Yanıtla ve geri al testi için yeterince uzun bir ürün açıklaması.', 'Cep Telefonu', 30000, 'rate', 10, 'active', 5, false, 'open')
    returning id`);
  const c = await one<{ id: string }>(`insert into conversations (id, listing_id, seller_id, buyer_id, participant_ids, status)
    values (gen_random_uuid(), '${l!.id}', '${sellerId}', '${buyerId}', array['${sellerId}','${buyerId}']::uuid[], 'open') returning id`);
  const m = await one<{ id: string }>(`insert into messages (id, conversation_id, listing_id, sender_id, receiver_id, body)
    values (gen_random_uuid(), '${c!.id}', '${l!.id}', '${sellerId}', '${buyerId}', 'Ürün hâlâ satışta, kargo ücretsiz.') returning id`);
  return { buyerEmail, buyerId, conversationId: c!.id, sellerMessageId: m!.id };
}

async function longPress(page: Page, text: string) {
  const el = page.getByText(text, { exact: true }).last();
  await el.scrollIntoViewIfNeeded();
  const box = (await el.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.waitForTimeout(600);
}

test("telefon: yanıtla, geri al, sessize al, bildirim sil", async ({ browser }) => {
  test.setTimeout(300_000);
  const s = await seed("rplm");
  const ctx = await browser.newContext({ viewport: devices["iPhone 13"].viewport, locale: "tr-TR", isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { try { localStorage.setItem("ortaksat.cookieConsent.v1", JSON.stringify({ v: 1, analytics: false, marketing: false, at: "t" })); } catch {} });
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept().catch(() => {}));
  await login(page, s.buyerEmail);
  await page.goto(`/chat/${s.conversationId}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Ürün hâlâ satışta, kargo ücretsiz.")).toBeVisible({ timeout: 30_000 });

  // Yanıtla
  await longPress(page, "Ürün hâlâ satışta, kargo ücretsiz.");
  await page.getByRole("button", { name: "Yanıtla" }).last().click();
  await expect(page.getByTestId("reply-bar")).toBeVisible();
  const box = page.getByTestId("message-composer").last();
  await box.fill("Harika, yarın alabilir miyim?");
  await page.getByRole("button", { name: "Gönder" }).last().click();
  await expect.poll(async () => (await one<{ r: string | null }>(`select reply_to_id::text as r from messages where conversation_id='${s.conversationId}' and sender_id='${s.buyerId}' order by created_at desc limit 1`))?.r, { timeout: 20_000 }).toBe(s.sellerMessageId);
  await expect(page.getByTestId("reply-bar")).toHaveCount(0);
  // Alıntıya dokun → orijinal mesaj vurgulanır
  await page.getByRole("button", { name: /^Yanıtlanan mesaj:/ }).last().click();
  await expect.poll(async () => page.evaluate((id) => getComputedStyle(document.getElementById(`msg-${id}`)!).backgroundColor, s.sellerMessageId), { timeout: 5_000 }).toBe("rgba(6, 69, 201, 0.12)");
  await page.screenshot({ path: "e2e-artifacts/messaging-upgrade/telefon-yanit.png" });

  // Geri al
  await longPress(page, "Harika, yarın alabilir miyim?");
  await page.getByRole("button", { name: "Geri al" }).last().click();
  await page.getByRole("button", { name: "Evet, herkesten geri al" }).last().click();
  await expect(page.getByText("Bu mesajı geri aldın")).toBeVisible({ timeout: 15_000 });
  const gone = await one<{ d: boolean; b: string }>(`select deleted_at is not null as d, body as b from messages where conversation_id='${s.conversationId}' and sender_id='${s.buyerId}' order by created_at desc limit 1`);
  expect(gone?.d).toBe(true);
  expect(gone?.b).toBe("");
  await page.screenshot({ path: "e2e-artifacts/messaging-upgrade/telefon-geri-al.png" });

  // Sessize al (sunucuda)
  await page.getByRole("button", { name: "Sohbet seçenekleri" }).first().click();
  await page.getByTestId("chat-mute").click();
  await expect.poll(async () => (await one<{ m: boolean }>(`select muted as m from conversation_prefs where user_id='${s.buyerId}' and conversation_id='${s.conversationId}'`))?.m, { timeout: 15_000 }).toBe(true);

  // Bildirim sil: satıcı mesajı alıcıya "Yeni mesaj" bildirimi yazdı (okunmuş olabilir).
  const before = Number((await one<{ n: number }>(`select count(*)::int n from notifications where user_id='${s.buyerId}'`))?.n ?? 0);
  expect(before).toBeGreaterThan(0);
  await page.goto("/notifications", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(5000);
  await page.getByTestId("notif-delete").first().click();
  await expect.poll(async () => Number((await one<{ n: number }>(`select count(*)::int n from notifications where user_id='${s.buyerId}'`))?.n ?? 0), { timeout: 15_000 }).toBe(before - 1);
  await ctx.close();
});

test("masaüstü: üzerine gel → yanıtla ve geri al, sabitle + sessiz", async ({ browser }) => {
  test.setTimeout(300_000);
  const s = await seed("rpld");
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, locale: "tr-TR" });
  await ctx.addInitScript(() => { try { localStorage.setItem("ortaksat.cookieConsent.v1", JSON.stringify({ v: 1, analytics: false, marketing: false, at: "t" })); } catch {} });
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept().catch(() => {}));
  await login(page, s.buyerEmail);
  await page.goto(`/messages?c=${s.conversationId}`, { waitUntil: "domcontentloaded" });
  const incoming = page.getByText("Ürün hâlâ satışta, kargo ücretsiz.", { exact: true }).last();
  await expect(incoming).toBeVisible({ timeout: 30_000 });
  await incoming.hover();
  await page.getByRole("button", { name: "Yanıtla" }).first().click();
  await expect(page.getByTestId("reply-bar")).toBeVisible();
  const box = page.getByTestId("message-composer").last();
  await box.fill("Masaüstünden yanıt");
  await box.press("Enter");
  await expect.poll(async () => (await one<{ r: string | null }>(`select reply_to_id::text as r from messages where conversation_id='${s.conversationId}' and sender_id='${s.buyerId}' order by created_at desc limit 1`))?.r, { timeout: 20_000 }).toBe(s.sellerMessageId);
  await page.waitForTimeout(1500);
  const mine = page.getByText("Masaüstünden yanıt", { exact: true }).last();
  await mine.hover();
  await page.getByRole("button", { name: "Geri al" }).first().click();
  await page.getByRole("button", { name: "Geri al" }).first().click(); // ikinci tık = onay
  await expect(page.getByText("Bu mesajı geri aldın")).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: "e2e-artifacts/messaging-upgrade/masaustu-geri-al.png" });

  await page.getByRole("button", { name: "Sohbet seçenekleri" }).first().click();
  await page.getByRole("button", { name: "Sohbeti sabitle" }).first().click();
  await page.getByTestId("chat-mute").click();
  await expect.poll(async () => { const r = await one<{ p: boolean; m: boolean }>(`select pinned as p, muted as m from conversation_prefs where user_id='${s.buyerId}' and conversation_id='${s.conversationId}'`); return r ? `${r.p}/${r.m}` : ""; }, { timeout: 15_000 }).toBe("true/true");
  await page.screenshot({ path: "e2e-artifacts/messaging-upgrade/masaustu-sabit-sessiz.png" });
  await ctx.close();
});

test("masaüstü: tıklanır bağlantı, okunmamış ayracı, kalıcı taslak, PDF eki, son görülme", async ({ browser }) => {
  test.setTimeout(300_000);
  const s = await seed("rplx");
  await runSql(`insert into messages (id, conversation_id, listing_id, sender_id, receiver_id, body)
    select gen_random_uuid(), conversation_id, listing_id, sender_id, receiver_id, 'Detaylar: https://www.ortaksat.com/nasil-calisir ya da 0532 111 22 33' from messages where id='${s.sellerMessageId}'`);
  await runSql(`update profiles set last_seen_at = now() where id = (select sender_id from messages where id='${s.sellerMessageId}')`);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, locale: "tr-TR" });
  await ctx.addInitScript(() => { try { localStorage.setItem("ortaksat.cookieConsent.v1", JSON.stringify({ v: 1, analytics: false, marketing: false, at: "t" })); } catch {} });
  const page = await ctx.newPage();
  await login(page, s.buyerEmail);
  await page.goto(`/messages?c=${s.conversationId}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Ürün hâlâ satışta, kargo ücretsiz.", { exact: true }).last()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("unread-divider")).toBeVisible();
  await expect(page.getByRole("link", { name: "https://www.ortaksat.com/nasil-calisir" })).toBeVisible();
  await expect(page.getByRole("link", { name: "0532 111 22 33" })).toBeVisible();
  await expect(page.getByText(/Çevrimiçi/).first()).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: "e2e-artifacts/messaging-upgrade/masaustu-baglanti-ayrac.png" });

  // Kalıcı taslak: yaz → başka sayfa → geri dön.
  const box = page.getByTestId("message-composer").last();
  await box.fill("Yarım kalan taslak");
  await page.waitForTimeout(800);
  await page.goto("/notifications", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  await page.goto(`/messages?c=${s.conversationId}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("message-composer").last()).toHaveValue("Yarım kalan taslak", { timeout: 30_000 });

  // PDF eki
  await page.getByTestId("message-composer").last().fill("");
  await page.getByTestId("chat-attach").click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("attach-document").click();
  await (await chooser).setFiles("e2e/fixtures/fatura.pdf");
  await expect.poll(async () => (await one<{ u: string | null }>(`select attachment_url as u from messages where conversation_id='${s.conversationId}' and sender_id='${s.buyerId}' and attachment_type='file' limit 1`))?.u ?? "", { timeout: 40_000 }).toContain("/message-files/");
  await page.screenshot({ path: "e2e-artifacts/messaging-upgrade/masaustu-pdf.png" });
  await ctx.close();
});

test("telefon: mesajı düzenle + tepki ver", async ({ browser }) => {
  test.setTimeout(300_000);
  const s = await seed("edtm");
  const ctx = await browser.newContext({ viewport: devices["iPhone 13"].viewport, locale: "tr-TR", isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { try { localStorage.setItem("ortaksat.cookieConsent.v1", JSON.stringify({ v: 1, analytics: false, marketing: false, at: "t" })); } catch {} });
  const page = await ctx.newPage();
  await login(page, s.buyerEmail);
  await page.goto(`/chat/${s.conversationId}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Ürün hâlâ satışta, kargo ücretsiz.")).toBeVisible({ timeout: 30_000 });

  // Gelen mesaja tepki
  await longPress(page, "Ürün hâlâ satışta, kargo ücretsiz.");
  await page.getByRole("button", { name: "Tepki ver 👍" }).last().click();
  await expect.poll(async () => (await one<{ e: string }>(`select emoji as e from message_reactions where message_id='${s.sellerMessageId}' and user_id='${s.buyerId}'`))?.e, { timeout: 15_000 }).toBe("👍");
  await expect(page.getByTestId("reaction-chips").first()).toBeVisible();

  // Kendi mesajını gönder → düzenle
  const box = page.getByTestId("message-composer").last();
  await box.fill("Yarın 10 da gelirim");
  await page.getByRole("button", { name: "Gönder" }).last().click();
  await expect(page.getByText("Yarın 10 da gelirim", { exact: true })).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(2500);
  await longPress(page, "Yarın 10 da gelirim");
  await page.getByRole("button", { name: "Düzenle" }).last().click();
  await expect(page.getByTestId("edit-bar")).toBeVisible();
  await box.fill("Yarın 11'de gelirim");
  await page.getByRole("button", { name: "Gönder" }).last().click();
  await expect.poll(async () => { const r = await one<{ b: string; e: boolean; n: number }>(`select body as b, edited_at is not null as e, (select count(*)::int from messages where conversation_id='${s.conversationId}' and sender_id='${s.buyerId}') as n from messages where conversation_id='${s.conversationId}' and sender_id='${s.buyerId}' order by created_at desc limit 1`); return r ? `${r.b}|${r.e}|${r.n}` : ""; }, { timeout: 15_000 }).toBe("Yarın 11'de gelirim|true|1");
  await expect(page.getByText("düzenlendi").first()).toBeVisible();
  await expect(page.getByTestId("edit-bar")).toHaveCount(0);
  await page.screenshot({ path: "e2e-artifacts/messaging-upgrade/telefon-duzenle-tepki.png" });
  await ctx.close();
});

test("masaüstü: üzerine gel → tepki + düzenle; favoride fiyat alarmı", async ({ browser }) => {
  test.setTimeout(300_000);
  const s = await seed("edtd");
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, locale: "tr-TR" });
  await ctx.addInitScript(() => { try { localStorage.setItem("ortaksat.cookieConsent.v1", JSON.stringify({ v: 1, analytics: false, marketing: false, at: "t" })); } catch {} });
  const page = await ctx.newPage();
  await login(page, s.buyerEmail);
  await page.goto(`/messages?c=${s.conversationId}`, { waitUntil: "domcontentloaded" });
  const incoming = page.getByText("Ürün hâlâ satışta, kargo ücretsiz.", { exact: true }).last();
  await expect(incoming).toBeVisible({ timeout: 30_000 });
  await incoming.hover();
  await page.getByRole("button", { name: "Tepki ver", exact: true }).first().click();
  await page.getByRole("button", { name: "Tepki ver ❤️" }).first().click();
  await expect.poll(async () => (await one<{ e: string }>(`select emoji as e from message_reactions where message_id='${s.sellerMessageId}' and user_id='${s.buyerId}'`))?.e, { timeout: 15_000 }).toBe("❤️");
  // Çipe dokununca tepki kalkar
  await page.getByTestId("reaction-chips").first().getByRole("button").first().click();
  await expect.poll(async () => (await one<{ n: number }>(`select count(*)::int as n from message_reactions where message_id='${s.sellerMessageId}'`))?.n, { timeout: 15_000 }).toBe(0);

  const box = page.getByTestId("message-composer").last();
  await box.fill("Masaüstü ilk hali");
  await box.press("Enter");
  await page.waitForTimeout(2500);
  const mine = page.getByText("Masaüstü ilk hali", { exact: true }).last();
  await mine.hover();
  await page.getByRole("button", { name: "Düzenle" }).first().click();
  await expect(page.getByTestId("edit-bar")).toBeVisible();
  await box.fill("Masaüstü düzeltilmiş");
  await box.press("Enter");
  await expect(page.getByText("Masaüstü düzeltilmiş", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("düzenlendi").first()).toBeVisible();
  await page.screenshot({ path: "e2e-artifacts/messaging-upgrade/masaustu-duzenle-tepki.png" });

  // Favoride ilan başına fiyat alarmı (sunucu tercihi notify_price_drop_skip:<id>)
  const lid = (await one<{ id: string }>(`select listing_id::text as id from conversations where id='${s.conversationId}'`))!.id;
  await runSql(`insert into favorites (user_id, listing_id) values ('${s.buyerId}', '${lid}') on conflict do nothing`);
  await page.goto("/favorites", { waitUntil: "domcontentloaded" });
  const bell = page.getByTestId("fav-price-alert").first();
  await expect(bell).toBeVisible({ timeout: 30_000 });
  await bell.click();
  await expect.poll(async () => (await one<{ v: string | null }>(`select preferences->>'notify_price_drop_skip:${lid}' as v from profiles where id='${s.buyerId}'`))?.v, { timeout: 15_000 }).toBe("true");
  await bell.click();
  await expect.poll(async () => (await one<{ v: string | null }>(`select preferences->>'notify_price_drop_skip:${lid}' as v from profiles where id='${s.buyerId}'`))?.v, { timeout: 15_000 }).toBe("false");
  await ctx.close();
});

test("her emoji ile tepki: telefonda klavyeden, masaüstünde tam seçiciden; yazı tepki olamaz", async ({ browser }) => {
  test.setTimeout(300_000);
  const s = await seed("emoj");
  const emojiOf = async () => (await one<{ e: string }>(`select emoji as e from message_reactions where message_id='${s.sellerMessageId}' and user_id='${s.buyerId}'`))?.e;

  // Telefon: uzun bas → + → klavyeden yaz
  const ctx = await browser.newContext({ viewport: devices["iPhone 13"].viewport, locale: "tr-TR", isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { try { localStorage.setItem("ortaksat.cookieConsent.v1", JSON.stringify({ v: 1, analytics: false, marketing: false, at: "t" })); } catch {} });
  const page = await ctx.newPage();
  await login(page, s.buyerEmail);
  await page.goto(`/chat/${s.conversationId}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Ürün hâlâ satışta, kargo ücretsiz.")).toBeVisible({ timeout: 30_000 });
  await longPress(page, "Ürün hâlâ satışta, kargo ücretsiz.");
  await page.getByTestId("reaction-more").last().click();
  await expect(page.getByTestId("emoji-picker")).toBeVisible();
  await page.getByTestId("emoji-type-input").fill("merhaba");
  await expect(page.getByText("Yalnız emoji seçilebilir; harf ve yazı tepki olamaz.")).toBeVisible();
  await page.getByTestId("emoji-type-input").fill("👍🏽");
  await expect.poll(emojiOf, { timeout: 15_000 }).toBe("👍🏽");
  await expect(page.getByTestId("reaction-chips").getByText("👍🏽")).toBeVisible();
  await page.screenshot({ path: "e2e-artifacts/messaging-upgrade/telefon-ozel-emoji.png" });
  await ctx.close();

  // Masaüstü: üzerine gel → tepki → + → kategori → bayrak; yazı kutusuna emoji
  const dctx = await browser.newContext({ viewport: { width: 1366, height: 860 }, locale: "tr-TR" });
  await dctx.addInitScript(() => { try { localStorage.setItem("ortaksat.cookieConsent.v1", JSON.stringify({ v: 1, analytics: false, marketing: false, at: "t" })); } catch {} });
  const d = await dctx.newPage();
  await login(d, s.buyerEmail);
  await d.goto(`/messages?c=${s.conversationId}`, { waitUntil: "domcontentloaded" });
  const incoming = d.getByText("Ürün hâlâ satışta, kargo ücretsiz.", { exact: true }).last();
  await expect(incoming).toBeVisible({ timeout: 30_000 });
  await incoming.hover();
  await d.getByRole("button", { name: "Tepki ver", exact: true }).first().click();
  // Özel seçilen emoji hızlı satırda görünür
  await expect(d.getByRole("button", { name: "Tepki ver 👍🏽" }).first()).toBeVisible();
  await d.getByTestId("reaction-more").first().click();
  await d.getByRole("tab", { name: "Kalpler" }).click();
  await d.getByRole("button", { name: "Emoji ❤️‍🔥" }).click();
  await expect.poll(emojiOf, { timeout: 15_000 }).toBe("❤️‍🔥");
  await expect(d.getByTestId("emoji-picker")).toHaveCount(0);
  await d.getByTestId("chat-emoji").click();
  await d.getByRole("tab", { name: "Yüzler" }).click();
  await d.getByRole("button", { name: "Emoji 😀" }).click();
  await d.getByRole("button", { name: "Emoji 😍" }).click();
  await d.getByRole("button", { name: "Kapat" }).last().click();
  await expect(d.getByTestId("message-composer").last()).toHaveValue("😀😍");
  await d.screenshot({ path: "e2e-artifacts/messaging-upgrade/masaustu-ozel-emoji.png" });
  await dctx.close();
});
