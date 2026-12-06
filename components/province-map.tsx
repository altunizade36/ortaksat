import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { Circle, G, Path, Text as SvgText } from "react-native-svg";
import { router } from "expo-router";
import { supabase } from "@/lib/supabase";
import { getProvince } from "@/lib/locations";
import { MAP_H, MAP_W, PROVINCE_COORDS, TURKEY_PATH, projectProvince } from "@/lib/province-coords";
import { SetFilters, SetSection } from "@/components/settings-kit";

type Row = { province_id: number; listings: number; partner_open: number };
const BRAND = "#0645C9";
const ORANGE = "#F97316";

/** İl haritası: 81 il soluk nokta, ilan olan iller sayıya göre büyüyen kabarcık. Dokununca o ilin ilanları açılır. */
export function ProvinceMap() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"all" | "partner">("all");

  useEffect(() => {
    let alive = true;
    void (async () => {
      if (!supabase) { setRows([]); return; }
      const { data, error: err } = await supabase.rpc("public_province_counts");
      if (!alive) return;
      if (err) { setError("Harita verisi yüklenemedi."); setRows([]); return; }
      setRows(((data ?? []) as Row[]).map((r) => ({ province_id: Number(r.province_id), listings: Number(r.listings), partner_open: Number(r.partner_open) })));
    })();
    return () => { alive = false; };
  }, []);

  const value = (r: Row) => (mode === "partner" ? r.partner_open : r.listings);
  const data = useMemo(() => (rows ?? []).filter((r) => value(r) > 0).sort((a, b) => value(b) - value(a)), [rows, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const max = Math.max(1, ...data.map(value));
  const total = data.reduce((s, r) => s + value(r), 0);
  const color = mode === "partner" ? ORANGE : BRAND;
  const open = (id: number) => { const p = getProvince(id); if (p) router.push(`/explore?province=${p.slug}` as never); };

  return (
    <View style={{ gap: 14, marginTop: 12 }}>
      <SetFilters
        items={[{ key: "all", label: "Tüm ilanlar" }, { key: "partner", label: "Ortaklığa açık" }]}
        value={mode}
        onChange={(k) => setMode(k as "all" | "partner")}
      />
      <View style={{ backgroundColor: "#F4F7FD", borderColor: "#E3E9F4", borderRadius: 16, borderWidth: 1, overflow: "hidden", padding: 8 }}>
        <View style={{ aspectRatio: MAP_W / MAP_H, width: "100%" }}>
          <Svg width="100%" height="100%" viewBox={`0 0 ${MAP_W} ${MAP_H}`}>
            <Path d={TURKEY_PATH} fill="#E1E9F8" stroke="#C3D1EC" strokeWidth={3} strokeLinejoin="round" />
            {Object.keys(PROVINCE_COORDS).map((k) => {
              const p = projectProvince(Number(k));
              return p ? <Circle key={`d${k}`} cx={p.x} cy={p.y} r={5} fill="#AEBBD3" /> : null;
            })}
            {[...data].reverse().map((r) => {
              const p = projectProvince(r.province_id);
              if (!p) return null;
              const rad = 10 + Math.sqrt(value(r) / max) * 34;
              return (
                <G key={`b${r.province_id}`}>
                  <Circle cx={p.x} cy={p.y} r={rad} fill={color} fillOpacity={0.72} stroke="#fff" strokeWidth={2} />
                  <SvgText x={p.x} y={p.y + 6} fontSize={rad > 18 ? 17 : 13} fontWeight="700" fill="#fff" textAnchor="middle">{String(value(r))}</SvgText>
                </G>
              );
            })}
          </Svg>
          {/* Dokunma alanları SVG dışında: react-native-svg web'de G/Circle onPress DOM'a bilinmeyen responder özellikleri basıyor. */}
          {data.map((r) => {
            const p = projectProvince(r.province_id);
            if (!p) return null;
            const rad = Math.max(16, 10 + Math.sqrt(value(r) / max) * 34);
            return (
              <Pressable
                key={`h${r.province_id}`}
                accessibilityRole="link"
                accessibilityLabel={`${getProvince(r.province_id)?.name ?? "İl"}: ${value(r)} ilan`}
                onPress={() => open(r.province_id)}
                style={{ aspectRatio: 1, borderRadius: 999, left: `${((p.x - rad) / MAP_W) * 100}%`, position: "absolute", top: `${((p.y - rad) / MAP_H) * 100}%`, width: `${((2 * rad) / MAP_W) * 100}%` }}
              />
            );
          })}
        </View>
      </View>
      {rows === null ? (
        <Text style={{ color: "#667085", fontSize: 13 }}>Yükleniyor…</Text>
      ) : error ? (
        <Text accessibilityRole="alert" style={{ color: "#B42318", fontSize: 13 }}>{error}</Text>
      ) : data.length === 0 ? (
        <Text style={{ color: "#667085", fontSize: 13 }}>Henüz bu filtrede ilan yok.</Text>
      ) : (
        <SetSection title={`${data.length} il · ${total} ilan`}>
          {data.map((r, i) => (
            <Pressable
              key={r.province_id}
              accessibilityRole="link"
              onPress={() => open(r.province_id)}
              style={{ alignItems: "center", borderTopColor: "#E9EDF3", borderTopWidth: i ? 1 : 0, flexDirection: "row", gap: 10, paddingHorizontal: 14, paddingVertical: 11 }}
            >
              <Text style={{ color: "#667085", fontSize: 12, fontWeight: "700", width: 22 }}>{i + 1}</Text>
              <Text numberOfLines={1} style={{ color: "#101828", flex: 1, fontSize: 14, fontWeight: "700", minWidth: 0 }}>{getProvince(r.province_id)?.name ?? `İl ${r.province_id}`}</Text>
              <View style={{ backgroundColor: "#EEF2FB", borderRadius: 6, height: 6, overflow: "hidden", width: 80 }}>
                <View style={{ backgroundColor: color, height: 6, width: `${Math.max(6, (value(r) / max) * 100)}%` }} />
              </View>
              <Text style={{ color: "#101828", fontSize: 13, fontWeight: "800", minWidth: 28, textAlign: "right" }}>{value(r)}</Text>
            </Pressable>
          ))}
        </SetSection>
      )}
    </View>
  );
}
