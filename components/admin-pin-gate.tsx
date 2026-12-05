import { MaterialCommunityIcons } from "@/components/icons";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, Modal, Platform, Pressable, Text, TextInput, View, type TextInputInstance } from "react-native";
import { useRouter } from "expo-router";

import { colors } from "@/components/colors";
import { adminLock, adminUnlock, adminUnlockStatus, lockClock, pinErrorText, type PinStatus } from "@/lib/admin-pin";

/**
 * YÖNETİCİ KODU KAPISI: panel içeriği yalnız sunucu "kilit açık" dediğinde çizilir.
 * Kilit 8 saat sürer ve oturuma bağlıdır; süre dolunca (dakikada bir denetlenir) kapı yeniden açılır.
 * Not: asıl koruma sunucudadır (is_admin() kilit ister) — bu ekran onu görünür kılar.
 */
type GateCtx = { lock: () => void; expiresAt: string | null; active: boolean };
const Ctx = createContext<GateCtx>({ lock: () => {}, expiresAt: null, active: false });
export const useAdminGate = () => useContext(Ctx);

/** 6 haneli kod kutuları (tek gizli alan; kutular yalnız görünüm). */
export function PinInput({ value, onChange, onSubmit, error, autoFocus = true, disabled }: { value: string; onChange: (v: string) => void; onSubmit?: (v: string) => void; error?: boolean; autoFocus?: boolean; disabled?: boolean }) {
  const ref = useRef<TextInputInstance>(null);
  const shake = useRef(new Animated.Value(0)).current;
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!error) return;
    Animated.sequence([10, -10, 7, -7, 3, 0].map((v) => Animated.timing(shake, { toValue: v, duration: 55, useNativeDriver: Platform.OS !== "web" }))).start();
  }, [error, shake]);
  return (
    <Pressable accessibilityRole="none" onPress={() => ref.current?.focus()}>
      <Animated.View style={{ flexDirection: "row", gap: 10, justifyContent: "center", transform: [{ translateX: shake }] }}>
        {Array.from({ length: 6 }).map((_, i) => {
          const filled = i < value.length;
          const current = focused && i === Math.min(value.length, 5);
          return (
            <View key={i} style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: error ? colors.accent : current ? colors.primary : filled ? "#98A2B3" : colors.line, borderRadius: 12, borderWidth: current || error ? 2 : 1.5, height: 54, justifyContent: "center", width: 44 }}>
              {filled ? <View style={{ backgroundColor: colors.ink, borderRadius: 999, height: 12, width: 12 }} /> : null}
            </View>
          );
        })}
      </Animated.View>
      <TextInput
        ref={ref}
        value={value}
        editable={!disabled}
        autoFocus={autoFocus}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChangeText={(t) => {
          const v = t.replace(/\D/g, "").slice(0, 6);
          onChange(v);
          if (v.length === 6) onSubmit?.(v);
        }}
        keyboardType="number-pad"
        inputMode="numeric"
        textContentType="oneTimeCode"
        autoComplete="off"
        secureTextEntry
        maxLength={6}
        accessibilityLabel="Yönetici kodu"
        // Görünmez ama odaklanabilir (kutuların üstünde; dokunma kutulara gider).
        style={{ height: 54, left: 0, opacity: 0, position: "absolute", right: 0, top: 0, ...(Platform.OS === "web" ? ({ caretColor: "transparent" } as object) : null) }}
      />
    </Pressable>
  );
}

export function AdminPinGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [status, setStatus] = useState<PinStatus | "missing" | "loading">("loading");
  const [pin, setPin] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [errTick, setErrTick] = useState(0);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const s = await adminUnlockStatus();
    setStatus(s ?? { staff: true, unlocked: false, expiresAt: null, lockedUntil: null });
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  // Süre dolunca kapı kendiliğinden geri gelir.
  useEffect(() => {
    if (status === "loading" || status === "missing" || !status?.unlocked) return;
    const t = setInterval(() => { void refresh(); }, 60_000);
    return () => clearInterval(t);
  }, [status, refresh]);

  const submit = useCallback(async (v: string) => {
    if (busy || v.length !== 6) return;
    setBusy(true); setErr(null);
    const r = await adminUnlock(v);
    setBusy(false);
    if (r.ok) { setPin(""); await refresh(); return; }
    setPin("");
    setErr(pinErrorText(r));
    setErrTick((n) => n + 1);
    if (r.error === "missing") setStatus("missing");
  }, [busy, refresh]);

  const lock = useCallback(() => { void adminLock().then(refresh); }, [refresh]);

  // Kod sistemi sunucuda yoksa (geçiş uygulanmadan önce) panel eskisi gibi açılır.
  if (status === "missing") return <Ctx.Provider value={{ lock: () => {}, expiresAt: null, active: false }}>{children}</Ctx.Provider>;
  if (status !== "loading" && status?.unlocked) return <Ctx.Provider value={{ lock, expiresAt: status.expiresAt, active: true }}>{children}</Ctx.Provider>;

  const locked = status !== "loading" && status?.lockedUntil;
  return (
    <View style={{ alignItems: "center", backgroundColor: "#F3F6FB", flex: 1, justifyContent: "center", padding: 20 }}>
      <View style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 20, borderWidth: 1, gap: 14, maxWidth: 420, paddingHorizontal: 24, paddingVertical: 28, shadowColor: "#0B1F4D", shadowOffset: { width: 0, height: 18 }, shadowOpacity: 0.1, shadowRadius: 40, width: "100%" }}>
        <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 999, height: 60, justifyContent: "center", width: 60 }}>
          <MaterialCommunityIcons name="shield-lock-outline" size={30} color={colors.primary} />
        </View>
        <View style={{ alignItems: "center", gap: 5 }}>
          <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 20, fontWeight: "900" }}>Yönetici kodu</Text>
          <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600", lineHeight: 19, textAlign: "center" }}>Yönetim paneline girmek için 6 haneli yönetici kodunu gir. Kilit bu cihazda 8 saat açık kalır.</Text>
        </View>
        {status === "loading" ? (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: 14 }} />
        ) : (
          <>
            <PinInput key={errTick} value={pin} onChange={(v) => { setPin(v); if (err) setErr(null); }} onSubmit={(v) => void submit(v)} error={!!err} disabled={busy || !!locked} />
            {busy ? <ActivityIndicator color={colors.primary} /> : null}
            {err || locked ? (
              <View style={{ alignItems: "center", backgroundColor: "#FDECEA", borderRadius: 10, flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 9 }}>
                <MaterialCommunityIcons name="alert-circle-outline" size={16} color="#B42318" />
                <Text style={{ color: "#B42318", flexShrink: 1, fontSize: 12.5, fontWeight: "700" }}>{err ?? `Çok fazla hatalı deneme. ${lockClock(status?.lockedUntil)} sonrasına kadar kilitli.`}</Text>
              </View>
            ) : null}
          </>
        )}
        <View style={{ alignItems: "center", flexDirection: "row", gap: 6, marginTop: 4 }}>
          <MaterialCommunityIcons name="lock-outline" size={13} color={colors.subtle} />
          <Text style={{ color: colors.subtle, fontSize: 11.5, fontWeight: "600" }}>5 hatalı denemede 15 dakika kilitlenir; her deneme kayda geçer.</Text>
        </View>
        <Pressable accessibilityRole="link" onPress={() => router.replace("/")} hitSlop={8}>
          <Text style={{ color: colors.primary, fontSize: 13, fontWeight: "800" }}>Siteye dön</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Kritik işlemden önce kodu yeniden sorar: const [el, ask] = usePinPrompt(); const pin = await ask("…"). */
export function usePinPrompt(): [ReactNode, (title: string, body?: string) => Promise<string | null>] {
  const [req, setReq] = useState<{ title: string; body?: string } | null>(null);
  const [pin, setPin] = useState("");
  const resolver = useRef<((v: string | null) => void) | null>(null);
  const ask = useCallback((title: string, body?: string) => new Promise<string | null>((resolve) => {
    resolver.current = resolve;
    setPin("");
    setReq({ title, body });
  }), []);
  const close = (v: string | null) => { resolver.current?.(v); resolver.current = null; setReq(null); setPin(""); };
  const el = (
    <Modal visible={!!req} transparent animationType="fade" onRequestClose={() => close(null)}>
      <Pressable onPress={() => close(null)} style={{ alignItems: "center", backgroundColor: "rgba(15,23,42,0.45)", flex: 1, justifyContent: "center", padding: 20 }}>
        <Pressable onPress={() => {}} style={{ alignItems: "center", backgroundColor: colors.surface, borderRadius: 18, gap: 14, maxWidth: 400, padding: 22, width: "100%" }}>
          <MaterialCommunityIcons name="shield-key-outline" size={28} color={colors.primary} />
          <View style={{ alignItems: "center", gap: 4 }}>
            <Text style={{ color: colors.ink, fontSize: 17, fontWeight: "900", textAlign: "center" }}>{req?.title}</Text>
            {req?.body ? <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "600", lineHeight: 18, textAlign: "center" }}>{req.body}</Text> : null}
          </View>
          {req ? <PinInput value={pin} onChange={setPin} onSubmit={(v) => close(v)} /> : null}
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Pressable accessibilityRole="button" onPress={() => close(null)} style={{ alignItems: "center", borderColor: colors.line, borderRadius: 10, borderWidth: 1, justifyContent: "center", minHeight: 40, paddingHorizontal: 18 }}>
              <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>Vazgeç</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={pin.length !== 6} onPress={() => close(pin)} style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 10, justifyContent: "center", minHeight: 40, opacity: pin.length === 6 ? 1 : 0.5, paddingHorizontal: 18 }}>
              <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "800" }}>Onayla</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
  return [el, ask];
}
