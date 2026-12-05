import { MaterialCommunityIcons } from "@/components/icons";
import { useEffect, useId, useRef, useState } from "react";
import { AccessibilityInfo, Text, View } from "react-native";
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Stop, Text as SvgText } from "react-native-svg";

import { colors } from "@/components/colors";

// Profesyonel grafik kiti (react-native-svg, web+native). dataviz ilkeleri: kategorik SABİT renk sırası,
// ince mark, recessive eksen/grid, legend ≥2 seri, tabular-nums metin ink-token'da (seri rengi değil).

// Kategorik palet — SABİT sıra (asla döngüsel değil). Marka-hizalı, birbirinden ayrık.
export const CAT = ["#0F9D66", "#7C5CFC", "#E0A81E", "#2C82F6", "#E4572E", "#17B3B3", "#D6409F", "#6B7280"];

export const money = (n: number) => (n >= 1_000_000 ? `₺${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `₺${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}B` : `₺${Math.round(n)}`);
const fmt = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${(n / 1000).toFixed(0)}B` : new Intl.NumberFormat("tr-TR").format(Math.round(n)));


// ---- GİRİŞ ANİMASYONU ----
// Grafik İLK çizildiğinde 0→1 ilerler (easeOutCubic). Veri 30 sn'de bir yenilenince TEKRAR oynamaz
// (titreme olmaz). "Hareketi azalt" açıksa doğrudan 1. requestAnimationFrame: web + native aynı.
let reduceMotion: boolean | null = null;
AccessibilityInfo.isReduceMotionEnabled?.().then((v) => { reduceMotion = v; }).catch(() => { reduceMotion = false; });
export function useGrow(duration = 900, delay = 0): number {
  const [t, setT] = useState(reduceMotion ? 1 : 0);
  const done = useRef(false);
  useEffect(() => {
    if (done.current || reduceMotion) { setT(1); return; }
    let raf = 0; let start = 0;
    const tick = (now: number) => {
      if (!start) start = now;
      const k = Math.min(1, Math.max(0, (now - start - delay) / duration));
      setT(1 - Math.pow(1 - k, 3));
      if (k < 1) raf = requestAnimationFrame(tick); else done.current = true;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [duration, delay]);
  return t;
}

/** Yumuşak eğri (monotone cubic, Fritsch–Carlson): tepe aşmaz → veri olmayan "hayalet" tepe çizmez. */
export function smoothPath(pts: Array<[number, number]>): string {
  const n = pts.length;
  if (n === 0) return "";
  if (n < 3) return pts.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join(" ");
  const dx: number[] = [], m: number[] = [], t: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; m[i] = dx[i] ? (pts[i + 1][1] - pts[i][1]) / dx[i] : 0; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], h = a * a + b * b;
    if (h > 9) { const k = 3 / Math.sqrt(h); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${pts[i][0] + h},${pts[i][1] + t[i] * h} ${pts[i + 1][0] - h},${pts[i + 1][1] - t[i + 1] * h} ${pts[i + 1][0]},${pts[i + 1][1]}`;
  }
  return d;
}

/** KPI kutusu için küçük eğilim çizgisi (eksen/etiket yok; yalnız şekil). */
export function Sparkline({ values, color = CAT[3], width = 96, height = 30 }: { values: number[]; color?: string; width?: number; height?: number }) {
  const g = useGrow(1000);
  const gid = `sp${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  if (values.length < 2) return null;
  const max = Math.max(1, ...values), min = Math.min(0, ...values);
  const x = (i: number) => 2 + ((width - 4) * i) / (values.length - 1);
  const y = (v: number) => height - 3 - ((v - min) / (max - min || 1)) * (height - 6) * g;
  const pts = values.map((v, i) => [x(i), y(v)] as [number, number]);
  const line = smoothPath(pts);
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={color} stopOpacity={0.25} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path d={`${line} L${x(values.length - 1)},${height} L${x(0)},${height} Z`} fill={`url(#${gid})`} />
      <Path d={line} fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={2.6} fill={color} />
    </Svg>
  );
}

/** Yüzde halkası (0–100): dolarak gelir; ortada değer. Oran kartları için. */
export function RingGauge({ pct, color = CAT[0], size = 54, stroke = 6, label }: { pct: number; color?: string; size?: number; stroke?: number; label?: string }) {
  const g = useGrow(1100);
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, pct)) * g;
  return (
    <View style={{ height: size, width: size }}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.line} strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${(c * p) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      <View style={{ alignItems: "center", bottom: 0, justifyContent: "center", left: 0, position: "absolute", right: 0, top: 0 }}>
        <Text style={{ color: colors.ink, fontSize: size > 60 ? 15 : 12, fontVariant: ["tabular-nums"], fontWeight: "900" }}>{label ?? `%${Math.round(p)}`}</Text>
      </View>
    </View>
  );
}

// ---- Çok-segmentli DONUT (referans: satış tipi / ödeme modu) ----
function polar(cx: number, cy: number, r: number, a: number) { const rad = ((a - 90) * Math.PI) / 180; return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) }; }
function arc(cx: number, cy: number, rO: number, rI: number, a0: number, a1: number) {
  const large = a1 - a0 > 180 ? 1 : 0;
  const oS = polar(cx, cy, rO, a1), oE = polar(cx, cy, rO, a0), iS = polar(cx, cy, rI, a0), iE = polar(cx, cy, rI, a1);
  return `M ${oS.x} ${oS.y} A ${rO} ${rO} 0 ${large} 0 ${oE.x} ${oE.y} L ${iS.x} ${iS.y} A ${rI} ${rI} 0 ${large} 1 ${iE.x} ${iE.y} Z`;
}
export function DonutChart({ data, size = 168, centerTop, centerBottom }: { data: Array<{ label: string; value: number; color?: string }>; size?: number; centerTop?: string; centerBottom?: string }) {
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  const g = useGrow(1000);
  const rO = size / 2, rI = size * 0.31, cx = size / 2, cy = size / 2;
  let acc = 0;
  const segs = total > 0 ? data.map((d, i) => { const frac = Math.max(0, d.value) / total; const a0 = acc * 360 * g; acc += frac; const a1 = acc * 360 * g; return { d, i, a0, a1: Math.min(a1, 359.999), frac }; }).filter((sg) => sg.a1 - sg.a0 > 0.05) : [];
  return (
    <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 14, justifyContent: "center" }}>
      <View style={{ height: size, width: size }}>
        <Svg width={size} height={size}>
          {total === 0 ? <Circle cx={cx} cy={cy} r={(rO + rI) / 2} stroke={colors.line} strokeWidth={rO - rI} fill="none" /> : null}
          {segs.map((s) => <Path key={s.i} d={arc(cx, cy, rO - 1, rI, s.a0, s.a1)} fill={s.d.color ?? CAT[s.i % CAT.length]} stroke={colors.surface} strokeWidth={segs.length > 1 ? 1.5 : 0} />)}
          <Circle cx={cx} cy={cy} r={rI} fill={colors.surface} />
        </Svg>
        <View style={{ alignItems: "center", bottom: 0, justifyContent: "center", left: 0, position: "absolute", right: 0, top: 0 }}>
          {centerTop ? <Text style={{ color: colors.ink, fontSize: 20, fontVariant: ["tabular-nums"], fontWeight: "900", letterSpacing: -0.5 }}>{centerTop}</Text> : null}
          {centerBottom ? <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "700" }}>{centerBottom}</Text> : null}
        </View>
      </View>
      <View style={{ gap: 7, minWidth: 120 }}>
        {data.map((d, i) => (
          <View key={d.label} style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
            <View style={{ backgroundColor: d.color ?? CAT[i % CAT.length], borderRadius: 4, height: 11, width: 11 }} />
            <Text numberOfLines={1} style={{ color: colors.ink, flex: 1, fontSize: 12.5, fontWeight: "700" }}>{d.label}</Text>
            <Text style={{ color: colors.muted, fontSize: 12, fontVariant: ["tabular-nums"], fontWeight: "900" }}>{total > 0 ? Math.round((Math.max(0, d.value) / total) * 100) : 0}%</Text>
          </View>
        ))}
      </View>
    </View>
  );
}


// ---- ÇİZGİ + ALAN grafiği (referans: lead generation / visits per month) ----
export function LineAreaChart({ points, color = CAT[0], height = 190, width = 560, valueFmt }: { points: Array<{ label: string; value: number }>; color?: string; height?: number; width?: number; valueFmt?: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const g = useGrow();
  const gid = `ag${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const max = niceMax(Math.max(4, ...points.map((p) => p.value)));
  const padL = 38, padB = 22, padT = 8, padR = 8;
  const plotW = width - padL - padR, plotH = height - padB - padT;
  const n = points.length;
  const x = (i: number) => padL + (n <= 1 ? plotW / 2 : (plotW * i) / (n - 1));
  const y = (v: number) => padT + plotH - (v / max) * plotH * g;
  const line = smoothPath(points.map((p, i) => [x(i), y(p.value)] as [number, number]));
  const area = `${line} L${x(n - 1)},${padT + plotH} L${x(0)},${padT + plotH} Z`;
  const ticks = 4;
  const vf = valueFmt ?? fmt;
  const onMove = (e: { nativeEvent?: { offsetX?: number; locationX?: number } }) => {
    const ox = e.nativeEvent?.offsetX ?? e.nativeEvent?.locationX;
    if (ox == null || n <= 1) return;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((ox - padL) / (plotW || 1)) * (n - 1)))));
  };
  const hx = hover != null ? x(hover) : 0;
  const tipLeft = hover != null ? Math.max(0, Math.min(width - 116, hx - 58)) : 0;
  return (
    <View style={{ position: "relative" }} onTouchStart={onMove} onTouchMove={onMove} {...({ onMouseMove: onMove, onMouseLeave: () => setHover(null) } as Record<string, unknown>)}>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={0.28} />
            <Stop offset="1" stopColor={color} stopOpacity={0.02} />
          </LinearGradient>
        </Defs>
        {Array.from({ length: ticks + 1 }).map((_, i) => {
          const gy = padT + (plotH * i) / ticks;
          return (
            <G key={i}>
              <Line x1={padL} y1={gy} x2={width - padR} y2={gy} stroke={colors.line} strokeWidth={1} opacity={i === ticks ? 1 : 0.5} />
              <SvgText x={padL - 6} y={gy + 3} fontSize={8.5} fontWeight="700" fill={colors.subtle} textAnchor="end">{vf((max * (ticks - i)) / ticks)}</SvgText>
            </G>
          );
        })}
        {n > 1 ? <Path d={area} fill={`url(#${gid})`} stroke="none" /> : null}
        <Path d={line} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {hover != null ? <Line x1={hx} y1={padT} x2={hx} y2={padT + plotH} stroke={colors.muted} strokeWidth={1} strokeDasharray="3 3" opacity={0.55} /> : null}
        {points.map((p, i) => <Circle key={i} cx={x(i)} cy={y(p.value)} r={hover === i ? 4.5 : n > 20 ? 0 : 3} fill={hover === i ? color : colors.surface} stroke={color} strokeWidth={2} />)}
        {points.map((p, i) => (n <= 14 || i % Math.ceil(n / 10) === 0) ? <SvgText key={`l${i}`} x={x(i)} y={height - 6} fontSize={8.5} fontWeight="800" fill={colors.muted} textAnchor="middle">{p.label}</SvgText> : null)}
      </Svg>
      {hover != null ? (
        <View pointerEvents="none" style={{ backgroundColor: colors.ink, borderRadius: 8, gap: 2, left: tipLeft, minWidth: 106, paddingHorizontal: 9, paddingVertical: 6, position: "absolute", top: 2 }}>
          <Text style={{ color: "rgba(255,255,255,0.82)", fontSize: 10, fontWeight: "700" }}>{points[hover]?.label}</Text>
          <Text style={{ color: "#FFFFFF", fontSize: 12.5, fontVariant: ["tabular-nums"], fontWeight: "900" }}>{vf(points[hover]?.value ?? 0)}</Text>
        </View>
      ) : null}
    </View>
  );
}

// ---- ÇOK-SERİLİ ÇİZGİ (aynı birim → TEK eksen; ör. aktif/kayıt/ilan trendi) ----
// dataviz: tek y-ekseni (3 seri de "sayı/gün"), legend zorunlu, recessive grid,
// ince 2px çizgi, tabular y-etiket, yalnız uç-noktada işaretçi (her noktada değil).
export function MultiLineChart({ labels, series, height = 200, width = 560, valueFmt }: { labels: string[]; series: Array<{ label: string; color: string; values: number[] }>; height?: number; width?: number; valueFmt?: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const g = useGrow();
  const gid = `ml${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const padL = 34, padB = 22, padT = 8, padR = 12;
  const plotW = width - padL - padR, plotH = height - padB - padT;
  const n = labels.length;
  const x = (i: number) => padL + (n <= 1 ? plotW / 2 : (plotW * i) / (n - 1));
  const y = (v: number) => padT + plotH - (v / max) * plotH * g;
  const ticks = 4;
  const vf = valueFmt ?? fmt;
  // Web hover: fareyle en yakın günü bul → crosshair + tooltip (dataviz interaktivite katmanı).
  const onMove = (e: { nativeEvent?: { offsetX?: number; locationX?: number } }) => {
    const ox = e.nativeEvent?.offsetX ?? e.nativeEvent?.locationX;
    if (ox == null || n <= 1) return;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((ox - padL) / (plotW || 1)) * (n - 1)))));
  };
  const hx = hover != null ? x(hover) : 0;
  const tipLeft = hover != null ? Math.max(0, Math.min(width - 138, hx - 68)) : 0;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
        {series.map((s) => <Legend key={s.label} color={s.color} label={s.label} />)}
      </View>
      <View style={{ position: "relative" }} {...({ onMouseMove: onMove, onMouseLeave: () => setHover(null) } as Record<string, unknown>)}>
        <Svg width={width} height={height}>
          {Array.from({ length: ticks + 1 }).map((_, i) => {
            const gy = padT + (plotH * i) / ticks;
            return (
              <G key={i}>
                <Line x1={padL} y1={gy} x2={width - padR} y2={gy} stroke={colors.line} strokeWidth={1} opacity={i === ticks ? 1 : 0.5} />
                <SvgText x={padL - 5} y={gy + 3} fontSize={8.5} fontWeight="700" fill={colors.subtle} textAnchor="end">{vf((max * (ticks - i)) / ticks)}</SvgText>
              </G>
            );
          })}
          {/* İlk seri (ana metrik) hafif dolgulu; diğerleri yalnız çizgi — üst üste binen dolgular okunmaz. */}
          {series[0] && n > 1 ? (
            <>
              <Defs>
                <LinearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={series[0].color} stopOpacity={0.16} />
                  <Stop offset="1" stopColor={series[0].color} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              <Path d={`${smoothPath(series[0].values.map((v, i) => [x(i), y(v)] as [number, number]))} L${x(n - 1)},${padT + plotH} L${x(0)},${padT + plotH} Z`} fill={`url(#${gid})`} />
            </>
          ) : null}
          {series.map((s) => (
            <Path key={s.label} d={smoothPath(s.values.map((v, i) => [x(i), y(v)] as [number, number]))} fill="none" stroke={s.color} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {hover != null ? (
            <G>
              <Line x1={hx} y1={padT} x2={hx} y2={padT + plotH} stroke={colors.muted} strokeWidth={1} strokeDasharray="3 3" opacity={0.55} />
              {series.map((s) => <Circle key={`h-${s.label}`} cx={hx} cy={y(s.values[hover] ?? 0)} r={4} fill={s.color} stroke={colors.surface} strokeWidth={1.5} />)}
            </G>
          ) : n > 0 ? series.map((s) => <Circle key={`m-${s.label}`} cx={x(n - 1)} cy={y(s.values[n - 1] ?? 0)} r={3} fill={colors.surface} stroke={s.color} strokeWidth={2} />) : null}
          {labels.map((lb, i) => (n <= 14 || i % Math.ceil(n / 10) === 0) ? <SvgText key={`x${i}`} x={x(i)} y={height - 6} fontSize={8.5} fontWeight="800" fill={colors.muted} textAnchor="middle">{lb}</SvgText> : null)}
        </Svg>
        {hover != null ? (
          <View pointerEvents="none" style={{ backgroundColor: colors.ink, borderRadius: 8, gap: 3, left: tipLeft, minWidth: 128, paddingHorizontal: 9, paddingVertical: 7, position: "absolute", top: 2 }}>
            <Text style={{ color: "#FFFFFF", fontSize: 10.5, fontWeight: "900" }}>{labels[hover]}</Text>
            {series.map((s) => (
              <View key={s.label} style={{ alignItems: "center", flexDirection: "row", gap: 5 }}>
                <View style={{ backgroundColor: s.color, borderRadius: 2, height: 8, width: 8 }} />
                <Text numberOfLines={1} style={{ color: "rgba(255,255,255,0.82)", flex: 1, fontSize: 10, fontWeight: "700" }}>{s.label}</Text>
                <Text style={{ color: "#FFFFFF", fontSize: 10.5, fontVariant: ["tabular-nums"], fontWeight: "900" }}>{vf(s.values[hover] ?? 0)}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}


// ---- Yatay bar (ranked). rank: sıra numarası göster; valueFmt: değer biçimi (ör. para) ----
export function HBarChart({ data, valueFmt, rank }: { data: Array<{ label: string; value: number; color?: string }>; valueFmt?: (n: number) => string; rank?: boolean }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const vf = valueFmt ?? fmt;
  const g = useGrow(800);
  return (
    <View style={{ gap: 9 }}>
      {data.map((d, i) => (
        <View key={`${d.label}-${i}`} style={{ gap: 4 }}>
          <View style={{ alignItems: "center", flexDirection: "row", gap: 7 }}>
            {rank ? <Text style={{ color: colors.subtle, fontSize: 10.5, fontVariant: ["tabular-nums"], fontWeight: "900", width: 14 }}>{i + 1}</Text> : null}
            <Text numberOfLines={1} style={{ color: colors.ink, flex: 1, fontSize: 12.5, fontWeight: "700" }}>{d.label}</Text>
            <Text style={{ color: colors.muted, fontSize: 12.5, fontVariant: ["tabular-nums"], fontWeight: "900" }}>{vf(d.value)}</Text>
          </View>
          <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: 999, height: 9, marginLeft: rank ? 21 : 0, overflow: "hidden" }}>
            <View style={{ backgroundColor: d.color ?? CAT[i % CAT.length], borderRadius: 999, height: 9, width: `${Math.max(3, Math.round((d.value / max) * 100 * g))}%` }} />
          </View>
        </View>
      ))}
    </View>
  );
}

// ---- Kendini ölçen (responsive) çizgi+alan sarmalayıcı — width'i onLayout'tan alır ----
export function ResponsiveLineArea(props: { points: Array<{ label: string; value: number }>; color?: string; height?: number; valueFmt?: (n: number) => string }) {
  const [w, setW] = useState(0);
  return (
    <View onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))} style={{ width: "100%" }}>
      {w > 0 ? <LineAreaChart {...props} width={w} /> : <View style={{ height: props.height ?? 190 }} />}
    </View>
  );
}

// ---- HUNİ (ortak-satış hunisi): daralan yatay barlar + adım-adım dönüşüm % ----
export function FunnelChart({ data, showRate = true }: { data: Array<{ label: string; value: number; color?: string }>; showRate?: boolean }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const g = useGrow(900);
  return (
    <View style={{ gap: 11 }}>
      {data.map((d, i) => {
        const w = Math.max(8, Math.round((d.value / max) * 100 * g));
        const prev = i === 0 ? d.value : data[i - 1].value;
        const rate = prev ? Math.round((d.value / prev) * 100) : 100;
        const color = d.color ?? CAT[i % CAT.length];
        return (
          <View key={`${d.label}-${i}`} style={{ gap: 5 }}>
            <View style={{ alignItems: "center", flexDirection: "row", gap: 8, justifyContent: "space-between" }}>
              <View style={{ alignItems: "center", flexDirection: "row", gap: 7, minWidth: 0 }}>
                <View style={{ backgroundColor: color, borderRadius: 3, height: 10, width: 10 }} />
                <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 12.5, fontWeight: "800" }}>{d.label}</Text>
              </View>
              <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                {showRate && i > 0 ? (
                  <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1 }}>
                    <Text style={{ color: colors.muted, fontSize: 10.5, fontVariant: ["tabular-nums"], fontWeight: "800" }}>%{rate}</Text>
                  </View>
                ) : null}
                <Text style={{ color: colors.ink, fontSize: 13, fontVariant: ["tabular-nums"], fontWeight: "900" }}>{fmt(d.value)}</Text>
              </View>
            </View>
            <View style={{ backgroundColor: colors.surfaceAlt, borderRadius: 7, height: 14, overflow: "hidden" }}>
              <View style={{ backgroundColor: color, borderRadius: 7, height: "100%", width: `${w}%` }} />
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 5 }}>
      <View style={{ backgroundColor: color, borderRadius: 3, height: 10, width: 10 }} />
      <Text style={{ color: colors.muted, fontSize: 11.5, fontWeight: "700" }}>{label}</Text>
    </View>
  );
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
}
