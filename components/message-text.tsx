import { Platform, Text, type TextStyle, type StyleProp } from "react-native";
import { useRouter } from "expo-router";

import { colors } from "@/components/colors";
import { openUrlSafe } from "@/lib/link";

/**
 * Mesaj metni — bağlantı, e-posta ve telefon numaraları TIKLANIR (eskiden düz metindi; alıcı kopyala-yapıştır
 * yapmak zorundaydı). ortaksat.com bağlantıları uygulama içinde açılır.
 */
const TOKEN = /((?:https?:\/\/|www\.)[^\s<>"]+[^\s<>".,;:!?)\]'])|([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})|((?:\+?90[\s-]?)?0?5\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2})/gi;

type Part = { text: string; href?: string; internal?: string };

export function splitMessage(text: string): Part[] {
  const parts: Part[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const i = m.index ?? 0;
    if (i > last) parts.push({ text: text.slice(last, i) });
    const raw = m[0];
    if (m[1]) {
      const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      const internal = /^https?:\/\/(?:www\.)?ortaksat\.com(\/[^\s]*)?$/i.exec(url)?.[1] || (/^https?:\/\/(?:www\.)?ortaksat\.com\/?$/i.test(url) ? "/" : undefined);
      parts.push({ text: raw, href: url, internal });
    } else if (m[2]) parts.push({ text: raw, href: `mailto:${raw}` });
    else parts.push({ text: raw, href: `tel:${raw.replace(/[^\d+]/g, "")}` });
    last = i + raw.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

export function MessageText({ text, mine, style }: { text: string; mine: boolean; style?: StyleProp<TextStyle> }) {
  const router = useRouter();
  const parts = splitMessage(text);
  return (
    <Text selectable style={style}>
      {parts.map((p, i) => p.href ? (
        <Text
          key={i}
          accessibilityRole="link"
          onPress={() => { if (p.internal) router.push(p.internal as never); else void openUrlSafe(p.href!); }}
          style={{ textDecorationLine: "underline", fontWeight: "700", color: mine ? "#FFFFFF" : colors.primary, ...(Platform.OS === "web" ? { cursor: "pointer" } : null) } as TextStyle}
        >
          {p.text}
        </Text>
      ) : p.text)}
    </Text>
  );
}
