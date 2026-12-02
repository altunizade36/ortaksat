import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { colors } from "@/components/colors";
import { MaterialCommunityIcons } from "@/components/icons";
import { MobileSelect } from "@/components/mobile/ui";
import { getCategoryIcon } from "@/lib/categories";
import { getFormSchema, resolveFormKey, type CategoryNode, type FieldDef } from "@/lib/category-tree";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useIsWideWeb, useMounted } from "@/lib/layout";
import { districtsOfProvince, provinces } from "@/lib/locations";
import { isMobileApp } from "@/lib/mobile-app";
import { useStore } from "@/lib/use-store";

/**
 * KATEGORİ ARAMA PANELİ (Sahibinden düzeni) — her ana kategori sayfasında:
 *   sekme (ana kategorinin gerçek alt dalları) → 1. seviye (Emlak: İşlem · Vasıta: Marka · diğer: Alt kategori)
 *   → 2. seviye (Tür / Model) → il / ilçe → fiyat → kategoriye özgü filtreler → Ara.
 *
 * TEK KAYNAK: seviyeler kategori ağacından, filtreler İLAN VER formunun şemasından (getFormSchema) gelir.
 * Satıcının ilan verirken doldurduğu alan (ör. Yakıt, Vites, Oda sayısı, m²) aramada aynı anahtarla
 * filtrelenir; "Ara" Keşfet'e aynı ağaç yolu (cat) + attr/num ile gider → ilan ↔ arama ↔ filtre eş zamanlı.
 */
type TabDef = { label: string; title?: string; icon?: keyof typeof MaterialCommunityIcons.glyphMap };
const ROOT_TABS: Record<string, TabDef[]> = {
  // Emlak: Sahibinden'deki sekmeler, sırasıyla. Sekme içi işlem tipleri ağaçtan (Konut'ta Turistik Günlük
  // Kiralık + Devren Satılık; İşyeri'nde Devren Satılık/Kiralık; Arsa'da Kat Karşılığı Satılık…).
  Emlak: [
    { label: "Konut", icon: "home-outline" },
    { label: "İş Yeri", title: "İşyeri", icon: "storefront-outline" },
    { label: "Arsa / Arazi", title: "Arsa", icon: "terrain" },
    { label: "Bina", icon: "office-building-outline" },
    { label: "Devre Mülk", title: "Devremülk", icon: "calendar-clock-outline" },
    { label: "Turistik Tesis", icon: "palm-tree" },
    { label: "Oda / Yurt / Pansiyon", title: "Oda & Yurt", icon: "bed-outline" },
    { label: "Prefabrik / Tiny House / Konteyner", title: "Prefabrik", icon: "home-variant-outline" },
  ],
};
// Formdan aramaya taşınan filtreler (öncelik sırasıyla; şemada olanlar gösterilir).
const FACET_KEYS = ["rooms", "fuel", "gear", "bodyType", "condition", "heating", "furnished", "imarDurumu", "from"];
const RANGE_KEYS = ["year", "km", "grossM2", "m2", "totalFloors"];
const ANY = "Tümü";
const notOther = (n: CategoryNode) => n.label !== "Diğer";
const digits = (v: string) => v.replace(/[^\d]/g, "");

export function CategorySearchPanel({ trailKeys }: { trailKeys: string[] }) {
  const mounted = useMounted();
  const { categoryTree } = useStore();
  const isWideWeb = useIsWideWeb();
  const { language } = useLanguage();
  const router = useRouter();
  const root = useMemo(() => categoryTree.find((n) => n.key === trailKeys[0]), [categoryTree, trailKeys]);
  const tabs = useMemo(() => {
    if (!root?.children) return [] as Array<TabDef & { node: CategoryNode }>;
    const fixed = ROOT_TABS[root.label];
    if (fixed) return fixed.map((t) => ({ ...t, node: root.children!.find((c) => c.label === t.label)! })).filter((t) => t.node);
    return root.children.filter(notOther).map((node): TabDef & { node: CategoryNode } => ({ label: node.label, node }));
  }, [root]);

  const [tabKey, setTabKey] = useState(() => trailKeys[1] ?? "");
  const tab = tabs.find((t) => t.node.key === tabKey) ?? tabs[0];
  const level1 = (tab?.node.children ?? []).filter(notOther);
  const [l1Key, setL1Key] = useState(() => trailKeys[2] ?? "");
  const l1 = level1.find((n) => n.key === l1Key) ?? (root?.label === "Emlak" ? level1[0] : undefined); // Emlak'ta işlem tipi zorunlu (Satılık varsayılan)
  const level2 = (l1?.children ?? []).filter(notOther);
  const [l2Key, setL2Key] = useState(() => trailKeys[3] ?? "");
  const l2 = level2.find((n) => n.key === l2Key);
  const [provinceName, setProvinceName] = useState("");
  const [districtName, setDistrictName] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [facets, setFacets] = useState<Record<string, string>>({});
  const [ranges, setRanges] = useState<Record<string, { min: string; max: string }>>({});

  const province = provinces.find((p) => p.name === provinceName);
  const districtList = useMemo(() => districtsOfProvince(province?.id), [province?.id]);
  const district = districtList.find((d) => d.name === districtName);

  const path = useMemo(() => [root, tab?.node, l1, l2].filter(Boolean) as CategoryNode[], [root, tab, l1, l2]);
  const schema = useMemo(() => (path.length > 1 ? getFormSchema(resolveFormKey(path)) : undefined), [path]);
  const facetFields = useMemo(() => FACET_KEYS.map((k) => schema?.fields.find((f) => f.key === k && f.type === "select" && f.options?.length)).filter(Boolean).slice(0, 3) as FieldDef[], [schema]);
  const rangeFields = useMemo(() => RANGE_KEYS.map((k) => schema?.fields.find((f) => f.key === k && f.type === "number")).filter(Boolean).slice(0, 2) as FieldDef[], [schema]);

  // SSG'de bake edilmez (genişliğe göre düzen → hidrasyon #418); ilk mount'tan sonra çizilir.
  if (!mounted || !root || !tab) return null;

  const isEmlak = root.label === "Emlak";
  // "Marka / Model" yalnız Vasıta'da: orada 1. seviye gerçekten markadır (Otomobil › Renault › Clio). İkinci El'de
  // formda marka alanı olsa da 1. seviye ürün türüdür (Elektronik › Televizyon) → "Alt kategori / Tür".
  const hasBrand = root.label === "Vasıta";
  const l1Label = isEmlak ? "İşlem" : hasBrand ? "Marka" : "Alt kategori";
  const l2Label = isEmlak ? "Tür" : hasBrand ? "Model" : "Tür";
  const resetBelowTab = () => { setL1Key(""); setL2Key(""); setFacets({}); setRanges({}); };

  function search() {
    // UYGULAMA: liste ekranı MobileCatalogue — kategori adreste (/kategori/<en derin slug>), ölçütler `saved`
    // (lib/mobile-saved-search biçimi) ile taşınır. Web: Keşfet'e cat/attr/num parametreleri.
    if (isMobileApp) {
      const deepest = path[path.length - 1];
      const attrs: Record<string, string[]> = {};
      for (const f of facetFields) if (facets[f.key]) attrs[f.key] = [facets[f.key]];
      const rangesOut: Record<string, { min: string; max: string }> = {};
      for (const f of rangeFields) { const r = ranges[f.key]; if (r && (r.min || r.max)) rangesOut[f.key] = { min: r.min ?? "", max: r.max ?? "" }; }
      const saved = { mobile: { min: digits(minPrice), max: digits(maxPrice), loc: { provinceId: province?.id, districtId: province && district ? district.id : undefined }, attrs, ranges: rangesOut } };
      router.push({ pathname: "/kategori/[slug]", params: { slug: deepest.slug, saved: JSON.stringify(saved) } } as never);
      return;
    }
    const params: Record<string, string> = { cat: path.map((n) => n.key).join(">") };
    if (province) params.province = province.slug;
    if (province && district) params.district = district.slug;
    const mn = digits(minPrice), mx = digits(maxPrice);
    if (mn || mx) params.price = `${mn}-${mx}`;
    const attr: Record<string, string[]> = {};
    for (const f of facetFields) if (facets[f.key]) attr[f.key] = [facets[f.key]];
    if (Object.keys(attr).length) params.attr = JSON.stringify(attr);
    const num: Record<string, { min: string; max: string }> = {};
    for (const f of rangeFields) { const r = ranges[f.key]; if (r && (r.min || r.max)) num[f.key] = r; }
    if (Object.keys(num).length) params.num = JSON.stringify(num);
    router.push({ pathname: "/explore", params } as never);
  }

  const field = { flexBasis: isWideWeb ? 170 : 150, flexGrow: 1, minWidth: 0 } as const;
  const labelStyle = { color: colors.muted, fontSize: 12.5, fontWeight: "600", marginBottom: 6 } as const;
  const inputStyle = { backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 11, borderWidth: 1, color: colors.ink, flex: 1, fontSize: 15, minHeight: 44, minWidth: 0, paddingHorizontal: 12 } as const;
  const rangeBox = (label: string, min: string, max: string, onMin: (v: string) => void, onMax: (v: string) => void) => (
    <View key={label} style={field}>
      <Text style={labelStyle}>{label}</Text>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
        <TextInput accessibilityLabel={`${label} en az`} value={min} onChangeText={(v) => onMin(digits(v))} keyboardType="numeric" placeholder="Min" placeholderTextColor={colors.subtle} style={inputStyle} />
        <Text style={{ color: colors.subtle }}>–</Text>
        <TextInput accessibilityLabel={`${label} en çok`} value={max} onChangeText={(v) => onMax(digits(v))} keyboardType="numeric" placeholder="Max" placeholderTextColor={colors.subtle} style={inputStyle} />
      </View>
    </View>
  );

  return (
    <View testID="category-search-panel" style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 18, borderWidth: 1, overflow: "hidden" }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, backgroundColor: colors.surfaceAlt }} contentContainerStyle={{ gap: 4, paddingHorizontal: 8, paddingTop: 8 }}>
        {tabs.map((t) => {
          const active = t.node.key === tab.node.key;
          return (
            <Pressable key={t.node.key} accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={() => { setTabKey(t.node.key); resetBelowTab(); }} style={{ alignItems: "center", backgroundColor: active ? colors.surface : "transparent", borderColor: active ? colors.line : "transparent", borderBottomWidth: 0, borderTopLeftRadius: 12, borderTopRightRadius: 12, borderWidth: 1, flexDirection: "row", gap: 7, minHeight: 46, paddingHorizontal: 14 }}>
              <MaterialCommunityIcons name={t.icon ?? getCategoryIcon(t.node.label)} size={18} color={active ? colors.primary : colors.muted} />
              <Text numberOfLines={1} style={{ color: active ? colors.primaryDark : colors.muted, fontSize: 13.5, fontWeight: active ? "900" : "700" }}>{translateCopy(t.title ?? t.node.label, language)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={{ backgroundColor: colors.primary, height: 3 }} />

      <View style={{ gap: 12, padding: isWideWeb ? 16 : 12 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {level1.length ? (
            <View style={field}>
              <MobileSelect label={translateCopy(l1Label, language)} value={l1?.label ?? ANY} options={isEmlak ? level1.map((n) => n.label) : [ANY, ...level1.map((n) => n.label)]} onChange={(v) => { setL1Key(level1.find((n) => n.label === v)?.key ?? ""); setL2Key(""); setFacets({}); setRanges({}); }} />
            </View>
          ) : null}
          {level2.length ? (
            <View style={field}>
              <MobileSelect label={translateCopy(l2Label, language)} value={l2?.label ?? ANY} options={[ANY, ...level2.map((n) => n.label)]} onChange={(v) => setL2Key(level2.find((n) => n.label === v)?.key ?? "")} />
            </View>
          ) : null}
          <View style={field}>
            <MobileSelect label={translateCopy("İl", language)} value={provinceName || ANY} options={[ANY, ...provinces.map((p) => p.name)]} onChange={(v) => { setProvinceName(v === ANY ? "" : v); setDistrictName(""); }} />
          </View>
          <View style={field}>
            <MobileSelect label={translateCopy("İlçe", language)} value={districtName || ANY} disabled={!province} options={[ANY, ...districtList.map((d) => d.name)]} onChange={(v) => setDistrictName(v === ANY ? "" : v)} />
          </View>
        </View>

        <View style={{ alignItems: "flex-end", flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {rangeBox(translateCopy("Fiyat (TL)", language), minPrice, maxPrice, setMinPrice, setMaxPrice)}
          {rangeFields.map((f) => rangeBox(`${translateCopy(f.label, language)}${f.suffix ? ` (${f.suffix})` : ""}`, ranges[f.key]?.min ?? "", ranges[f.key]?.max ?? "",
            (v) => setRanges((r) => ({ ...r, [f.key]: { min: v, max: r[f.key]?.max ?? "" } })),
            (v) => setRanges((r) => ({ ...r, [f.key]: { min: r[f.key]?.min ?? "", max: v } }))))}
          {facetFields.map((f) => (
            <View key={f.key} style={field}>
              <MobileSelect label={translateCopy(f.label, language)} value={facets[f.key] || ANY} options={[ANY, ...(f.options ?? [])]} onChange={(v) => setFacets((s) => ({ ...s, [f.key]: v === ANY ? "" : v }))} />
            </View>
          ))}
          <Pressable accessibilityRole="button" accessibilityLabel={`${translateCopy(root.label, language)} ${translateCopy("ilanlarında ara", language)}`} onPress={search} style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 11, flexBasis: isWideWeb ? 150 : "100%", flexDirection: "row", flexGrow: isWideWeb ? 0 : 1, gap: 8, justifyContent: "center", minHeight: 46, paddingHorizontal: 22 }}>
            <MaterialCommunityIcons name="magnify" size={19} color="#FFFFFF" />
            <Text style={{ color: "#FFFFFF", fontSize: 14.5, fontWeight: "900" }}>{translateCopy("Ara", language)}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
