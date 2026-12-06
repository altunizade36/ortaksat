import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";

import { colors } from "@/components/colors";
import { MaterialCommunityIcons } from "@/components/icons";
import { lockClock, pinErrorText, type PinResult } from "@/lib/admin-pin";
import { supabase } from "@/lib/supabase";

/**
 * YÖNETİCİ OTURUMLARI (yalnız süper yönetici): panel kilidi açık olan yöneticiler, son 7 günün hatalı kod
 * denemeleri; açık kilitleri uzaktan kapatma ve deneme kilidini kaldırma. Her işlem kod ister ve kayda geçer
 * (sunucu: admin_staff_sessions / admin_staff_session_action). Veri yalnız sunucudan gelir, uydurulmaz.
 */
type Unlock = { user_id: string; name: string | null; role: string; created_at: string; expires_at: string; mine: boolean };
type Attempt = { user_id: string; name: string | null; role: string | null; fails: number; locked_until: string | null; last_at: string };
type Data = { unlocks: Unlock[]; attempts: Attempt[]; staff: Array<{ user_id: string; name: string | null; role: string }> };

const ROLE: Record<string, string> = { super_admin: "Süper yönetici", admin: "Yönetici", moderator: "Moderatör", user: "Üye" };

export function StaffSessionsPanel({ askPin }: { askPin: (title: string, body?: string) => Promise<string | null> }) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    const { data: d, error } = await supabase.rpc("admin_staff_sessions");
    if (error) { setErr(/permission|not authorized/i.test(error.message) ? "Bu bölümü yalnız süper yönetici görür." : "Oturum bilgisi alınamadı."); return; }
    setErr(null);
    setData(d as Data);
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => { void load(); }, 30_000);
    return () => clearInterval(t);
  }, [load]);

  async function act(key: string, action: "revoke_others" | "revoke_user" | "clear_attempts", title: string, body: string, user?: string) {
    if (busy || !supabase) return;
    const pin = await askPin(title, body);
    if (!pin) return;
    setBusy(key); setMsg(null);
    const { data: d, error } = await supabase.rpc("admin_staff_session_action", { p_action: action, p_pin: pin, p_user: user ?? null });
    setBusy(null);
    if (error) { setMsg({ ok: false, text: "İşlem yapılamadı. Tekrar dene." }); return; }
    const r = (d ?? {}) as { ok?: boolean; error?: string; count?: number; left?: number; locked_until?: string | null };
    if (!r.ok) { setMsg({ ok: false, text: pinErrorText({ ok: false, error: (r.error ?? "network") as Exclude<PinResult, { ok: true }>["error"], left: r.left, lockedUntil: r.locked_until ?? null }) }); return; }
    setMsg({ ok: true, text: action === "clear_attempts" ? "Deneme kilidi kaldırıldı." : `${r.count ?? 0} açık kilit kapatıldı.` });
    void load();
  }

  if (err) return <Text style={{ color: colors.subtle, fontSize: 12, fontWeight: "600" }}>{err}</Text>;
  if (!data) return <ActivityIndicator color={colors.primary} style={{ alignSelf: "flex-start" }} />;
  const others = data.unlocks.filter((u) => !u.mine);

  return (
    <View style={{ gap: 14 }}>
      <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "space-between" }}>
        <View style={{ flexBasis: 240, flexGrow: 1, gap: 2 }}>
          <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "900" }}>Açık yönetici oturumları</Text>
          <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "600" }}>{`${data.unlocks.length} açık kilit · ${data.staff.length} yetkili hesap`}</Text>
        </View>
        {others.length ? <SmallAction danger icon="lock-reset" label={busy === "all" ? "Kapatılıyor…" : "Diğer tüm kilitleri kapat"} disabled={!!busy} onPress={() => void act("all", "revoke_others", "Tüm kilitleri kapat", "Senin bu oturumun dışındaki bütün açık panel kilitleri kapanır; herkes yeniden kod girer.")} /> : null}
      </View>

      <View style={{ borderColor: colors.line, borderRadius: 12, borderWidth: 1, overflow: "hidden" }}>
        {data.unlocks.length === 0 ? (
          <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "600", padding: 12 }}>Açık kilit yok.</Text>
        ) : data.unlocks.map((u, i) => (
          <View key={`${u.user_id}-${u.created_at}`} style={{ alignItems: "center", borderTopColor: colors.line, borderTopWidth: i ? 1 : 0, flexDirection: "row", flexWrap: "wrap", gap: 10, paddingHorizontal: 12, paddingVertical: 10 }}>
            <MaterialCommunityIcons name={u.mine ? "monitor-account" : "lock-open-variant-outline"} size={18} color={u.mine ? colors.primary : "#5B6B82"} />
            <View style={{ flexBasis: 180, flexGrow: 1, gap: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{`${u.name ?? "Adsız"}${u.mine ? " · bu oturum" : ""}`}</Text>
              <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600" }}>{`${ROLE[u.role] ?? u.role} · açıldı ${lockClock(u.created_at)} · biter ${lockClock(u.expires_at)}`}</Text>
            </View>
            {!u.mine ? <SmallAction icon="lock-outline" label={busy === `u${u.user_id}` ? "Kapatılıyor…" : "Kilidi kapat"} disabled={!!busy} onPress={() => void act(`u${u.user_id}`, "revoke_user", "Kilidi kapat", `${u.name ?? "Bu yönetici"} panele yeniden girmek için kod girmek zorunda kalır.`, u.user_id)} /> : null}
          </View>
        ))}
      </View>

      <View style={{ gap: 8 }}>
        <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "900" }}>Hatalı kod denemeleri <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "600" }}>· son 7 gün</Text></Text>
        {data.attempts.length === 0 ? (
          <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "600" }}>Hatalı deneme yok.</Text>
        ) : (
          <View style={{ borderColor: colors.line, borderRadius: 12, borderWidth: 1, overflow: "hidden" }}>
            {data.attempts.map((a, i) => (
              <View key={a.user_id} style={{ alignItems: "center", backgroundColor: a.locked_until ? "#FFF6F5" : "#FFFFFF", borderTopColor: colors.line, borderTopWidth: i ? 1 : 0, flexDirection: "row", flexWrap: "wrap", gap: 10, paddingHorizontal: 12, paddingVertical: 10 }}>
                <MaterialCommunityIcons name={a.locked_until ? "lock-alert-outline" : "alert-circle-outline"} size={18} color={a.locked_until ? colors.accent : colors.goldInk} />
                <View style={{ flexBasis: 180, flexGrow: 1, gap: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{a.name ?? "Bilinmeyen hesap"}</Text>
                  <Text style={{ color: a.locked_until ? colors.accent : colors.muted, fontSize: 11.5, fontWeight: "700" }}>{`${a.fails} hatalı deneme · son ${lockClock(a.last_at)}${a.locked_until ? ` · ${lockClock(a.locked_until)} kadar kilitli` : ""}`}</Text>
                </View>
                <SmallAction icon="lock-open-check-outline" label={busy === `a${a.user_id}` ? "Kaldırılıyor…" : "Sayacı sıfırla"} disabled={!!busy} onPress={() => void act(`a${a.user_id}`, "clear_attempts", "Deneme kilidini kaldır", `${a.name ?? "Bu hesabın"} hatalı deneme sayacı sıfırlanır ve kilidi kalkar.`, a.user_id)} />
              </View>
            ))}
          </View>
        )}
      </View>
      {msg ? <Text style={{ color: msg.ok ? "#15803D" : colors.accent, fontSize: 12.5, fontWeight: "700" }}>{msg.text}</Text> : null}
    </View>
  );
}

function SmallAction({ icon, label, onPress, disabled, danger }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  const fg = danger ? colors.accent : colors.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ alignItems: "center", backgroundColor: pressed ? "#F2F4F7" : "#FFFFFF", borderColor: danger ? "#F5C2BD" : colors.line, borderRadius: 8, borderWidth: 1, flexDirection: "row", gap: 6, minHeight: 34, opacity: disabled ? 0.55 : 1, paddingHorizontal: 11 })}>
      <MaterialCommunityIcons name={icon} size={15} color={fg} />
      <Text style={{ color: fg, fontSize: 12.5, fontWeight: "800" }}>{label}</Text>
    </Pressable>
  );
}
