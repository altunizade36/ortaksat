import { toInternalUrl } from "@/lib/url-aliases";

/**
 * Uygulamaya dışarıdan gelen bağlantı (paylaşılan ilan, bildirim, uygulama bağlantısı) yönlendiriciye verilmeden
 * önce buradan geçer. Site adresleri Türkçe (/ilan/…, /magaza/…, /ortak-satis?sekme=…); uygulamanın iç rotaları
 * İngilizce dosya adlarıdır → Türkçe adres iç rotaya çevrilir (bkz. lib/url-aliases.ts).
 *
 * BİLEREK TUTUCU: yalnız tanınan biçimler ele alınır ("/yol", "ortaksat://yol", "https://(www.)ortaksat.com/yol", "exp://…/--/yol") ve
 * yalnız çeviri gerçekten bir şey değiştiriyorsa yeni yol döner. Diğer her şey (Expo Go'nun "exp://…/--/…" adresleri,
 * eski İngilizce adresler, tanınmayan yollar) OLDUĞU GİBİ geçer; hata olursa bağlantı hiç değiştirilmez.
 */
const BARE_FALLBACK: Record<string, string> = {
  "/listing": "/explore", "/store": "/explore", "/explore-feed": "/explore", "/chat": "/messages",
  "/partnership": "/partner", "/partnership-request": "/partner", "/listing-edit": "/seller", "/listing-stats": "/seller"
};

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (!path) return path;
    let local: string | null = null;
    if (path.startsWith("/")) local = path;
    else {
      // "ortaksat://ilan/1", "https://www.ortaksat.com/ilan/1" ya da geliştirme uygulamasındaki "exp://sunucu/--/ilan/1"
      const match = path.match(/^(?:ortaksat:\/\/|https?:\/\/(?:www\.)?ortaksat\.com|exps?:\/\/[^/]+\/--)(\/?.*)$/i);
      if (match) local = match[1].startsWith("/") ? match[1] : `/${match[1]}`;
    }
    if (local === null) return path;
    const internal = toInternalUrl(local);
    // Kimliksiz kısaltılmış adres (/ilan, /magaza, /sohbet…) "Sayfa bulunamadı" yerine ilgili listeye açılır.
    const bare = BARE_FALLBACK[internal.split(/[?#]/)[0].replace(/\/+$/, "")];
    if (bare) return bare;
    return internal === local ? path : internal;
  } catch {
    return path;
  }
}
