import { AuthRequired } from "@/components/auth-gate";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { MobileBlockedUsers } from "@/components/mobile/blocked-users";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useMounted } from "@/lib/layout";
import { useStore } from "@/lib/use-store";

export default function BlockedUsersScreen() {
  const { language } = useLanguage();
  const { isAuthenticated, authReady } = useStore();
  const mounted = useMounted();
  if (!mounted) return <ScreenSkeleton />;
  if (!authReady) return <ScreenSkeleton />; // oturum geri-yüklenene kadar bekle (auth-flash önle)
  if (!isAuthenticated) {
    return (
      <AuthRequired
        title={translateCopy("Engellenenler için giriş yap", language)}
        body={translateCopy("Engellediğin kullanıcıları görmek ve engeli kaldırmak için giriş yapman gerekir.", language)}
      />
    );
  }
  // Web + uygulama tek tasarım (MobileScreen masaüstünde site başlığını gösterir).
  return <MobileBlockedUsers />;
}
