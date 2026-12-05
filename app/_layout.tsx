// İLK içe aktarma olmalı: uygulamada (Hermes) yerel-ayar çağrılarının hızlı yollarını diğer modüller çalışmadan kurar.
import "@/lib/install-fast-intl";
import { isMobileApp } from "@/lib/mobile-app";
import { MobileDrawerProvider } from "@/components/mobile/drawer";
import Head from "@/components/head";
import { Stack } from "expo-router/stack";
import { usePathname } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useState } from "react";
import { Platform, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { Alert } from "@/lib/alert";
import { AppHeader } from "@/components/app-header";
import { NativeStackHeader } from "@/components/mobile/native-stack-header";
import { colors } from "@/components/colors";
import { CompareBar } from "@/components/compare-bar";
import { PresenceHeartbeat } from "@/components/presence-heartbeat";
import { PushRegistrar } from "@/components/push-registrar";
import { InviteCapture } from "@/components/invite-capture";
import { MetaPixelRouter } from "@/components/meta-pixel-router";
import { CookieConsent } from "@/components/cookie-consent";
import { ErrorToast } from "@/components/error-toast";
import { ToastHost } from "@/components/toast-host";
import { WebMotion } from "@/components/web-motion";
import { AlertHost } from "@/components/alert-host";
import { AccountDeletionGate } from "@/components/account-deletion-notice";
import { StatusBarScrim } from "@/components/status-bar-scrim";
import { IntroSplash } from "@/components/intro-splash";
import { GlobalSeo } from "@/components/global-seo";
import { RouteErrorBoundary } from "@/components/error-boundary";
import { StoreProvider } from "@/data/app-store";
import { useMounted } from "@/lib/layout";
import { LanguageProvider, translateCopy, useLanguage } from "@/lib/i18n";
import { routeTitle } from "@/lib/route-titles";
import { useStore } from "@/lib/use-store";
import { MobileAccessProvider } from "@/lib/mobile-access";

// expo-router, alt ağaçta render hatası yakalarsa bu fallback'i gösterir.
export { RouteErrorBoundary as ErrorBoundary };

// Native açılış ekranını ilk render'a kadar tut (beyaz-flaş/erken-boş-durum yok). Web'de no-op.
if (Platform.OS !== "web") {
  SplashScreen.preventAutoHideAsync().catch(() => {});
}
// Google/OAuth tarayıcı oturumunun düzgün tamamlanması için (expo-web-browser önerisi).
WebBrowser.maybeCompleteAuthSession();

export default function RootLayout() {
  // UYGULAMADA SIRALAMA: ilk çizimde YALNIZ açılış katmanı vardır; uygulamanın geri kalanı (gezinme ağacı, ekranlar)
  // açılış animasyonu başladıktan sonra, eller birleşirken kurulur. Hepsi aynı anda çizilince JS saniyelerce
  // meşgul kalıyor, animasyon o süre boyunca BAŞLAYAMIYORDU (kullanıcı: "animasyon yok"). Web'de sıralama yoktur
  // (appMounted baştan true) → statik sayfa çıktısı değişmez.
  const [appMounted, setAppMounted] = useState(!isMobileApp);
  const [appShown, setAppShown] = useState(!isMobileApp);
  const mountApp = useCallback(() => setAppMounted(true), []);
  const markShown = useCallback(() => setAppShown(true), []);
  // Güvenlik ağı: açılış katmanı herhangi bir nedenle haber vermezse uygulama yine kurulur.
  useEffect(() => {
    if (appMounted) return;
    const timer = setTimeout(mountApp, 2400);
    return () => clearTimeout(timer);
  }, [appMounted, mountApp]);
  return (
    <SafeAreaProvider>
      <LanguageProvider>
        <StoreProvider>
          {appMounted ? <MobileAccessProvider><MobileDrawerProvider><RootStack onShown={markShown} /></MobileDrawerProvider></MobileAccessProvider> : null}
          <IntroSplashHost appShown={appShown} onMountApp={mountApp} />{/* uygulama: soğuk açılış animasyonu — oturum kontrol katmanı dahil HER ŞEYİN üstünde */}
        </StoreProvider>
      </LanguageProvider>
    </SafeAreaProvider>
  );
}

/**
 * Açılış animasyonu: oturum kontrolü bitip uygulamanın ilk ekranı çizilince eriyerek açılır. İlan verisini
 * BEKLEMEZ — ağ yavaşken açılış saniyelerce uzuyordu; ilanlar yüklenirken ekranlar zaten kendi iskeletini gösterir.
 */
function IntroSplashHost({ appShown, onMountApp }: { appShown: boolean; onMountApp: () => void }) {
  const { authReady } = useStore();
  return <IntroSplash ready={authReady && appShown} appShown={appShown} onMountApp={onMountApp} />;
}

function RootStack({ onShown }: { onShown?: () => void }) {
  const { t, language } = useLanguage();
  const { marketplaceInitialLoading } = useStore();
  // Kendi Head'i olmayan / giriş kapısında kalan sayfalar sekmede genel başlıkla kalmasın.
  const pathname = usePathname();
  const pageTitle = routeTitle(pathname);
  const defaultTitle = pageTitle ? `${translateCopy(pageTitle, language)} | OrtakSat` : "OrtakSat — Ortak satış ve ilan platformu";
  // Uygulamanın ilk ekranı çizildi → açılış katmanı kapanabilir (bkz. RootLayout sıralaması).
  useEffect(() => { onShown?.(); }, [onShown]);

  // Açılış ekranını, sabit süre yerine STORE İLK YÜKLEMESİ bitince gizle → soğuk açılışta
  // hidrasyonsuz/boş ilk kare görünmez. Ağ takılırsa 2.5sn güvenlik zamanlayıcısı yine gizler.
  useEffect(() => {
    if (Platform.OS === "web") return;
    const fallback = setTimeout(() => SplashScreen.hideAsync().catch(() => {}), 2500);
    if (!marketplaceInitialLoading) {
      clearTimeout(fallback);
      SplashScreen.hideAsync().catch(() => {});
    }
    return () => clearTimeout(fallback);
  }, [marketplaceInitialLoading]);

  // WEB İSKELET EKRANI: statik export'un sunucu HTML'i ekran genişliğini bilemediği için
  // yenilemede önce YANLIŞ bir taslak (dar düzen, ikonsuz, kartsız) boyanıyordu. Taslağı
  // #boot-splash örtüyor; örtüyü tam BURADA — gerçek düzen mount olup boyandıktan sonra —
  // kaldırıyoruz. İki rAF, mount sonrası yeniden çiziminin ekrana düşmesini garanti eder.
  const webMounted = useMounted();
  useEffect(() => {
    if (Platform.OS !== "web" || !webMounted || typeof document === "undefined") return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => document.documentElement.classList.add("app-ready"));
    });
    return () => { cancelAnimationFrame(outer); cancelAnimationFrame(inner); };
  }, [webMounted]);

  return (
    <View nativeID="app-shell" style={{ flex: 1 }}>
      <StatusBar style="dark" />
      {/* Varsayılan <title>/description — sayfaların kendi Head'i (varsa) bunu ezer.
          Böylece hiçbir sayfa BOŞ başlıkla kalmaz (statik export SEO). */}
      <Head>
        <title>{defaultTitle}</title>
        <meta name="description" content="OrtakSat: ürünlerini ortak sat, komisyon kazan. Emlak, vasıta, elektronik ve daha fazlası. Aracı platform — ödeme ve teslimat taraflar arasında gerçekleşir." />
      </Head>
      <GlobalSeo />
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: colors.background },
          // Uygulamada site başlığı (arama kutusu + site gezinme şeridi) çizilmez: geri + logo (bkz. NativeStackHeader).
          header: () => (isMobileApp ? <NativeStackHeader /> : <AppHeader />),
          headerShadowVisible: false
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="admin" options={{ headerShown: false }} />
        <Stack.Screen name="auth" options={{ headerShown: false, presentation: "modal", title: t("emailSignIn") }} />
        <Stack.Screen name="legal" options={{ presentation: "modal", title: t("legalSupport") }} />
        <Stack.Screen name="trust" options={{ presentation: "modal", title: t("trustCenter") }} />
        <Stack.Screen name="create" options={{ presentation: isMobileApp ? "fullScreenModal" : "modal", headerShown: !isMobileApp, title: t("createListingTitle") }} />
        <Stack.Screen name="profile-edit" options={{ presentation: "modal", title: t("editProfile") }} />
        <Stack.Screen name="notifications" options={{ title: t("notifications") }} />
        <Stack.Screen name="favorites" options={{ title: t("favorites") }} />
        <Stack.Screen name="offers" options={{ title: t("myOffers") }} />
        <Stack.Screen name="following" options={{ title: t("following") }} />
        {/* Sohbet: pazaryeri başlığı (logo+arama) yerine sohbete özel kompakt
            başlık kullanılır (ekran kendi başlığını çizer) — dikey alan israfı yok. */}
        <Stack.Screen name="chat/[id]" options={{ headerShown: false, title: t("chat") }} />
        <Stack.Screen name="store/[id]" options={{ headerLargeTitle: false, title: t("sellerStore") }} />
        <Stack.Screen name="listing-edit/[id]" options={{ presentation: "modal", title: t("editListing") }} />
        <Stack.Screen name="listing/[id]" options={{ headerLargeTitle: false, title: t("listingDetail") }} />
      </Stack>
      <StatusBarScrim />{/* uygulama: kaydırılan içerik durum çubuğu simgelerinin altına girmesin */}
      <CompareBar />
      <PresenceHeartbeat />
      <PushRegistrar />
      <InviteCapture />{/* Y8: giriş sonrası saklanan davet kodunu yakalar */}
      <MetaPixelRouter />{/* SPA gezinmesinde Meta Pixel PageView (web + ID varsa + pazarlama rızası verildiyse) */}
      <CookieConsent />{/* web: çerez onay bandı + tercih paneli (KVKK); uygulamada çizilmez */}
      <AccountDeletionGate />{/* kendi silme talebi beklerken tam ekran bildirim (toast/alert bunun ÜSTÜNDE kalır) */}
      <ErrorToast />
      <ToastHost />{/* hafif başarı/bilgi toast'ı (showToast) — bloklamayan geri bildirim */}
      <WebMotion />{/* web: kaydırınca beliren kartlar (yalnız ekran dışındakiler) */}
      <AlertHost />
    </View>
  );
}

// Kritik akış yazımı canlıda başarısız olduğunda kullanıcıya görünür hata gösterir.
// ARTIK Alert.alert DEĞİL (web'de window.alert → tarayıcının ham sistem kutusu:
// "www.ortaksat.com web sitesinin mesajı… / İletişim kutularını gizle" — markasız,
// sayfayı kilitliyor, kullanıcıya "siteyi engelle" öneriyordu). Yerine uygulama-içi
// toast: <ErrorToast /> (bkz. components/error-toast.tsx).
