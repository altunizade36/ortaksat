import { MaterialCommunityIcons } from "@/components/icons";
import { useState, type PropsWithChildren } from "react";
import { Pressable, Text, View } from "react-native";

import { colors } from "@/components/colors";

/** Vertical collapsible section (product detail: description, specs, delivery, FAQ). */
/** compact: dar yan panellerde (mesaj ayrıntıları) küçük başlık — 16/900 başlık orada orantısız duruyordu. */
export function Accordion({ title, icon, defaultOpen, compact, children }: PropsWithChildren<{ title: string; icon?: keyof typeof MaterialCommunityIcons.glyphMap; defaultOpen?: boolean; compact?: boolean }>) {
  const [open, setOpen] = useState(defaultOpen ?? false);
  return (
    <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 12, borderWidth: 1, overflow: "hidden" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={({ pressed }) => ({ alignItems: "center", flexDirection: "row", gap: 10, opacity: pressed ? 0.8 : 1, paddingHorizontal: compact ? 12 : 16, paddingVertical: compact ? 11 : 15 })}
      >
        {icon ? <MaterialCommunityIcons name={icon} size={compact ? 17 : 19} color={compact ? "#5B6B82" : colors.primaryDark} /> : null}
        <Text style={{ color: colors.ink, flex: 1, fontSize: compact ? 13.5 : 16, fontWeight: compact ? "700" : "900" }}>{title}</Text>
        <MaterialCommunityIcons name={open ? "chevron-up" : "chevron-down"} size={compact ? 19 : 22} color={colors.muted} />
      </Pressable>
      {open ? <View style={{ gap: compact ? 4 : 10, paddingBottom: compact ? 10 : 16, paddingHorizontal: compact ? 12 : 16 }}>{children}</View> : null}
    </View>
  );
}
