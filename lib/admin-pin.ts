import { supabase } from "@/lib/supabase";

/**
 * YÖNETİCİ KODU (2026-12-06): panele giriş ve her rol değişikliği 6 haneli kod ister.
 * Kod YALNIZ sunucuda (bcrypt özeti) denetlenir; istemcide hiçbir yerde tutulmaz/karşılaştırılmaz.
 * Kilit açılmamış oturumda sunucu yönetici yetkisi vermez (is_admin() false) — bu ekran yalnız arayüzdür.
 */
export type PinError = "wrong" | "locked" | "unset" | "session" | "auth" | "role" | "user" | "format" | "weak" | "network" | "missing";
export type PinResult = { ok: true; expiresAt?: string } | { ok: false; error: PinError; left?: number; lockedUntil?: string | null; message?: string };
export type PinStatus = { staff: boolean; unlocked: boolean; expiresAt: string | null; lockedUntil: string | null } | null;

function asResult(data: unknown): PinResult {
  const d = (data ?? {}) as { ok?: boolean; error?: PinError; left?: number; locked_until?: string | null; expires_at?: string };
  if (d.ok) return { ok: true, expiresAt: d.expires_at };
  return { ok: false, error: d.error ?? "network", left: d.left, lockedUntil: d.locked_until ?? null };
}
function asError(error: { message?: string; code?: string }): PinResult {
  if (/admin_unlock|admin_set_user_role|admin_change_pin|schema cache|PGRST202/i.test(`${error.message} ${error.code}`)) return { ok: false, error: "missing" };
  return { ok: false, error: "network", message: error.message };
}

export async function adminUnlockStatus(): Promise<PinStatus | "missing"> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("admin_unlock_status");
  if (error) return /admin_unlock_status|schema cache|PGRST202/i.test(`${error.message} ${error.code}`) ? "missing" : null;
  const d = (data ?? {}) as { staff?: boolean; unlocked?: boolean; expires_at?: string | null; locked_until?: string | null };
  return { staff: !!d.staff, unlocked: !!d.unlocked, expiresAt: d.expires_at ?? null, lockedUntil: d.locked_until ?? null };
}

export async function adminUnlock(pin: string): Promise<PinResult> {
  if (!supabase) return { ok: false, error: "network" };
  const { data, error } = await supabase.rpc("admin_unlock", { p_pin: pin });
  return error ? asError(error) : asResult(data);
}

export async function adminLock(): Promise<void> {
  if (!supabase) return;
  await supabase.rpc("admin_lock");
}

export async function adminSetUserRole(userId: string, role: string, pin: string): Promise<PinResult> {
  if (!supabase) return { ok: false, error: "network" };
  const { data, error } = await supabase.rpc("admin_set_user_role", { p_user: userId, p_role: role, p_pin: pin });
  if (error) {
    // Tetikleyicinin Türkçe kuralı (ör. "Yönetici rollerini yalnız süper yönetici değiştirebilir") olduğu gibi gösterilir.
    const r = asError(error);
    return r.ok ? r : { ...r, message: error.message };
  }
  return asResult(data);
}

export async function adminChangePin(oldPin: string, newPin: string): Promise<PinResult> {
  if (!supabase) return { ok: false, error: "network" };
  const { data, error } = await supabase.rpc("admin_change_pin", { p_old: oldPin, p_new: newPin });
  return error ? asError(error) : asResult(data);
}

const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
export function pinErrorText(r: Exclude<PinResult, { ok: true }>): string {
  switch (r.error) {
    case "wrong": return r.left != null && r.left > 0 ? `Kod yanlış. ${r.left} deneme hakkın kaldı.` : "Kod yanlış.";
    case "locked": {
      const d = r.lockedUntil ? new Date(r.lockedUntil) : null;
      const at = d && !Number.isNaN(d.getTime()) ? `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : "";
      return `Çok fazla hatalı deneme. Güvenlik için kilitlendi${at ? `; ${at} sonra tekrar dene` : ""}.`;
    }
    case "unset": return "Yönetici kodu henüz tanımlanmamış.";
    case "session": return "Oturum bilgisi okunamadı. Çıkış yapıp yeniden giriş yap.";
    case "format": return "Yeni kod 6 rakam olmalı.";
    case "weak": return "Bu kod çok kolay tahmin edilir. Başka bir kod seç.";
    case "role": return "Geçersiz rol.";
    case "user": return "Kullanıcı bulunamadı.";
    case "missing": return "Kod sistemi sunucuda henüz etkin değil.";
    default: return r.message || "Bağlantı sorunu. Tekrar dene.";
  }
}
export function lockClock(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getDate()} ${MONTHS[d.getMonth()]} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
