import { AuthRequired } from "@/components/auth-gate";
import { MobileNotifications } from "@/components/mobile/notifications";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useMounted } from "@/lib/layout";
import { isMobileApp } from "@/lib/mobile-app";
import { useStore } from "@/lib/use-store";

/**
 * Bildirimler — web + uygulama TEK tasarım (components/mobile/notifications.tsx).
 * 2026-12-06: eski ayrı web ekranı (dev başlık kartı, simge karoları, iç içe düğme uyarısı) kaldırıldı.
 */
export default function NotificationsScreen() {
  const { language } = useLanguage();
  const { isAuthenticated, authReady, accountLoaded } = useStore();
  const mounted = useMounted();
  if (isMobileApp) return <MobileNotifications />;
  if (!mounted || !authReady) return <ScreenSkeleton />; // hidrasyon-gate (#418) + auth-flash önle
  if (!isAuthenticated) {
    return <AuthRequired title={translateCopy("Bildirimlerin için giriş yap", language)} body={translateCopy("Başvuru, satış ve mesaj bildirimlerin hesabına özeldir; görmek için giriş yapman gerekir.", language)} />;
  }
  // Hesap verisi yüklenmeden "Bildirim yok" yalanını flaşlama.
  if (!accountLoaded) return <ScreenSkeleton />;
  return <MobileNotifications />;
}
