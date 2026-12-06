import { MaterialCommunityIcons as Icon } from "@/components/icons";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { AuthRequired } from "@/components/auth-gate";
import Head from "@/components/head";
import { MobileBottomNav, MobileScreen, mobile, ms } from "@/components/mobile/ui";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { SetBadge, SetBlock, SetPage, SetSection, setStamp } from "@/components/settings-kit";
import { ShareRow } from "@/components/share-row";
import { UserAvatar } from "@/components/user-avatar";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useIsWideWeb, useMounted } from "@/lib/layout";
import { loadMyInvites, type MyInvite } from "@/lib/live-service";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/use-store";

const SITE = "https://www.ortaksat.com";

/**
 * ARKADAŞINI DAVET ET — web + uygulama tek bileşen (Hesabım ayar düzeni).
 * Platform PARA TUTMAZ → ödül/para vaadi yok; değer: davet edilen katıldıkça ortaklık ağı büyür.
 * Davet kodu önbellekteki kullanıcı kaydında yoksa (yeni hesap, kısmi profil) sunucudan okunur → bağlantı hiç boş kalmaz.
 */
export default function DavetEt() {
  const { currentUser, isAuthenticated, authReady } = useStore();
  const { language } = useLanguage();
  const t = (tr: string) => translateCopy(tr, language);
  const mounted = useMounted();
  const wide = useIsWideWeb();
  const [invites, setInvites] = useState<MyInvite[] | null>(null);
  const [code, setCode] = useState<string | null>(currentUser?.inviteCode ?? null);

  useEffect(() => {
    // Oturum geri yüklenmeden currentUser.id "anon" olur → sunucuya geçersiz kimlikle sorgu gidiyordu (400).
    if (!authReady || !isAuthenticated || !/^[0-9a-f-]{36}$/i.test(currentUser?.id ?? "")) return;
    let alive = true;
    void loadMyInvites().then((rows) => { if (alive) setInvites(rows); });
    if (currentUser.inviteCode) setCode(currentUser.inviteCode);
    else if (supabase) {
      void supabase.from("profiles").select("invite_code").eq("id", currentUser.id).maybeSingle().then(({ data }) => {
        const c = (data as { invite_code?: string | null } | null)?.invite_code;
        if (alive && c) setCode(c);
      });
    }
    return () => { alive = false; };
  }, [authReady, isAuthenticated, currentUser?.id, currentUser?.inviteCode]);

  if (!mounted || !authReady) return <ScreenSkeleton />;
  if (!isAuthenticated || !currentUser?.id) {
    return <AuthRequired title={t("Davet bağlantın için giriş yap")} body={t("Kişisel davet bağlantını almak ve davet ettiklerini görmek için giriş yapman gerekir.")} />;
  }

  const inviteUrl = code ? `${SITE}/davet/${code}` : "";
  const list = invites ?? [];
  const listed = list.filter((i) => i.hasListing).length;
  const partnered = list.filter((i) => i.isPartner).length;

  return (
    <MobileScreen title={t("Arkadaşını Davet Et")} headerShown={wide} bottom={wide ? undefined : <MobileBottomNav />}>
      <Head><title>{`${t("Arkadaşını Davet Et")} | OrtakSat`}</title></Head>
      <SetPage>
        <Text style={{ color: mobile.muted, fontSize: 13, lineHeight: 19, marginTop: 10 }}>
          {t("Davet ettiğin kişi katılınca ortaklık ağın büyür: o senin ilanlarına ortak olabilir, sen onun ilanlarına. Davetin karşılığında para ödenmez; kazanç ortak satıştan gelir.")}
        </Text>

        <SetSection title={t("Davet bağlantın")}>
          <SetBlock first>
            <View style={{ alignItems: "center", backgroundColor: "#F5F7FA", borderRadius: 8, flexDirection: "row", gap: 8, minHeight: 42, paddingHorizontal: 12 }}>
              <Icon name="link-variant" size={17} color="#5B6B82" />
              {inviteUrl ? (
                <Text selectable numberOfLines={1} style={{ color: mobile.ink, flex: 1, fontSize: 13.5, fontWeight: "600" }}>{inviteUrl.replace("https://www.", "")}</Text>
              ) : (
                <Text style={{ color: mobile.muted, flex: 1, fontSize: 13 }}>{t("Bağlantın hazırlanıyor…")}</Text>
              )}
            </View>
            {inviteUrl ? <ShareRow compact url={inviteUrl} text={t("OrtakSat'a katıl: ilanını ücretsiz aç ya da ortak ol, satışta komisyon kazan.")} /> : null}
          </SetBlock>
        </SetSection>

        <SetSection
          title={list.length ? `${t("Davet ettiklerin")} · ${list.length}` : t("Davet ettiklerin")}
          hint={list.length && (listed || partnered) ? [listed ? `${listed} ${t("kişi ilan verdi")}` : "", partnered ? `${partnered} ${t("kişi ortak oldu")}` : ""].filter(Boolean).join(" · ") : undefined}
        >
          {invites === null ? (
            <SetBlock first><Text style={ms.muted}>{t("Yükleniyor…")}</Text></SetBlock>
          ) : list.length === 0 ? (
            <SetBlock first style={{ alignItems: "center", paddingVertical: 22 }}>
              <Icon name="account-multiple-plus-outline" size={26} color="#98A2B3" />
              <Text style={{ color: mobile.ink, fontSize: 14, fontWeight: "700" }}>{t("Henüz davetle katılan yok")}</Text>
              <Text style={[ms.muted, { textAlign: "center" }]}>{t("Bağlantından kaydolan kişiler burada görünür.")}</Text>
            </SetBlock>
          ) : (
            list.map((inv, i) => (
              <View key={inv.id} style={{ alignItems: "center", borderTopColor: "#E9EDF3", borderTopWidth: i ? 1 : 0, flexDirection: "row", gap: 12, paddingHorizontal: 14, paddingVertical: 10 }}>
                <UserAvatar name={inv.fullName} size={38} />
                <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ color: mobile.ink, fontSize: 14, fontWeight: "700" }}>{inv.fullName}</Text>
                  <Text style={{ color: mobile.muted, fontSize: 12 }}>{`${t("Katıldı")} · ${setStamp(inv.joinedAt, false)}`}</Text>
                </View>
                <View style={{ alignItems: "flex-end", gap: 4 }}>
                  {inv.isPartner ? <SetBadge label={t("Ortak oldu")} tone="info" /> : null}
                  {inv.hasListing ? <SetBadge label={t("İlan verdi")} tone="success" /> : null}
                  {!inv.hasListing && !inv.isPartner ? <SetBadge label={t("Kayıt oldu")} /> : null}
                </View>
              </View>
            ))
          )}
        </SetSection>

        <SetSection title={t("Nasıl işler")}>
          {[
            t("Bağlantını WhatsApp, Instagram ya da istediğin yerde paylaş."),
            t("Arkadaşın bağlantıdan kaydolunca davet hesabına otomatik eşleşir."),
            t("Birbirinizin ilanlarına ortak olup satıştan komisyon kazanabilirsiniz.")
          ].map((txt, i) => (
            <View key={i} style={{ alignItems: "flex-start", borderTopColor: "#E9EDF3", borderTopWidth: i ? 1 : 0, flexDirection: "row", gap: 12, paddingHorizontal: 14, paddingVertical: 11 }}>
              <Text style={{ color: "#5B6B82", fontSize: 13, fontVariant: ["tabular-nums"], fontWeight: "800", width: 14 }}>{i + 1}</Text>
              <Text style={{ color: mobile.ink, flex: 1, fontSize: 13.5, lineHeight: 19 }}>{txt}</Text>
            </View>
          ))}
        </SetSection>
      </SetPage>
    </MobileScreen>
  );
}
