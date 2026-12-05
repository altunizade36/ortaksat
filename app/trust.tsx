import { TrustPage } from "@/components/trust/screen";
import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { mobile, ms } from "@/components/mobile/ui";
import { SetBadge, SetBlock, SetButton, SetFilters, SetPage, SetRow, SetSection, setStamp } from "@/components/settings-kit";
import { TrustEntry } from "@/components/trust/entry";
import { Seo } from "@/components/seo";
import { useStore } from "@/lib/use-store";
import { showToast } from "@/lib/toast";
import type { ModerationStatus, Report } from "@/lib/types";

const statuses: Record<ModerationStatus, string> = { open: "Açık", reviewing: "İnceleniyor", resolved: "Sonuçlandı", rejected: "Reddedildi" };

/** Existing complaint/moderation actions remain; heuristic trust percentages are retired. */
export default function TrustScreen() {
  const router = useRouter(), { currentUser, isAuthenticated, authReady, accountLoaded, refreshUserData, reports, updateReportStatus, findListing } = useStore();
  // Kayıtlar oturum başında bir kez yükleniyordu → yönetimin sonuçlandırdığı şikâyet "Açık" kalıyordu.
  // Ekran her odaklandığında hesap verisi tazelenir (yalnız girişliyken).
  useFocusEffect(useCallback(() => { if (isAuthenticated) void refreshUserData().catch(() => {}); }, [isAuthenticated, refreshUserData]));
  const [filter, setFilter] = useState("all"), [busy, setBusy] = useState<string | null>(null), [error, setError] = useState("");
  const flight = useRef(false);
  const staff = ["admin", "moderator", "super_admin"].includes(currentUser.role || "user");
  // Kendi doğrulama başvuruları (reason "DOĞRULAMA…", şikâyet eden = şikâyet edilen = kendisi) şikâyet kaydı DEĞİL;
  // ham iç ayrıntılarıyla görünüyordu (/reports zaten hariç tutuyor). Yönetim tümünü görür.
  const own = isAuthenticated ? reports.filter(r => staff || ((r.reporterId === currentUser.id || r.reportedUserId === currentUser.id) && !r.reason.startsWith("DOĞRULAMA"))) : [];
  const loadingAccount = !authReady || (isAuthenticated && !accountLoaded);
  const visible = own.filter(r => filter === "all" || (filter === "open" ? ["open", "reviewing"].includes(r.status) : ["resolved", "rejected"].includes(r.status)));
  async function change(report: Report, status: ModerationStatus) {
    if (flight.current) return; flight.current = true; setBusy(report.id); setError("");
    try { if (await updateReportStatus(report.id, status)) showToast("İnceleme kaydı güncellendi."); else setError("Kayıt güncellenemedi. Yetkini ve bağlantını kontrol et."); }
    catch { setError("Kayıt güncellenemedi. Tekrar deneyebilirsin."); }
    finally { flight.current = false; setBusy(null); }
  }
  return <TrustPage title="Güven ve Şikâyet Merkezi" active="menu">
    <Seo title="Güven ve Şikâyet Merkezi | OrtakSat" description="İnceleme kayıtları ve güvenli işlem bilgileri." noindex />
    <SetPage>
      {/* Giriş: kart değil düz paragraf; büyük başlık kutusu yok. */}
      <View style={{ gap: 6, marginTop: 10 }}>
        <Text style={{ color: mobile.ink, fontSize: 16, fontWeight: "800" }}>Güven, gerçek işlem geçmişine dayanır</Text>
        <Text style={{ color: mobile.muted, fontSize: 13, lineHeight: 19 }}>Profil doluluğu, reddedilen başvuru ya da açık şikâyet kimseye risk puanı vermez. Doğrulanmış işlem karneleri hazır olduğunda satıcı, ortak ve alıcı için ayrı gösterilir.</Text>
      </View>
      <View style={{ marginTop: 10 }}><TrustEntry /></View>
      {loadingAccount && <View style={{ alignItems: "center", paddingVertical: 18 }}><ActivityIndicator color={mobile.teal} accessibilityLabel="Kayıtlar yükleniyor" /></View>}
      {!loadingAccount && !isAuthenticated && <View style={{ marginTop: 14 }}><SetButton primary icon="login" label="Kayıtlarım için giriş yap" onPress={() => router.push("/auth?redirect=%2Ftrust")} /></View>}
      {!loadingAccount && isAuthenticated && <SetSection title="Kayıtlarım">
        <SetRow first icon="flag-outline" label="Şikâyetlerim" detail="Gönderdiğin şikâyetler ve sonuçları" onPress={() => router.push("/reports")} />
        <SetRow icon="account-cancel-outline" label="Engellediklerim" onPress={() => router.push("/engellenenler" as never)} />
        <SetRow icon="headset" label="Destek taleplerim" onPress={() => router.push("/support")} />
      </SetSection>}
      {!loadingAccount && isAuthenticated && own.length > 0 && <>
        <SetSection title="İnceleme kayıtları" right={<Text style={{ color: mobile.muted, fontSize: 12 }}>{own.length}</Text>}>
          {own.length > 3 ? <SetBlock first style={{ paddingVertical: 10 }}><SetFilters items={[{ key: "all", label: "Tümü" }, { key: "open", label: "Süren", count: own.filter(r => ["open", "reviewing"].includes(r.status)).length }, { key: "resolved", label: "Sonuçlanan", count: own.filter(r => ["resolved", "rejected"].includes(r.status)).length }]} value={filter} onChange={setFilter} /></SetBlock> : null}
          {!!error && <SetBlock><Text accessibilityRole="alert" style={{ color: "#B42318", fontSize: 13 }}>{error}</Text></SetBlock>}
          {!visible.length && <SetBlock><Text style={ms.muted}>Bu görünümde kayıt yok.</Text></SetBlock>}
          {visible.map((r, i) => <SetBlock key={r.id} first={own.length <= 3 && !i}>
            <View style={{ alignItems: "flex-start", flexDirection: "row", gap: 8 }}><Text style={{ color: mobile.ink, flex: 1, fontSize: 14, fontWeight: "700" }}>{r.reason}</Text><SetBadge label={statuses[r.status]} tone={r.status === "resolved" ? "success" : r.status === "rejected" ? "muted" : r.status === "reviewing" ? "info" : "warning"} /></View>
            {!!r.details && <Text style={{ color: "#5B6B82", fontSize: 13, lineHeight: 19 }}>{r.details}</Text>}
            <Text style={{ color: mobile.muted, fontSize: 12 }}>{setStamp(r.createdAt, false)}{r.reportedUserId === currentUser.id && r.reporterId !== currentUser.id ? " · hakkında açılan kayıt" : ""}</Text>
            {!!r.resolutionNote && <Text style={{ color: mobile.ink, fontSize: 13, lineHeight: 19 }}>Sonuç notu: {r.resolutionNote}</Text>}
            {(r.listingId && findListing(r.listingId)) || staff ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {r.listingId && findListing(r.listingId) ? <SetButton icon="tag-outline" label="İlanı aç" onPress={() => router.push(`/listing/${r.listingId}`)} /> : null}
              {staff ? (["reviewing", "resolved", "rejected"] as ModerationStatus[]).filter(s => s !== r.status).map(s => <SetButton key={s} label={statuses[s]} disabled={!!busy} onPress={() => void change(r, s)} />) : null}
            </View> : null}
          </SetBlock>)}
        </SetSection>
      </>}
      <SetSection title="Bilgi" hint="Açık itiraz kesinleşmiş ihlal değildir: inceleme sürecinde taraflara cevap hakkı tanınır. Alıcının vazgeçmesi tek başına olumsuz değerlendirme oluşturmaz.">
        <SetRow first icon="shield-check-outline" label="Güvenli alışveriş rehberi" detail="Kapora, sahte dekont ve dolandırıcılığa karşı" onPress={() => router.push("/guvenli-alisveris")} />
      </SetSection>
    </SetPage>
  </TrustPage>;
}
