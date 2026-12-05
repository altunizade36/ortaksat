import { MaterialCommunityIcons } from "@/components/icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Platform, Pressable, Text, TextInput, View } from "react-native";

import { colors } from "@/components/colors";
import { ADMIN_CARD, ADMIN_INPUT, ActionButton, SkeletonBlock } from "@/components/admin-kit";
import { supabase } from "@/lib/supabase";

/**
 * YÖNETİCİ İŞLEM KAYDI (2026-12-06): yönetim ekibinin yaptığı her değişiklik — kim, ne zaman, hangi kayıtta,
 * hangi alan neyden neye. Kaynak: admin_audit_log (yalnız sunucu yazar; kimse değiştiremez/silemez).
 * İstemci bu tabloya yazamaz; buradaki her satır gerçek bir sunucu kaydıdır.
 */
type FeedRow = { id: number; created_at: string; action: string; entity_type: string; entity_id: string | null; changes: Record<string, unknown>; actor_id: string | null; actor_role: string | null; actor_name: string };

const TABLE_LABEL: Record<string, { label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; tone: string }> = {
  profiles: { label: "Üye hesabı", icon: "account-cog-outline", tone: "#7C5CFC" },
  listings: { label: "İlan", icon: "file-document-outline", tone: "#2C82F6" },
  reviews: { label: "Yorum", icon: "star-outline", tone: "#E0A81E" },
  listing_questions: { label: "Soru-cevap", icon: "comment-question-outline", tone: "#17B3B3" },
  partner_requests: { label: "Ortak arama", icon: "account-search-outline", tone: "#17B3B3" },
  partnerships: { label: "Ortaklık", icon: "handshake-outline", tone: "#0F9D66" },
  reports: { label: "Şikâyet", icon: "flag-outline", tone: "#E4572E" },
  support_tickets: { label: "Destek talebi", icon: "lifebuoy", tone: "#2C82F6" },
  commissions: { label: "Komisyon", icon: "cash-multiple", tone: "#0F9D66" },
  account_deletion_requests: { label: "Hesap silme", icon: "account-remove-outline", tone: "#E4572E" },
  listing_quota_overrides: { label: "İlan sınırı", icon: "playlist-edit", tone: "#6B7280" },
  platform_settings: { label: "Site ayarları", icon: "cog-outline", tone: "#D6409F" },
  seo_settings: { label: "SEO", icon: "magnify-scan", tone: "#D6409F" },
  blog_posts: { label: "Blog", icon: "post-outline", tone: "#D6409F" },
  content_pages: { label: "Site içeriği", icon: "file-edit-outline", tone: "#D6409F" },
  categories: { label: "Kategori", icon: "shape-outline", tone: "#6B7280" },
  hidden_categories: { label: "Gizli kategori", icon: "eye-off-outline", tone: "#6B7280" },
  prohibited_keywords: { label: "Yasaklı kelime", icon: "text-box-remove-outline", tone: "#E4572E" },
  notifications: { label: "Toplu duyuru", icon: "bullhorn-outline", tone: "#2C82F6" }
};
const FIELD_LABEL: Record<string, string> = {
  role: "Rol", status: "Durum", deleted_at: "Silinme", removed_by_admin: "Yönetici kaldırdı", announcement: "Duyuru",
  announcement_active: "Duyuru açık", maintenance_mode: "Bakım modu", allow_signups: "Yeni kayıt", review_before_publish: "Yayın öncesi inceleme",
  require_email_verification: "E-posta doğrulama", apple_web_login: "Apple ile giriş (web)", ios_app_link: "App Store bağlantısı", ads_enabled: "Reklamlar",
  meta_title: "Başlık", meta_description: "Açıklama", noindex: "İndekslenmesin", title: "Başlık", max_open: "Açık ilan sınırı", max_per_category: "Kategori başına sınır", is_active: "Etkin"
};
const VALUE_LABEL: Record<string, string> = {
  user: "Üye", moderator: "Moderatör", admin: "Yönetici", super_admin: "Süper yönetici", active: "Aktif", suspended: "Askıda", deleted: "Silindi",
  pending: "Bekliyor", rejected: "Reddedildi", paused: "Duraklatıldı", sold: "Satıldı", archived: "Arşiv", closed: "Kapalı", open: "Açık",
  reviewing: "İnceleniyor", resolved: "Sonuçlandı", completed: "Tamamlandı", cancelled: "İptal", blocked: "Engellendi", paid: "Ödendi", approved: "Onaylandı",
  true: "Açık", false: "Kapalı"
};
const ROLE_LABEL: Record<string, string> = { super_admin: "Süper yönetici", admin: "Yönetici", moderator: "Moderatör" };

function verb(action: string): string {
  if (action === "broadcast.send") return "toplu duyuru gönderdi";
  if (action.endsWith(".delete")) return "sildi";
  if (action.endsWith(".insert")) return "ekledi";
  return "değiştirdi";
}
function val(v: unknown): string {
  if (v == null || v === "") return "boş";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return stamp(s);
  return VALUE_LABEL[s] ?? (s.length > 80 ? `${s.slice(0, 80)}…` : s);
}
const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
function stamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${String(d.getDate()).padStart(2, "0")} ${MONTHS[d.getMonth()]} ${d.getFullYear()} · ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "az önce";
  if (s < 3600) return `${Math.floor(s / 60)} dk önce`;
  if (s < 86400) return `${Math.floor(s / 3600)} sa önce`;
  return `${Math.floor(s / 86400)} gün önce`;
}
function summary(r: FeedRow): string[] {
  const c = r.changes || {};
  if (r.action === "broadcast.send") return [`"${val(c.title)}" · ${val(c.recipients)} alıcı${c.role ? ` · yalnız ${val(c.role)}` : ""}`];
  if ("deleted" in c || "created" in c) {
    const o = ((c.deleted ?? c.created) || {}) as Record<string, unknown>;
    const name = o.title ?? o.label ?? o.slug ?? o.path ?? o.keyword ?? o.category_key ?? o.question;
    return name ? [val(name)] : [];
  }
  return Object.entries(c).slice(0, 4).map(([k, v]) => {
    const ft = (v || {}) as { from?: unknown; to?: unknown };
    return `${FIELD_LABEL[k] ?? k}: ${val(ft.from)} → ${val(ft.to)}`;
  });
}

const PAGE = 40;
// Hermes'te toLocaleLowerCase yavaş (bkz. hermes-icu tuzağı) → Türkçe büyük harfler elle.
const trLower = (t: string) => t.replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase();

export function AdminAuditLogSection({ onOpenUser }: { onOpenUser?: (id: string) => void }) {
  const [rows, setRows] = useState<FeedRow[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [more, setMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<string>("all");

  const load = useCallback(async (offset: number, search: string) => {
    if (!supabase) { setRows([]); return; }
    setLoading(true);
    const { data, error } = await supabase.rpc("admin_audit_feed", { p_limit: PAGE, p_offset: offset, p_q: search || null });
    setLoading(false);
    if (error) {
      // İşlev henüz yoksa (geçiş uygulanmadı) dürüstçe söyle; başka hata = boş liste.
      if (error.code === "PGRST202" || /could not find the function|schema cache/i.test(error.message ?? "")) setMissing(true);
      setRows((r) => r ?? []);
      return;
    }
    const list = (Array.isArray(data) ? data : []) as FeedRow[];
    setMore(list.length === PAGE);
    setRows((prev) => (offset === 0 ? list : [...(prev ?? []), ...list]));
    setNow(Date.now());
  }, []);

  useEffect(() => { void load(0, term); }, [load, term]);
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 350); return () => clearTimeout(t); }, [q]);
  // Canlı: 30 sn'de bir ilk sayfa tazelenir (sekme gizliyken tarayıcı zaten yavaşlatır).
  useEffect(() => { const t = setInterval(() => { if (!q) void load(0, term); }, 30_000); return () => clearInterval(t); }, [load, term, q]);

  const types = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows ?? []) m.set(r.entity_type, (m.get(r.entity_type) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);
  const shown = (rows ?? []).filter((r) => filter === "all" || r.entity_type === filter);
  const today = (rows ?? []).filter((r) => now - new Date(r.created_at).getTime() < 86_400_000).length;
  const actors = new Set((rows ?? []).map((r) => r.actor_id)).size;

  if (missing) {
    return (
      <View style={{ ...ADMIN_CARD, alignItems: "flex-start", gap: 8, padding: 18 }}>
        <MaterialCommunityIcons name="shield-lock-outline" size={24} color={colors.primary} />
        <Text style={{ color: colors.ink, fontSize: 15, fontWeight: "900" }}>İşlem kaydı henüz etkin değil</Text>
        <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "600", lineHeight: 18 }}>Güvenlik güncellemesi veritabanına uygulandığında yönetim ekibinin her değişikliği (rol, durum, ilan, ayar, içerik) burada değiştirilemez şekilde listelenir.</Text>
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        <Mini icon="history" label="Yüklenen kayıt" value={rows ? String(rows.length) : "—"} />
        <Mini icon="calendar-today" label="Son 24 saat" value={rows ? String(today) : "—"} />
        <Mini icon="account-tie-outline" label="İşlem yapan yönetici" value={rows ? String(actors) : "—"} />
        <Mini icon="lock-outline" label="Değiştirilemez" value="Sunucu kaydı" />
      </View>

      <View style={{ ...ADMIN_CARD, gap: 12, padding: 14 }}>
        <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          <View style={{ alignItems: "center", flexBasis: 260, flexDirection: "row", flexGrow: 1, gap: 8, ...ADMIN_INPUT, minHeight: 40 }}>
            <MaterialCommunityIcons name="magnify" size={18} color={colors.muted} />
            <TextInput value={q} onChangeText={setQ} placeholder="Yönetici, işlem ya da kayıt no ara" placeholderTextColor={colors.subtle} style={{ color: colors.ink, flex: 1, fontSize: Platform.OS === "web" ? 14 : 16, minHeight: 38, ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null) }} />
          </View>
          <ActionButton tone="neutral" icon="refresh" label="Yenile" busy={loading} onPress={() => void load(0, term)} />
        </View>
        {types.length > 1 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {[["all", rows?.length ?? 0] as [string, number], ...types].map(([k, n]) => {
              const on = filter === k;
              return (
                <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setFilter(k)} style={{ alignItems: "center", backgroundColor: on ? colors.ink : colors.surface, borderColor: on ? colors.ink : colors.line, borderRadius: 999, borderWidth: 1, flexDirection: "row", gap: 5, paddingHorizontal: 11, paddingVertical: 5 }}>
                  <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12, fontWeight: "800" }}>{k === "all" ? "Tümü" : TABLE_LABEL[k]?.label ?? k}</Text>
                  <Text style={{ color: on ? "#C7D2FE" : colors.muted, fontSize: 11.5, fontWeight: "800" }}>{n}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {rows == null ? (
          <View style={{ gap: 8 }}>{[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} height={54} />)}</View>
        ) : shown.length === 0 ? (
          <View style={{ alignItems: "center", gap: 6, paddingVertical: 26 }}>
            <MaterialCommunityIcons name="shield-check-outline" size={26} color={colors.subtle} />
            <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "800" }}>{term ? "Aramaya uyan kayıt yok" : "Henüz yönetici işlemi yok"}</Text>
            <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "600", textAlign: "center" }}>Rol, durum, ilan, ayar ve içerik değişiklikleri yapıldıkça burada görünür.</Text>
          </View>
        ) : (
          <View>
            {shown.map((r, i) => <AuditRow key={r.id} r={r} index={i} now={now} first={i === 0} onOpenUser={onOpenUser} />)}
          </View>
        )}
        {rows && rows.length && more && filter === "all" ? (
          <View style={{ alignItems: "center", paddingTop: 4 }}>
            <ActionButton tone="soft" icon="chevron-down" label="Daha eski kayıtlar" busy={loading} onPress={() => void load(rows.length, term)} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function AuditRow({ r, index, now, first, onOpenUser }: { r: FeedRow; index: number; now: number; first: boolean; onOpenUser?: (id: string) => void }) {
  const meta = TABLE_LABEL[r.entity_type] ?? { label: r.entity_type, icon: "history" as const, tone: "#6B7280" };
  const lines = summary(r);
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 320, delay: Math.min(index, 12) * 28, useNativeDriver: Platform.OS !== "web" }).start();
  }, [fade, index]);
  const isUser = r.entity_type === "profiles" && r.entity_id;
  return (
    <Animated.View style={{ borderTopColor: colors.line, borderTopWidth: first ? 0 : 1, flexDirection: "row", gap: 12, opacity: fade, paddingVertical: 11, transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }}>
      <View style={{ alignItems: "center", backgroundColor: `${meta.tone}14`, borderRadius: 10, height: 34, justifyContent: "center", width: 34 }}>
        <MaterialCommunityIcons name={meta.icon} size={18} color={meta.tone} />
      </View>
      <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
        <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "700", lineHeight: 18 }}>
          <Text style={{ fontWeight: "900" }}>{r.actor_name}</Text>
          {r.actor_role && ROLE_LABEL[r.actor_role] ? <Text style={{ color: colors.muted, fontWeight: "600" }}>{` (${ROLE_LABEL[r.actor_role]})`}</Text> : null}
          {r.action === "broadcast.send" ? ` ${verb(r.action)}` : ` ${trLower(meta.label)} kaydını ${verb(r.action)}`}
        </Text>
        {lines.map((l) => <Text key={l} numberOfLines={2} style={{ color: colors.muted, fontSize: 12, fontWeight: "600", lineHeight: 16 }}>{l}</Text>)}
        <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Text style={{ color: colors.subtle, fontSize: 11, fontVariant: ["tabular-nums"], fontWeight: "700" }}>{stamp(r.created_at)} · {ago(r.created_at, now)}</Text>
          {r.entity_id ? <Text selectable style={{ color: colors.subtle, fontSize: 11, fontWeight: "700" }}>#{r.entity_id.slice(0, 8)}</Text> : null}
          {isUser && onOpenUser ? <Pressable accessibilityRole="link" onPress={() => onOpenUser(String(r.entity_id))}><Text style={{ color: colors.primary, fontSize: 11.5, fontWeight: "800" }}>Üyeyi aç</Text></Pressable> : null}
        </View>
      </View>
    </Animated.View>
  );
}

function Mini({ icon, label, value }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; value: string }) {
  return (
    <View style={{ ...ADMIN_CARD, alignItems: "center", flexBasis: 180, flexDirection: "row", flexGrow: 1, gap: 10, padding: 12 }}>
      <MaterialCommunityIcons name={icon} size={20} color={colors.primary} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: colors.ink, fontSize: 16, fontVariant: ["tabular-nums"], fontWeight: "900" }}>{value}</Text>
        <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11.5, fontWeight: "700" }}>{label}</Text>
      </View>
    </View>
  );
}
