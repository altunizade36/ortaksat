import type { ReactNode } from "react";
import { Platform, Pressable, Switch, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { MaterialCommunityIcons as Icon } from "@/components/icons";
import { mobile, type MobileIcon } from "@/components/mobile/ui";

/**
 * AYAR EKRANLARI KİTİ (Hesap Ayarları, Güvenlik, Bildirim, Engellenenler, Destek…): web + uygulama ortak.
 * Kural: küçük büyük-harf bölüm etiketi + tek çerçeveli kutu; satırlar ince (simge karosu yok, düz simge),
 * tam genişlik düğme yok (SetButton küçük), tehlikeli işlem kırmızı yazı.
 */
const LINE = "#E9EDF3";
// RN-web Switch: açıkken başparmak rengi activeThumbColor ister; verilmezse turkuaz çıkar.
const webSwitchProps = Platform.OS === "web" ? ({ activeThumbColor: "#FFFFFF" } as object) : {};

export function SetSection({ title, hint, children, style, right }: { title?: string; hint?: string; children: ReactNode; style?: StyleProp<ViewStyle>; right?: ReactNode }) {
  return (
    <View style={[{ gap: 7, marginTop: 18 }, style]}>
      {title ? (
        <View style={{ alignItems: "flex-end", flexDirection: "row", gap: 8, paddingHorizontal: 2 }}>
          <Text accessibilityRole="header" style={{ color: mobile.muted, flex: 1, fontSize: 11.5, fontWeight: "800", letterSpacing: 0.5, textTransform: "uppercase" }}>{title}</Text>
          {right}
        </View>
      ) : null}
      <View style={{ backgroundColor: "#FFFFFF", borderColor: LINE, borderRadius: 12, borderWidth: 1, overflow: "hidden" }}>{children}</View>
      {hint ? <Text style={{ color: "#8A94A6", fontSize: 11.5, lineHeight: 16, paddingHorizontal: 2 }}>{hint}</Text> : null}
    </View>
  );
}

/** Kutu içi satır: ilk satır dışındakilerin üstünde ince çizgi (first ile kapatılır). */
export function SetRow({ icon, label, detail, onPress, danger, right, first, chevron = true, value }: { icon?: MobileIcon; label: string; detail?: string; onPress?: () => void; danger?: boolean; right?: ReactNode; first?: boolean; chevron?: boolean; value?: string }) {
  const ink = danger ? "#B42318" : mobile.ink;
  const body = (
    <>
      {icon ? <Icon name={icon} size={20} color={danger ? "#B42318" : "#5B6B82"} /> : null}
      <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
        <Text style={{ color: ink, fontSize: 14, fontWeight: "600" }}>{label}</Text>
        {detail ? <Text numberOfLines={2} style={{ color: mobile.muted, fontSize: 12, lineHeight: 16 }}>{detail}</Text> : null}
      </View>
      {value ? <Text numberOfLines={1} style={{ color: mobile.muted, fontSize: 13, maxWidth: "45%" }}>{value}</Text> : null}
      {right}
      {onPress && chevron && !right ? <Icon name="chevron-right" size={18} color="#A0AABA" /> : null}
    </>
  );
  const base: ViewStyle = { alignItems: "center", borderTopColor: LINE, borderTopWidth: first ? 0 : 1, flexDirection: "row", gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 10 };
  if (!onPress) return <View style={base}>{body}</View>;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [base, { backgroundColor: pressed ? "#F5F8FD" : "#FFFFFF" }]}>{body}</Pressable>;
}

export function SetToggle({ icon, label, detail, value, onChange, disabled, first, dim }: { icon?: MobileIcon; label: string; detail?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; first?: boolean; dim?: boolean }) {
  return (
    <View style={{ alignItems: "center", borderTopColor: LINE, borderTopWidth: first ? 0 : 1, flexDirection: "row", gap: 12, minHeight: 52, opacity: dim ? 0.5 : 1, paddingHorizontal: 14, paddingVertical: 10 }}>
      {icon ? <Icon name={icon} size={20} color="#5B6B82" /> : null}
      <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
        <Text style={{ color: mobile.ink, fontSize: 14, fontWeight: "600" }}>{label}</Text>
        {detail ? <Text style={{ color: mobile.muted, fontSize: 12, lineHeight: 16 }}>{detail}</Text> : null}
      </View>
      <Switch accessibilityLabel={label} disabled={disabled} value={value} onValueChange={onChange} trackColor={{ false: "#D0D5DD", true: mobile.teal }} thumbColor="#FFFFFF" {...webSwitchProps} />
    </View>
  );
}

/** Küçük düğme (ayar ekranlarında tam genişlik düğme yerine). */
export function SetButton({ label, icon, onPress, primary, danger, disabled }: { label: string; icon?: MobileIcon; onPress: () => void; primary?: boolean; danger?: boolean; disabled?: boolean }) {
  const fg = primary ? "#FFFFFF" : danger ? "#B42318" : mobile.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ alignItems: "center", alignSelf: "flex-start", backgroundColor: primary ? (pressed ? mobile.darkTeal : mobile.teal) : pressed ? "#F2F4F7" : "#FFFFFF", borderColor: primary ? mobile.teal : danger ? "#F5C2BD" : "#D0D5DD", borderRadius: 8, borderWidth: 1, flexDirection: "row", gap: 6, minHeight: 36, opacity: disabled ? 0.55 : 1, paddingHorizontal: 13 })}>
      {icon ? <Icon name={icon} size={16} color={fg} /> : null}
      <Text style={{ color: fg, fontSize: 13, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );
}

/** Kutu içi serbest içerik (form, açıklama) için iç boşluklu blok. */
export function SetBlock({ children, first, style }: { children: ReactNode; first?: boolean; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ borderTopColor: LINE, borderTopWidth: first ? 0 : 1, gap: 10, paddingHorizontal: 14, paddingVertical: 12 }, style]}>{children}</View>;
}

/** Ayar sayfası gövdesi: masaüstünde okunur genişlik (720) ortalı. */
export function SetPage({ children }: { children: ReactNode }) {
  return <View style={{ alignSelf: "center", maxWidth: 720, paddingBottom: 24, width: "100%" }}>{children}</View>;
}

export type SetTone = "success" | "warning" | "info" | "danger" | "muted";
const TONES: Record<SetTone, { fg: string; bg: string }> = { success: { fg: "#0F7A3D", bg: "#E7F6EC" }, warning: { fg: "#B54708", bg: "#FEF3E2" }, info: { fg: "#1D4ED8", bg: "#E8EFFE" }, danger: { fg: "#B42318", bg: "#FDECEA" }, muted: { fg: "#475467", bg: "#F2F4F7" } };

/** Yumuşak durum rozeti (Açık, İnceleniyor, Sonuçlandı…). */
export function SetBadge({ label, tone = "muted" }: { label: string; tone?: SetTone }) {
  const t = TONES[tone];
  return <View style={{ alignSelf: "flex-start", backgroundColor: t.bg, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}><Text style={{ color: t.fg, fontSize: 11, fontWeight: "800" }}>{label}</Text></View>;
}

/** Filtre hapları: sayısı 0 olanlar gizlenir (Tümü ve seçili olan hep görünür). */
export function SetFilters({ items, value, onChange }: { items: Array<{ key: string; label: string; count?: number }>; value: string; onChange: (key: string) => void }) {
  const shown = items.filter((i, idx) => idx === 0 || i.key === value || (i.count ?? 1) > 0);
  if (shown.length < 2) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
      {shown.map((i) => {
        const on = i.key === value;
        return (
          <Pressable key={i.key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(i.key)} style={{ alignItems: "center", backgroundColor: on ? mobile.ink : "#FFFFFF", borderColor: on ? mobile.ink : "#E4E7EC", borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 11, paddingVertical: 6 }}>
            <Text style={{ color: on ? "#FFFFFF" : mobile.ink, fontSize: 12.5, fontWeight: "700" }}>{i.label}</Text>
            {i.count ? <Text style={{ color: on ? "#C7D2FE" : mobile.muted, fontSize: 12, fontWeight: "700" }}>{i.count}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** "05 Ara 2026 · 14:32" — toLocaleString Hermes'te yavaş; elle biçimlenir. */
export function setStamp(iso: string, withTime = true) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const m = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"][d.getMonth()];
  const day = `${String(d.getDate()).padStart(2, "0")} ${m} ${d.getFullYear()}`;
  return withTime ? `${day} · ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : day;
}
