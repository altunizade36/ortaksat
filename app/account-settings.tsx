import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { Platform, Pressable, Share, Text, View } from "react-native";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { UserAvatar } from "@/components/user-avatar";
import { AuthRequired } from "@/components/auth-gate";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { INTRO_SOUND_ENABLED, INTRO_SOUND_OFF_KEY } from "@/components/intro-splash";
import { MobileBottomNav, MobileScreen, mobile } from "@/components/mobile/ui";
import { SetButton, SetPage, SetRow, SetSection, SetToggle } from "@/components/settings-kit";
import { useStore } from "@/lib/use-store";
import { useIsWideWeb } from "@/lib/layout";
import { showToast } from "@/lib/toast";
import { Alert } from "@/lib/alert";

const APP_VERSION = Constants.expoConfig?.version ?? "";

export default function AccountSettingsScreen() {
  const store = useStore();
  if (!store.authReady) return <ScreenSkeleton />;
  if (!store.isAuthenticated) return <AuthRequired title="Hesap ayarları için giriş yap" />;
  if (!store.accountLoaded) return <ScreenSkeleton />;
  return <AccountSettings />;
}
function AccountSettings() {
  const store = useStore(), router = useRouter(), user = store.currentUser;
  // Masaüstü web: site başlığı görünsün, telefon alt-gezinmesi çıkmasın (TrustPage ile aynı desen).
  const wide = useIsWideWeb();
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  // Açılış sesi tercihi cihazda tutulur (girişsiz kullanıcı için de geçerli).
  const [introSound, setIntroSound] = useState(true);
  useEffect(() => { void AsyncStorage.getItem(INTRO_SOUND_OFF_KEY).then((value) => setIntroSound(value !== "1")).catch(() => {}); }, []);
  const advanced = (section: string) => router.push({ pathname: "/profile-edit", params: { view: "advanced", section } } as never);
  async function email(next: boolean) { if (busy) return; setBusy(true); try { if (!await store.setEmailNotifications(next)) showToast("Bildirim tercihi kaydedilemedi. Tekrar dene."); } catch { showToast("Bildirim tercihi kaydedilemedi."); } finally { setBusy(false); } }
  // Aktiflik göstergesi ("Bugün aktif" / "Bu hafta aktif"): sunucu profile_activity, hideActivity=true ise boş döner.
  const [activityBusy, setActivityBusy] = useState(false);
  const showActivity = user.preferences?.hideActivity !== true;
  async function activity(next: boolean) { if (activityBusy) return; setActivityBusy(true); try { if (!await store.savePreferences({ hideActivity: !next })) showToast("Gizlilik tercihi kaydedilemedi. Tekrar dene."); } catch { showToast("Gizlilik tercihi kaydedilemedi."); } finally { setActivityBusy(false); } }
  // Paylaşım penceresi kapatılırsa hata sayılmaz; yalnız pencere hiç açılamazsa bilgi verilir.
  async function shareApp() {
    try { await Share.share(Platform.OS === "ios" ? { message: "OrtakSat: ücretsiz ilan ver, ürününü ortaklarla daha hızlı sat.", url: "https://www.ortaksat.com" } : { message: "OrtakSat: ücretsiz ilan ver, ürününü ortaklarla daha hızlı sat. https://www.ortaksat.com" }); }
    catch { showToast("Paylaşım penceresi açılamadı."); }
  }
  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try { await store.signOut(); router.replace("/auth"); }
    catch { showToast("Çıkış yapılamadı. Tekrar dene."); setSigningOut(false); }
  }
  const since = user.createdAt ? (() => { const d = new Date(user.createdAt); return Number.isNaN(d.getTime()) ? "" : `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; })() : "";
  const meta = [user.city, since ? `Üye: ${since}` : ""].filter(Boolean).join(" · ");
  const blocked = store.blockedUserIds.length;
  return <MobileScreen title="Hesap Ayarları" headerShown={wide} bottom={wide ? undefined : <MobileBottomNav active="profile" />}>
    <SetPage>
    {/* Profil özeti: tek satır, küçük "Düzenle" (tam genişlik düğme ve kart-içi-kart yok). */}
    <Pressable accessibilityRole="link" accessibilityLabel="Profilimi gör" onPress={() => router.push(`/store/${user.id}` as never)} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? "#F5F8FD" : "#FFFFFF", borderColor: "#E9EDF3", borderRadius: 12, borderWidth: 1, flexDirection: "row", gap: 12, marginTop: 8, padding: 14 })}>
      <UserAvatar uri={user.avatar} name={user.name} size={52} />
      <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: mobile.ink, fontSize: 16, fontWeight: "800" }}>{user.name}</Text>
        {meta ? <Text numberOfLines={1} style={{ color: mobile.muted, fontSize: 12.5 }}>{meta}</Text> : null}
        <Text style={{ color: mobile.teal, fontSize: 12.5, fontWeight: "700" }}>Profilimi gör</Text>
      </View>
      <SetButton icon="pencil-outline" label="Düzenle" onPress={() => router.push("/profile-edit")} />
    </Pressable>

    <SetSection title="Hesap">
      <SetRow first icon="account-outline" label="Kişisel bilgiler" detail="Ad, telefon, fotoğraf ve hakkında" onPress={() => router.push("/profile-edit")} />
      <SetRow icon="shield-lock-outline" label="Şifre ve güvenlik" detail="Şifre, e-posta, giriş geçmişi ve oturumlar" onPress={() => router.push("/account-security" as never)} />
      <SetRow icon="check-decagram-outline" label="Doğrulama" detail={user.verifiedIdentity ? "Kimliğin doğrulandı" : "Kimlik ve telefon doğrulaması"} onPress={() => advanced("verification")} />
      <SetRow icon="storefront-outline" label="Mağaza ve uzmanlık" detail="Mağaza bilgileri ve uzmanlık alanları" onPress={() => advanced("store")} />
      <SetRow icon="domain" label="Kurumsal hesap" detail="İşletme bilgilerin ya da kurumsal hesaba geçiş" onPress={() => router.push("/kurumsal-bilgiler" as never)} />
    </SetSection>

    <SetSection title="Bildirimler">
      <SetToggle first icon="email-outline" label="E-posta bildirimleri" detail="Önemli gelişmeler e-postana da gelsin" disabled={busy} value={user.emailNotifications ?? true} onChange={value => void email(value)} />
      <SetRow icon="bell-outline" label="Bildirim tercihleri" detail="Mesaj, ortaklık, ilan ve sistem bildirimleri" onPress={() => router.push("/notification-settings" as never)} />
      {Platform.OS !== "web" && INTRO_SOUND_ENABLED ? <SetToggle icon="music-note-outline" label="Açılış sesi" detail="Uygulama açılırken kısa melodi çalsın" value={introSound} onChange={(value) => { setIntroSound(value); void AsyncStorage.setItem(INTRO_SOUND_OFF_KEY, value ? "0" : "1").catch(() => {}); }} /> : null}
    </SetSection>

    <SetSection title="Gizlilik">
      <SetToggle first icon="clock-outline" label="Aktiflik durumunu göster" detail="Profilinde “Bugün aktif” bilgisi görünsün" disabled={activityBusy} value={showActivity} onChange={value => void activity(value)} />
      <SetRow icon="account-cancel-outline" label="Engellediğim kullanıcılar" value={blocked ? String(blocked) : undefined} onPress={() => router.push("/engellenenler")} />
      <SetRow icon="file-document-outline" label="Verilerim ve yasal metinler" detail="Gizlilik metinleri ve veri talepleri" onPress={() => router.push("/legal")} />
    </SetSection>

    <SetSection title="Destek">
      <SetRow first icon="help-circle-outline" label="Yardım merkezi" onPress={() => router.push("/sss")} />
      <SetRow icon="headset" label="Destek taleplerim" onPress={() => router.push("/support")} />
      <SetRow icon="flag-outline" label="Şikâyetlerim" onPress={() => router.push("/reports" as never)} />
      <SetRow icon="email-outline" label="İletişim" value="destek@ortaksat.com" onPress={() => router.push("/iletisim")} />
    </SetSection>

    <SetSection title="OrtakSat">
      <SetRow first icon="information-outline" label="Hakkımızda" value={APP_VERSION ? `Sürüm ${APP_VERSION}` : undefined} onPress={() => router.push("/hakkimizda")} />
      <SetRow icon="file-outline" label="Kullanım koşulları" onPress={() => router.push("/kullanim-sartlari")} />
      <SetRow icon="share-variant-outline" label="OrtakSat'ı paylaş" onPress={() => void shareApp()} />
    </SetSection>

    <SetSection>
      <SetRow first icon="logout" label={signingOut ? "Çıkış yapılıyor…" : "Çıkış yap"} chevron={false} onPress={() => Alert.alert("Çıkış Yap", "Bu cihazdaki oturum kapatılsın mı?", [{ text: "Vazgeç", style: "cancel" }, { text: "Çıkış Yap", style: "destructive", onPress: () => void signOut() }])} />
      <SetRow danger icon="trash-can-outline" label="Hesabımı sil" detail="30 gün içinde geri alabilirsin" onPress={() => router.push("/hesap-silme" as never)} />
    </SetSection>
    </SetPage>
  </MobileScreen>;
}

const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
