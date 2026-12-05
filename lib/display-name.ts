/**
 * Görünen ad (ad soyad / mağaza / şirket adı) kuralları. Sunucuda AYNI kurallar
 * `private.validate_profile_display_name` tetikleyicisiyle zorlanır (REST'ten doğrudan
 * yazılsa bile); buradaki kontrol yalnız kullanıcıya anında, satır içi hata göstermek için.
 *
 * Engellenenler: yönetici/destek/OrtakSat taklidi, kod/biçim karakterleri (<>{}[]`\ vb.),
 * bağlantı/e-posta/telefon (ad üzerinden reklam/oltalama), "talimatları unut" türü
 * komut metinleri, harfsiz veya 2–80 dışı uzunluk.
 */
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 80;
/** Adı olmayan hesapların yer tutucusu (sunucuda da serbest). */
export const DEFAULT_DISPLAY_NAME = "OrtakSat Kullanıcısı";

function fold(s: string): string {
  return s
    .replace(/[İIı]/g, "i").replace(/[Şş]/g, "s").replace(/[Ğğ]/g, "g").replace(/[Üü]/g, "u")
    .replace(/[Öö]/g, "o").replace(/[Çç]/g, "c").replace(/[\u00C2\u00E2]/g, "a").toLowerCase();
}

const RESERVED = /(^|[^a-z0-9])(admin|administrator|yonetici|moderator|moderasyon|ortaksat|destek ekibi|musteri destek|canli destek|support|root|resmi hesap|official|musteri hizmetleri|guvenlik ekibi|staff)([^a-z0-9]|$)/;
const INSTRUCTION = /(talimat|instruction|ignore (all|previous|the)|system prompt|prompt|jailbreak|onceki .*unut)/;
const CONTACT = /(https?:\/\/|www\.|\.(com|net|org|com\.tr|io|me|xyz)\b|@)/;

/** Ad için Türkçe hata metni ya da sorun yoksa null. */
export function displayNameIssue(raw: string): string | null {
  const name = raw.replace(/\s+/g, " ").trim();
  if (name === DEFAULT_DISPLAY_NAME) return null;
  if (name.length < DISPLAY_NAME_MIN) return `Ad en az ${DISPLAY_NAME_MIN} karakter olmalı.`;
  if (name.length > DISPLAY_NAME_MAX) return `Ad en fazla ${DISPLAY_NAME_MAX} karakter olabilir.`;
  // eslint-disable-next-line no-control-regex
  if (/[<>{}[\]`\\|$^=;*#%~\u0000-\u001f\u007f]/.test(name)) return "Adda < > { } [ ] ` \\ | $ ; gibi özel karakterler kullanılamaz.";
  if (!/\p{L}/u.test(name)) return "Ad en az bir harf içermeli.";
  const f = fold(name);
  if ((name.match(/\d/g) ?? []).length >= 7) return "Ada telefon numarası yazılamaz; telefonunu profilindeki alana ekle.";
  if (CONTACT.test(f)) return "Ada bağlantı veya e-posta yazılamaz.";
  if (RESERVED.test(f)) return "Bu ad yönetici, destek ya da OrtakSat ekibi izlenimi verdiği için kullanılamaz.";
  if (INSTRUCTION.test(f)) return "Bu ad kullanılamaz; lütfen gerçek adını ya da mağaza adını yaz.";
  return null;
}

/** Kullanıcı adı (@ad) kuralı; sunucuda `private.guard_profile_fields` aynısını zorlar. */
const RESERVED_USERNAME = /(admin|yonetici|moderator|moderasyon|ortaksat|destek|support|root|official|resmi|staff|guvenlik|security|sistem|system)/;
export function usernameIssue(raw: string): string | null {
  const u = raw.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,30}$/.test(u)) return "3–30 karakter; küçük harf, rakam ve alt çizgi kullan.";
  if (RESERVED_USERNAME.test(u)) return "Bu kullanıcı adı yönetici, destek ya da OrtakSat ekibi izlenimi verdiği için kullanılamaz.";
  return null;
}
