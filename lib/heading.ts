/**
 * Başlık seviyesi. React Native Web, `accessibilityRole="header"` olan HER metni seviye verilmezse
 * `<h1>` basar → yasal sayfalarda 17 H1 çıkıyordu (arama motoru ana konuyu seçemiyor, ekran okuyucu
 * başlık ağacı düz). Sayfa başlığı 1, bölüm / kart / pencere başlıkları 2 olmalı.
 * Kullanım: <Text accessibilityRole="header" {...headingLevel(2)}>…</Text> (uygulamada etkisiz, zararsız).
 */
export const headingLevel = (level: 1 | 2 | 3) => ({ role: "heading", "aria-level": level }) as Record<string, unknown>;
