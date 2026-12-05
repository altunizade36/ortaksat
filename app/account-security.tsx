import { useCallback, useRef, useState } from "react";
import { Platform, Pressable, Text, TextInput, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { AuthRequired } from "@/components/auth-gate";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { PasswordStrengthMeter } from "@/components/password-strength-meter";
import { MobileBottomNav, MobileScreen, ms } from "@/components/mobile/ui";
import { SetBlock, SetButton, SetPage, SetRow, SetSection } from "@/components/settings-kit";
import { MaterialCommunityIcons as Icon } from "@/components/icons";
import { shortDate } from "@/lib/locale";
import { useIsWideWeb } from "@/lib/layout";
import { useStore } from "@/lib/use-store";
import { supabase } from "@/lib/supabase";
import { changePasswordLive, reauthenticateLive } from "@/lib/live-service";
import { actionLabel, fetchLoginHistory, type LoginEvent } from "@/lib/security-history";
import { isValidEmail, passwordStrength } from "@/lib/validation";
import { useUnsavedForm } from "@/lib/use-unsaved-form";
import { Alert } from "@/lib/alert";

// Mobil web (iOS Safari) 16px altı input'a odaklanınca sayfayı yakınlaştırır → web'de 16px.
const inputFont = Platform.OS === "web" ? { fontSize: 16 } : null;

/** Giriş sağlayıcılarının okunur adı ("google" → "Google"); bilinmeyen sağlayıcı "giriş sağlayıcın" diye geçer. */
function providerLabel(providers: string[]): string {
  const names = providers.filter(p => p !== "email").map(p => p === "google" ? "Google" : p === "apple" ? "Apple" : "").filter(Boolean);
  return names.length ? [...new Set(names)].join(" / ") : "Giriş sağlayıcın";
}

export default function AccountSecurity() {
  const store = useStore();
  if (!store.authReady || store.isAuthenticated && !store.accountLoaded) return <ScreenSkeleton/>;
  if (!store.isAuthenticated) return <AuthRequired title="Güvenlik ayarları için giriş yap"/>;
  return <Security key={store.currentUser.id}/>;
}
function Security() {
  const store = useStore(), router = useRouter(), account = store.currentUser.id;
  const [email, setEmail] = useState(""), [pendingEmail, setPendingEmail] = useState(""), [passwordIdentity, setPasswordIdentity] = useState(false), [providers, setProviders] = useState<string[] | null>(null), [nextEmail, setNextEmail] = useState(""), [current, setCurrent] = useState(""), [password, setPassword] = useState(""), [repeat, setRepeat] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState(""), [history, setHistory] = useState<LoginEvent[]>([]), [historyError, setHistoryError] = useState(false), [loading, setLoading] = useState(true), [retry, setRetry] = useState(0);
  const lock = useRef(false);
  // Masaüstü web: site başlığı görünsün, telefon alt-gezinmesi çıkmasın (TrustPage ile aynı desen).
  const wide = useIsWideWeb();
  const allowLeave = useUnsavedForm(!!current || !!password || !!repeat || !!nextEmail, busy);
  useFocusEffect(useCallback(() => {
    let alive = true; setLoading(true); setHistoryError(false); setError("");
    // Supabase yapılandırılmamışsa (ön izleme) `supabase!` çökmesin: dürüst hata göster.
    if (!supabase) { setError("Hesap bilgileri yüklenemedi."); setLoading(false); return () => { alive = false; }; }
    void supabase.auth.getUser().then(({ data, error }) => { if (!alive) return; if (error || !data.user || data.user.id !== account) { setError("Hesap bilgileri doğrulanamadı. Tekrar yükle."); return; } setEmail(data.user.email || ""); setPendingEmail(data.user.new_email || ""); setPasswordIdentity(!!data.user.identities?.some(i => i.provider === "email")); setProviders((data.user.identities ?? []).map(i => i.provider)); }).catch(() => { if (alive) setError("Hesap bilgileri yüklenemedi."); });
    void fetchLoginHistory(account, 30, true).then(rows => { if (alive) setHistory(rows); }).catch(() => { if (alive) setHistoryError(true); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [account, retry]));
  async function run(action: () => Promise<void>) { if (lock.current) return; lock.current = true; setBusy(true); setError(""); setMessage(""); try { await action(); } catch (e) { setError(e instanceof Error ? e.message : "İşlem tamamlanamadı. Tekrar dene."); } finally { lock.current = false; setBusy(false); } }
  async function savePassword() {
    if (!current) { setError("Mevcut şifreni gir."); return; }
    if (!passwordStrength(password).ok || password.length > 72) { setError("Yeni şifre için aşağıdaki güvenlik koşullarını tamamla; en fazla 72 karakter kullan."); return; }
    if (password !== repeat || password === current) { setError("Yeni şifreler aynı olmalı ve mevcut şifreden farklı olmalı."); return; }
    await run(async () => { const result = await changePasswordLive(password, current); if (!result.ok) throw Error(result.error || "Şifre güncellenemedi."); setCurrent(""); setPassword(""); setRepeat(""); setMessage("Şifren güncellendi. Sonraki girişinde yeni şifreni kullan."); });
  }
  async function saveEmail() {
    const value = nextEmail.trim().toLowerCase();
    if (!isValidEmail(value) || value === email.toLowerCase()) { setError("Mevcut adresinden farklı, geçerli bir e-posta adresi gir."); return; }
    if (passwordIdentity && !current) { setError("E-posta değişikliği için mevcut şifreni gir."); return; }
    await run(async () => {
      if (passwordIdentity && !await reauthenticateLive(current)) throw Error("Mevcut şifre doğrulanamadı. E-posta değişmedi.");
      const verified = await supabase!.auth.getUser(); if (verified.error || verified.data.user?.id !== account) throw Error("Oturum doğrulanamadı; tekrar giriş yap.");
      const { data, error } = await supabase!.auth.updateUser({ email: value }); if (error) throw Error(error.status===429?"Çok sık deneme yapıldı. Bir süre sonra tekrar dene.":"E-posta değişikliği başlatılamadı. Adresi ve bağlantını kontrol edip tekrar dene; bilgilerin korunuyor.");
      setPendingEmail(data.user?.new_email || ""); setEmail(data.user?.email || email); setNextEmail(""); setCurrent("");
      setMessage(data.user?.new_email ? "E-posta değişikliği için mevcut ve yeni adresine gelen doğrulama adımlarını tamamla. Ardından hesap bilgilerini yenile." : "Hesabının e-posta bilgisi güncellendi.");
    });
  }
  function passwordField(label: string, value: string, change: (v: string) => void, fresh = false) { return <View key={label} style={{ gap: 6 }}><Text style={ms.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={change} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete={fresh ? "new-password" : "current-password"} maxLength={72} style={[ms.input, inputFont]}/></View>; }
  const social = providers !== null && !passwordIdentity && providers.some(p => p !== "email");
  const signOutAll = () => Alert.alert("Tüm Cihazlardan Çıkış", "Bu cihaz dahil tüm hesap oturumlarını kapatma işlemi başlatılsın mı? Bazı mevcut erişimlerin kapanması süre alabilir.", [{ text: "Vazgeç", style: "cancel" }, { text: "Çıkış Yap", onPress: () => void run(async () => { if (!await store.signOutAllDevices()) throw Error("Tüm oturumlar kapatılamadı. Tekrar dene."); allowLeave(); router.replace("/auth"); }) }]);
  return <MobileScreen title="Hesap Güvenliği" headerShown={wide} bottom={wide ? undefined : <MobileBottomNav active="profile"/>}>
    <SetPage>
    {error ? <View style={{ backgroundColor: "#FDECEA", borderRadius: 10, marginTop: 10, padding: 12 }}><Text accessibilityRole="alert" style={{ color: "#B42318", fontSize: 13, fontWeight: "600", lineHeight: 18 }}>{error}</Text></View> : null}
    {message ? <View style={{ backgroundColor: "#E7F6EC", borderRadius: 10, marginTop: 10, padding: 12 }}><Text accessibilityRole="alert" style={{ color: "#0F7A3D", fontSize: 13, fontWeight: "600", lineHeight: 18 }}>{message}</Text></View> : null}

    <SetSection title="Giriş bilgileri">
      <SetRow first icon="email-outline" label={email || (loading ? "Yükleniyor…" : "Adres yüklenemedi")} detail={pendingEmail ? `Doğrulama bekleyen: ${pendingEmail}` : "Giriş e-postan · profilinde görünmez"} right={<Pressable accessibilityRole="button" accessibilityLabel="Hesap bilgilerini yenile" disabled={busy} onPress={() => setRetry(v => v + 1)} hitSlop={8}><Icon name="refresh" size={19} color="#5B6B82"/></Pressable>} />
      {/* ŞİFRESİZ HESAP (yalnız Google/Apple): şifre/e-posta formları yerine tek açıklama (çalışmayan alan doldurtma). */}
      {social ? <SetRow icon={providers!.includes("apple") ? "apple" : "google"} label={`${providerLabel(providers!)} ile giriş`} detail={`Bu hesapta OrtakSat şifresi yok; şifren ve iki adımlı doğrulaman ${providerLabel(providers!)} hesabından yönetilir.`} /> : null}
    </SetSection>

    {passwordIdentity ? <>
    <SetSection title="Şifreni değiştir" hint="Şifre ve e-posta değişikliğinden önce mevcut şifren doğrulanır.">
      <SetBlock first>
        {passwordField("Mevcut şifre", current, setCurrent)}
        {passwordField("Yeni şifre", password, setPassword, true)}
        {password ? <PasswordStrengthMeter password={password}/> : null}
        {passwordField("Yeni şifre (tekrar)", repeat, setRepeat, true)}
        <SetButton primary label={busy ? "Kaydediliyor…" : "Şifreyi güncelle"} disabled={busy || !current || !password || !repeat} onPress={() => void savePassword()} />
      </SetBlock>
    </SetSection>
    <SetSection title="E-posta adresini değiştir" hint="Doğrulama tamamlanmadan adres değişmiş görünmez. Değişiklik için yukarıya mevcut şifreni de yaz.">
      <SetBlock first>
        <View style={{ gap: 6 }}><Text style={ms.label}>Yeni e-posta</Text><TextInput accessibilityLabel="Yeni E-posta" value={nextEmail} onChangeText={setNextEmail} keyboardType="email-address" inputMode="email" autoCapitalize="none" autoCorrect={false} autoComplete="email" maxLength={254} style={[ms.input, inputFont]}/></View>
        <SetButton label="Doğrulama bağlantısı gönder" disabled={busy || !email || !nextEmail.trim()} onPress={() => Alert.alert("E-posta Değişikliği", "Yeni adres için doğrulama işlemi başlatılsın mı?", [{ text: "Vazgeç", style: "cancel" }, { text: "Başlat", onPress: () => void saveEmail() }])} />
      </SetBlock>
    </SetSection>
    </> : null}

    <SetSection title="Giriş geçmişi" hint="Son 30 giriş ve hesap olayı. Bu liste etkin oturumların listesi değildir.">
      {loading ? <SetBlock first><Text style={ms.muted}>Yükleniyor…</Text></SetBlock> : historyError ? <SetBlock first><Text style={ms.error}>Giriş geçmişi yüklenemedi.</Text><SetButton icon="refresh" label="Tekrar dene" onPress={() => setRetry(v => v + 1)} /></SetBlock> : !history.length ? <SetBlock first><Text style={ms.muted}>Kaydedilmiş giriş olayı yok.</Text></SetBlock> : history.map((event, i) => <SetRow key={event.id} first={!i} icon={/out|çıkış/i.test(event.action) ? "logout" : "login"} label={actionLabel(event.action)} detail={[event.browser, event.os].filter(Boolean).join(" · ")} value={stamp(event.when)} />)}
    </SetSection>

    <SetSection title="Oturum ve hesap">
      <SetRow first icon="cellphone-off" label="Tüm cihazlardan çıkış yap" detail="Tanımadığın bir giriş görürsen kullan" chevron={false} onPress={busy ? undefined : signOutAll} />
      <SetRow icon="account-cancel-outline" label="Engellediğim kullanıcılar" onPress={() => router.push("/engellenenler")} />
      <SetRow danger icon="trash-can-outline" label="Hesabımı sil" detail="30 gün içinde geri alabilirsin" onPress={() => router.push("/hesap-silme" as never)} />
    </SetSection>
    </SetPage>
  </MobileScreen>;
}

/** "05 Ara 14:32" — toLocaleString Android/Hermes'te yavaş; elle biçimlenir. */
function stamp(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${shortDate(d)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
