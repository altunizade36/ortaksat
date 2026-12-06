import { MaterialCommunityIcons } from "@/components/icons";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Platform, Pressable, Text, View } from "react-native";

import { colors } from "@/components/colors";
import { Sparkline } from "@/components/charts";

/**
 * Admin paneli ortak UI kiti — tek kart/kutu/tablo dili (mobil-öncelikli).
 * Dokunma hedefleri dar ekranda ≥40px; geniş masaüstünde daha sıkı (34px).
 * Sayılar HER ZAMAN çağıranın verdiği gerçek değerdir; bu dosya veri ÜRETMEZ.
 */

type IconName = keyof typeof MaterialCommunityIcons.glyphMap;

/** Geniş masaüstü mü? (admin kökünde bir kez sağlanır; her butonda ayrı ölçüm yapılmaz) */
export const AdminWideCtx = createContext<boolean>(false);

export const ADMIN_CARD = {
  backgroundColor: colors.surface,
  borderColor: colors.line,
  borderRadius: 16,
  borderWidth: 1,
  shadowColor: colors.primaryDark,
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.05,
  shadowRadius: 12
} as const;

/** Web'de iOS odak-yakınlaştırmasını önlemek için giriş alanı yazı boyutu 16. */
export const ADMIN_INPUT = {
  backgroundColor: colors.surfaceAlt,
  borderColor: colors.line,
  borderRadius: 10,
  borderWidth: 1,
  color: colors.ink,
  fontSize: 16,
  minHeight: 44,
  paddingHorizontal: 12
} as const;

export type ActionTone = "primary" | "neutral" | "danger" | "success" | "warning" | "soft";

const TONES: Record<ActionTone, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.primary, fg: "#FFFFFF", border: colors.primary },
  soft: { bg: colors.primarySoft, fg: colors.primaryDark, border: colors.primarySoft },
  neutral: { bg: colors.surface, fg: colors.ink, border: colors.line },
  danger: { bg: colors.accentSoft, fg: colors.accent, border: colors.accentSoft },
  success: { bg: colors.successSoft, fg: "#15803D", border: colors.successSoft },
  warning: { bg: colors.goldSoft, fg: colors.goldInk, border: colors.goldSoft }
};

/** Yönetim aksiyonu butonu: ≥40px (dar), meşgulken kilitli (çift gönderim yok). */
export function ActionButton({ label, icon, tone = "neutral", onPress, busy, disabled, accessibilityLabel }: { label: string; icon?: IconName; tone?: ActionTone; onPress: () => void; busy?: boolean; disabled?: boolean; accessibilityLabel?: string }) {
  const wide = useContext(AdminWideCtx);
  const t = TONES[tone];
  const off = !!busy || !!disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => ({ alignItems: "center", backgroundColor: t.bg, borderColor: t.border, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 6, justifyContent: "center", minHeight: wide ? 34 : 40, opacity: off ? 0.5 : pressed ? 0.8 : 1, paddingHorizontal: wide ? 11 : 13 })}
    >
      {icon ? <MaterialCommunityIcons name={busy ? "timer-sand" : icon} size={15} color={t.fg} /> : null}
      <Text numberOfLines={1} style={{ color: t.fg, fontSize: 12.5, fontWeight: "800" }}>{busy ? "İşleniyor…" : label}</Text>
    </Pressable>
  );
}

/** İstemci sayfalama: liste + sayfa boyutu → o sayfanın dilimi. resetKey değişince 1. sayfaya döner. */
export function usePager<T>(items: T[], pageSize: number, resetKey: string) {
  const [page, setPage] = useState(0);
  useEffect(() => { setPage(0); }, [resetKey]);
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const safe = Math.min(page, pages - 1);
  const slice = useMemo(() => items.slice(safe * pageSize, safe * pageSize + pageSize), [items, safe, pageSize]);
  return { page: safe, pages, slice, setPage, total: items.length, from: items.length ? safe * pageSize + 1 : 0, to: Math.min(items.length, (safe + 1) * pageSize) };
}

export function Pager({ page, pages, total, from, to, setPage }: { page: number; pages: number; total: number; from: number; to: number; setPage: (p: number) => void }) {
  if (total === 0 || pages <= 1) {
    return total > 0 ? <Text style={{ color: colors.subtle, fontSize: 11.5, fontVariant: ["tabular-nums"], fontWeight: "700", paddingTop: 10 }}>{total} kayıt</Text> : null;
  }
  const btn = (dir: -1 | 1) => {
    const off = dir === -1 ? page <= 0 : page >= pages - 1;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={dir === -1 ? "Önceki sayfa" : "Sonraki sayfa"}
        disabled={off}
        onPress={() => setPage(page + dir)}
        style={{ alignItems: "center", backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 4, height: 40, justifyContent: "center", opacity: off ? 0.4 : 1, paddingHorizontal: 12 }}
      >
        {dir === -1 ? <MaterialCommunityIcons name="chevron-left" size={18} color={colors.ink} /> : null}
        <Text style={{ color: colors.ink, fontSize: 12.5, fontWeight: "800" }}>{dir === -1 ? "Önceki" : "Sonraki"}</Text>
        {dir === 1 ? <MaterialCommunityIcons name="chevron-right" size={18} color={colors.ink} /> : null}
      </Pressable>
    );
  };
  return (
    <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "space-between", paddingTop: 12 }}>
      <Text style={{ color: colors.muted, fontSize: 12, fontVariant: ["tabular-nums"], fontWeight: "700" }}>{from}–{to} / {total} · sayfa {page + 1}/{pages}</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>{btn(-1)}{btn(1)}</View>
    </View>
  );
}

/** Nabız atan canlı göstergesi. tone: ok=yeşil (canlı), stale=altın (son yenileme başarısız), off=gri (duraklatıldı). */
export function LiveDot({ tone = "ok", size = 9 }: { tone?: "ok" | "stale" | "off"; size?: number }) {
  // Canlıyken dışa yayılan halka (radar) + sabit çekirdek; değilken düz nokta.
  const ring = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (tone !== "ok" || reduceFlag) { ring.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(ring, { toValue: 1, duration: 1600, useNativeDriver: Platform.OS !== "web" }));
    loop.start();
    return () => loop.stop();
  }, [tone, ring]);
  const bg = tone === "ok" ? colors.success : tone === "stale" ? colors.gold : colors.subtle;
  return (
    <View style={{ alignItems: "center", height: size, justifyContent: "center", width: size }}>
      {tone === "ok" ? (
        <Animated.View pointerEvents="none" style={{ backgroundColor: bg, borderRadius: 999, height: size, opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }), position: "absolute", transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }], width: size }} />
      ) : null}
      <View style={{ backgroundColor: bg, borderRadius: 999, height: size, width: size }} />
    </View>
  );
}

/** Yükleme iskeleti bloğu (nabız). Sayı uydurmaz — yalnız yer tutar. */
export function SkeletonBlock({ height, width, radius = 12, grow }: { height: number; width?: number | `${number}%`; radius?: number; grow?: boolean }) {
  const pulse = useRef(new Animated.Value(0.55)).current;
  useEffect(() => {
    if (Platform.OS === "web") return; // web: CSS ışıltısı
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.55, duration: 700, useNativeDriver: true })
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  const box = { backgroundColor: Platform.OS === "web" ? "#E9EEF5" : colors.line, borderRadius: radius, flexBasis: grow ? 140 : undefined, flexGrow: grow ? 1 : undefined, height, minWidth: grow ? 132 : undefined, width } as const;
  if (Platform.OS === "web") return <View dataSet={{ shimmer: "1" }} style={box} />;
  return <Animated.View style={{ ...box, opacity: pulse }} />;
}

export function RangeSwitch<T extends string | number>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<{ key: T; label: string }> }) {
  return (
    <View accessibilityRole="tablist" style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", padding: 3 }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable key={String(o.key)} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(o.key)} style={{ alignItems: "center", backgroundColor: on ? colors.primary : "transparent", borderRadius: 8, justifyContent: "center", minHeight: 34, minWidth: 48, paddingHorizontal: 10 }}>
            <Text style={{ color: on ? "#FFFFFF" : colors.muted, fontSize: 12, fontWeight: "800" }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export type Delta = { dir: "up" | "down" | "flat"; text: string };

/** Dönem karşılaştırması (gerçek iki değerden). Önceki dönem 0 ise yüzde UYDURULMAZ — mutlak fark gösterilir. */
export function deltaOf(current: number, previous: number): Delta {
  const c = Number.isFinite(current) ? current : 0;
  const p = Number.isFinite(previous) ? previous : 0;
  if (c === p) return { dir: "flat", text: "0" };
  if (p === 0) return { dir: "up", text: `+${new Intl.NumberFormat("tr-TR").format(Math.round(c))}` };
  const pct = Math.round(((c - p) / p) * 100);
  if (pct === 0) return { dir: "flat", text: "≈%0" };
  return { dir: pct > 0 ? "up" : "down", text: `${pct > 0 ? "+" : "−"}%${Math.abs(pct)}` };
}

/**
 * Sayarak artan değer: "1.234", "₺12.500", "%45" gibi Türkçe gruplu TAM sayıları 0'dan hedefe sayar.
 * Ondalık/kısaltmalı ("₺1,2M") ya da sayı olmayan değerler olduğu gibi yazılır (yanlış ara değer gösterilmez).
 */
export function CountUp({ value, style, wrap }: { value: string; style?: object; wrap?: boolean }) {
  // İlk çizimde 0'dan, sonraki güncellemelerde (30 sn'lik canlı yenileme) ESKİ değerden yeniye akar.
  const m = /^([^\d]*)(\d{1,3}(?:\.\d{3})*|\d+)([^\d,]*)$/.exec(value);
  const target = m ? Number(m[2].replace(/\./g, "")) : null;
  const [shown, setShown] = useState<number | null>(target == null ? null : reduceMotionNow() ? target : 0);
  const from = useRef<number>(0);
  useEffect(() => {
    if (target == null) return;
    if (reduceMotionNow()) { setShown(target); return; }
    const start = from.current;
    if (start === target) { setShown(target); return; }
    let raf = 0; let t0 = 0;
    const dur = start === 0 ? 900 : 650;
    const tick = (now: number) => {
      if (!t0) t0 = now;
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(Math.round(start + (target - start) * e));
      if (k < 1) raf = requestAnimationFrame(tick); else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); from.current = target; };
  }, [target]);
  const lines = wrap ? undefined : 1;
  if (!m || shown == null) return <Text numberOfLines={lines} style={style}>{value}</Text>;
  const grouped = String(shown).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return <Text numberOfLines={lines} style={style}>{`${m[1]}${grouped}${m[3]}`}</Text>;
}

let reduceFlag = false;
AccessibilityInfo.isReduceMotionEnabled?.().then((v) => { reduceFlag = v; }).catch(() => {});
function reduceMotionNow() { return reduceFlag; }

/** Değer değişince (ilk çizim hariç) kartı kısa süre vurgular: canlı yenilemede neyin değiştiği görünür. */
function useChangeFlash(value: string | null) {
  const flash = useRef(new Animated.Value(0)).current;
  const prev = useRef(value);
  useEffect(() => {
    if (prev.current !== null && value !== null && prev.current !== value && !reduceFlag) {
      flash.setValue(1);
      Animated.timing(flash, { toValue: 0, duration: 1400, useNativeDriver: false }).start();
    }
    prev.current = value;
  }, [value, flash]);
  return flash;
}

/**
 * KPI kutusu — beyaz kart, marka mavisi ikon çipi, değer + etiket + (varsa) dönem farkı.
 * value null ise "—" + "veri yok" gösterir (sayı uydurulmaz).
 * goodWhenDown: şikayet/bekleyen iş gibi "azalması iyi" metriklerde renk ters çevrilir.
 */
export function KpiTile({ label, value, sub, icon, delta, deltaLabel, tone = "brand", onPress, live, goodWhenDown, spark }: { label: string; value: string | null; sub?: string; icon: IconName; delta?: Delta; deltaLabel?: string; tone?: "brand" | "danger" | "warning" | "success"; onPress?: () => void; live?: boolean; goodWhenDown?: boolean; spark?: number[] }) {
  const chip = tone === "danger" ? { bg: colors.accentSoft, fg: colors.accent } : tone === "warning" ? { bg: colors.goldSoft, fg: colors.goldInk } : tone === "success" ? { bg: colors.successSoft, fg: "#15803D" } : { bg: colors.primarySoft, fg: colors.primary };
  const good = delta ? (delta.dir === "flat" ? null : (delta.dir === "up") !== !!goodWhenDown) : null;
  const flash = useChangeFlash(value);
  const dFg = good == null ? colors.muted : good ? "#15803D" : colors.accent;
  const dBg = good == null ? colors.surfaceAlt : good ? colors.successSoft : colors.accentSoft;
  const showSpark = !!spark && spark.length > 1 && spark.some((v) => v > 0);
  const [sparkW, setSparkW] = useState(0);
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={`${label}: ${value ?? "veri yok"}`}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({ ...ADMIN_CARD, borderColor: (pressed || hovered) && onPress ? colors.primary : colors.line, shadowOpacity: hovered && onPress ? 0.12 : 0.05, transform: [{ translateY: hovered && onPress ? -2 : 0 }], flexBasis: 140, flexGrow: 1, flexShrink: 1, gap: 8, maxWidth: 360, minWidth: 132, padding: 14 })}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: 8, justifyContent: "space-between" }}>
        <View style={{ alignItems: "center", backgroundColor: chip.bg, borderRadius: 10, height: 34, justifyContent: "center", width: 34 }}>
          <MaterialCommunityIcons name={icon} size={18} color={chip.fg} />
        </View>
        {live ? (
          <View style={{ alignItems: "center", backgroundColor: colors.successSoft, borderRadius: 999, flexDirection: "row", gap: 5, paddingHorizontal: 8, paddingVertical: 3 }}>
            <LiveDot size={6} />
            <Text style={{ color: "#15803D", fontSize: 10, fontWeight: "900" }}>CANLI</Text>
          </View>
        ) : delta ? (
          <View style={{ alignItems: "center", backgroundColor: dBg, borderRadius: 999, flexDirection: "row", gap: 2, paddingHorizontal: 7, paddingVertical: 3 }}>
            <MaterialCommunityIcons name={delta.dir === "up" ? "arrow-up" : delta.dir === "down" ? "arrow-down" : "minus"} size={12} color={dFg} />
            <Text style={{ color: dFg, fontSize: 11, fontVariant: ["tabular-nums"], fontWeight: "900" }}>{delta.text}</Text>
          </View>
        ) : null}
      </View>
      <Animated.View pointerEvents="none" style={{ backgroundColor: chip.fg, borderRadius: 16, bottom: 0, left: 0, opacity: flash.interpolate({ inputRange: [0, 1], outputRange: [0, 0.09] }), position: "absolute", right: 0, top: 0 }} />
      {/* Rakam KENDİ satırında ve asla kırpılmaz (eskiden eğilim çizgisi yanına sıkışıp "4.." yapıyordu). */}
      {value == null ? <Text style={{ color: colors.subtle, fontSize: 24, fontWeight: "900" }}>—</Text> : <CountUp wrap value={value} style={{ color: colors.ink, fontSize: 24, fontVariant: ["tabular-nums"], fontWeight: "900", letterSpacing: -0.5 }} />}
      <View style={{ gap: 2 }}>
        <Text numberOfLines={2} style={{ color: colors.ink, fontSize: 12.5, fontWeight: "800", lineHeight: 16 }}>{label}</Text>
        <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 11, fontWeight: "600", lineHeight: 15 }}>{value == null ? "veri yok" : delta && deltaLabel ? deltaLabel : sub ?? " "}</Text>
        {value != null && delta && deltaLabel && sub ? <Text numberOfLines={2} style={{ color: colors.subtle, fontSize: 11, fontWeight: "600", lineHeight: 15 }}>{sub}</Text> : null}
      </View>
      {showSpark ? (
        <View onLayout={(e) => setSparkW(Math.round(e.nativeEvent.layout.width))} style={{ marginTop: "auto", width: "100%" }}>
          {sparkW > 0 ? <Sparkline values={spark!} color={chip.fg} width={sparkW} height={30} /> : <View style={{ height: 30 }} />}
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * Grafik kartı: başlık + (opsiyonel) sağ kontrol + içerik.
 * basis verilirse kart bir SATIR-SARMA (row-wrap) kabında yan yana dizilir.
 * basis verilmezse blok karttır — sütun kabında flexBasis YÜKSEKLİK olacağı için hiç uygulanmaz.
 */
export function ChartCard({ title, meta, right, children, basis, grow = 1 }: { title: string; meta?: string; right?: ReactNode; children: ReactNode; basis?: number; grow?: number }) {
  return (
    <View style={{ ...ADMIN_CARD, ...(basis != null ? { flexBasis: basis, flexGrow: grow, flexShrink: 1 } : null), gap: 12, maxWidth: "100%", minWidth: 0, padding: 16 }}>
      <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "space-between" }}>
        <View style={{ flexShrink: 1, gap: 2, minWidth: 0 }}>
          <Text style={{ color: colors.ink, fontSize: 15, fontWeight: "900" }}>{title}</Text>
          {meta ? <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600" }}>{meta}</Text> : null}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

/** Grafik içi dürüst boş durum. */
export function NoData({ text = "Veri yok" }: { text?: string }) {
  return (
    <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderRadius: 12, gap: 6, justifyContent: "center", minHeight: 96, padding: 14 }}>
      <MaterialCommunityIcons name="chart-box-outline" size={20} color={colors.subtle} />
      <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "700", textAlign: "center" }}>{text}</Text>
    </View>
  );
}

