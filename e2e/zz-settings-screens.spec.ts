import { test, type Browser } from "@playwright/test";
import * as fs from "fs";
import { createConfirmedUser, resetAuthRateLimits, runSql, uniqueEmail, E2E_LISTING_TAG } from "./helpers/supabase-admin";

/**
 * AYARLAR & DESTEK EKRANLARI görsel turu (Hesabım üçüncü grup): Hesap Ayarları, Profili Düzenle, Hesap Güvenliği,
 * Bildirim Ayarları, Güven Merkezi, Engellenenler, Destek Taleplerim, Şikâyetlerim, Yasal & Destek.
 * Çalıştır: E2E_BASE_URL=http://localhost:8081 SET_OUT=... npx playwright test zz-settings-screens
 * Uygulama görünümü: E2E_BASE_URL=http://localhost:8090 (EXPO_PUBLIC_MOBILE_PREVIEW=1) SET_VP=phone
 * SET_SHOTS=ad-öneki filtresi, SET_H_DESK / SET_H_PHONE görünüm yüksekliği.
 */
const PW = "GucluSifre123!";
const OUT = process.env.SET_OUT || "e2e-artifacts/settings-screens";
const ONLY = process.env.SET_VP;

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

test("ayarlar & destek ekranları görsel tur", async ({ browser }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const email = uniqueEmail("setU"), otherEmail = uniqueEmail("setO");
  const me = await createConfirmedUser(email, PW, "Deniz Kaya");
  const other = await createConfirmedUser(otherEmail, PW, "Mert Yıldız");
  await runSql(`update profiles set bio='İkinci el elektronik ve oyun konsolları. Kadıköy içi elden teslim.', city='İstanbul' where id='${me}'`);
  await runSql(`insert into blocked_users (blocker_id, blocked_id, reason) values ('${me}', '${other}', 'Israrlı mesaj')`);
  // Destek tablosu koruması (private.mobile_support_guard) oturum ister → ekleme kullanıcının kimliğiyle yapılır.
  await runSql(`select set_config('request.jwt.claims', json_build_object('sub','${me}','role','authenticated')::text, true), set_config('request.jwt.claim.sub', '${me}', true); insert into support_tickets (user_id, subject, message, status, category, answered, created_at) values
    ('${me}', 'İlanım yayında görünmüyor', 'Dün verdiğim ilan aramada çıkmıyor, kontrol eder misiniz?', 'open', 'İlan', false, now() - interval '5 hours'),
    ('${me}', 'Komisyon ödemesi', 'Satıcı ödemeyi yaptığını söylüyor ama bana ulaşmadı.', 'completed', 'Ödeme', true, now() - interval '6 days')`);
  await runSql(`select set_config('request.jwt.claims', json_build_object('sub','${me}','role','authenticated')::text, true), set_config('request.jwt.claim.sub', '${me}', true); insert into reports (reporter_id, reported_user_id, reason, details, status, created_at) values
    ('${me}', '${other}', 'Dolandırıcılık şüphesi', 'Kapora istedi, ürünü göstermedi.', 'reviewing', now() - interval '2 days')`);

  // Profilim'in dolu hâli için iki ilan.
  const pics = (await runSql<Array<{ u: string }>>(`select distinct cover_image_url u from listings where cover_image_url like '%/storage/v1/object/public/listing-images/%' and status='active' limit 2`)).map((r) => r.u);
  for (const [i, [title, price]] of ([["Sony PlayStation 5 Slim Dijital", 21900], ["Nintendo Switch OLED Beyaz", 11800]] as Array<[string, number]>).entries()) {
    await runSql(`insert into listings (owner_id, title, slug, description, price, commission_type, commission_value, category, location, status, partnership_mode, currency, stock_count, cover_image_url, attributes) values ('${me}', '${title} ${E2E_LISTING_TAG}', 'e2e-set-${Date.now()}-${i}', 'Kutulu, faturalı, az kullanılmış.', ${price}, 'rate', 8, 'Elektronik', 'İstanbul / Kadıköy', 'active', 'open', 'TRY', 1, '${pics[i % Math.max(1, pics.length)] ?? ""}', '{}'::jsonb)`);
  }

  const vps = [
    { name: "desk", width: 1440, height: Number(process.env.SET_H_DESK || 1500), mobile: false },
    { name: "phone", width: 390, height: Number(process.env.SET_H_PHONE || 1800), mobile: true }
  ].filter((v) => !ONLY || v.name === ONLY);
  const shots: Array<[string, string]> = [
    ["/account-settings", "12-hesap-ayarlari"],
    ["/profile-edit", "13-profili-duzenle"],
    ["/account-security", "14-hesap-guvenligi"],
    ["/notification-settings", "15-bildirim-ayarlari"],
    ["/trust", "16-guven-merkezi"],
    ["/engellenenler", "17-engellenenler"],
    ["/support", "18-destek"],
    ["/reports", "19-sikayetlerim"],
    ["/legal", "20-yasal"],
    ["/profile", "21-profilim"]
  ];
  const only = (process.env.SET_SHOTS || "").split(",").filter(Boolean);
  for (const vp of vps) {
    for (const [path, name] of shots.filter(([, n]) => !only.length || only.some((o) => n.startsWith(o)))) {
      const ctx = await ctxFor(browser, email, vp);
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(9000);
      // Geliştirme sunucusu yeniden derlemeden sonraki ilk istekte "unknown module" hatası verebiliyor → bir kez yenile.
      if (/Requiring unknown module/.test(await page.locator("body").innerText().catch(() => ""))) { await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForTimeout(9000); }
      await page.screenshot({ path: `${OUT}/${vp.name}-${name}.png`, fullPage: true });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      fs.writeFileSync(`${OUT}/${vp.name}-${name}.txt`, `url=${page.url()}\noverflow=${overflow}\nerrors=${errors.join(" | ")}\n\n` + (await page.locator("body").innerText()).slice(0, 5000));
      await ctx.close();
    }
  }
});
