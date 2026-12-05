import { useEffect, useRef } from "react";
import { Animated, Platform } from "react-native";

import { MaterialCommunityIcons } from "@/components/icons";

/** Favori kalbinin dolu rengi (tüm kartlarda aynı kırmızı). */
export const FAVORITE_RED = "#E5254B";

/**
 * Favori kalbi: favorideyse DOLU kırmızı kalp, değilse boş kalp. Favoriye eklenince kısa bir
 * "zıplama" animasyonu oynar (büyük pazar yerlerindeki dokunma tepkisi). Yalnız durum değişince
 * oynar; ilk çizimde (sayfa açılırken zaten favori olanlarda) oynamaz.
 */
export function FavoriteHeart({ active, size, inactiveColor }: { active: boolean; size: number; inactiveColor: string }) {
  const scale = useRef(new Animated.Value(1)).current;
  const previous = useRef(active);
  useEffect(() => {
    if (previous.current === active) return;
    previous.current = active;
    scale.setValue(active ? 0.6 : 0.85);
    Animated.spring(scale, { toValue: 1, friction: 3, tension: 180, useNativeDriver: Platform.OS !== "web" }).start();
  }, [active, scale]);
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <MaterialCommunityIcons name={active ? "heart" : "heart-outline"} size={size} color={active ? FAVORITE_RED : inactiveColor} />
    </Animated.View>
  );
}
