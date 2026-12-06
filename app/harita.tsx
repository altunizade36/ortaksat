import { Text } from "react-native";
import Head from "@/components/head";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { ProvinceMap } from "@/components/province-map";
import { SetPage } from "@/components/settings-kit";
import { MobileBottomNav, MobileScreen, mobile } from "@/components/mobile/ui";
import { useIsWideWeb, useMounted } from "@/lib/layout";

/** İl haritası — web + uygulama tek ekran. Herkese açık (giriş gerekmez). */
export default function MapScreen() {
  const mounted = useMounted();
  const wide = useIsWideWeb();
  if (!mounted) return <ScreenSkeleton />;
  return (
    <MobileScreen title="İlan Haritası" headerShown={wide} bottom={wide ? undefined : <MobileBottomNav />}>
      <Head><title>İlan Haritası — İllere Göre İlanlar | OrtakSat</title></Head>
      <SetPage>
        <Text style={{ color: mobile.muted, fontSize: 13, lineHeight: 19, marginTop: 10 }}>
          Türkiye genelinde yayındaki ilanların illere göre dağılımı. Bir ile dokunarak o ildeki ilanları aç.
        </Text>
        <ProvinceMap />
      </SetPage>
    </MobileScreen>
  );
}
