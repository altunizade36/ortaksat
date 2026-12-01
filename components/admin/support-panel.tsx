import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { colors } from "@/components/colors";
import { MaterialCommunityIcons } from "@/components/icons";
import { EvidenceGallery } from "@/components/mobile/evidence";
import { SupportThread, type SupportReplyDraft } from "@/components/mobile/support-thread";
import { Alert } from "@/lib/alert";
import { makeUuid } from "@/lib/live-service";
import { supabase } from "@/lib/supabase";
import { showToast } from "@/lib/toast";

/**
 * YÖNETİM → DESTEK TALEPLERİ. Eskiden yönetimde destek talebi görme/yanıtlama yeri YOKTU: "Yanıtlandı" ve
 * "Tamamlandı" durumlarına yalnız elle SQL ile ulaşılıyordu, kullanıcı yanıt geldiğini de öğrenemiyordu.
 * Yanıt: support_messages'a yazılır (DB guard yönetici yazanı is_staff işaretler, talep "answered" olur);
 * trg_notify_support_staff_reply talep sahibine bildirim düşer. Durum değişimi de bildirim üretir.
 * RLS: support_tickets / support_messages yöneticiye is_admin() ile açık; burada ek yetki yok.
 */
type TicketStatus = "open" | "reviewing" | "completed" | "rejected";
type Ticket = { id: string; user_id: string; subject: string; message: string; status: TicketStatus; category: string | null; attachments: string[] | null; answered: boolean | null; created_at: string; updated_at: string };
type Filter = "active" | "completed" | "rejected" | "all";

const PAGE = 30;
const STATUS_LABEL: Record<TicketStatus, string> = { open: "Açık", reviewing: "İnceleniyor", completed: "Tamamlandı", rejected: "Kapatıldı" };
const STATUS_TONE: Record<TicketStatus, { bg: string; ink: string }> = {
  open: { bg: colors.goldSoft, ink: colors.gold },
  reviewing: { bg: colors.primarySoft, ink: colors.primaryDark },
  completed: { bg: colors.successSoft, ink: colors.success },
  rejected: { bg: colors.surfaceAlt, ink: colors.muted },
};

function dateTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={{ alignItems: "center", backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.line, borderRadius: 999, borderWidth: 1, justifyContent: "center", minHeight: 40, paddingHorizontal: 14 }}>
      <Text style={{ color: on ? "#FFFFFF" : colors.ink, fontSize: 12.5, fontWeight: "800" }}>{label}</Text>
    </Pressable>
  );
}

export function AdminSupportPanel() {
  const [filter, setFilter] = useState<Filter>("active");
  const [rows, setRows] = useState<Ticket[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const drafts = useRef(new Map<string, SupportReplyDraft>());
  const gen = useRef(0);

  const load = useCallback(async (offset = 0) => {
    if (!supabase) return;
    const my = ++gen.current;
    setLoading(true);
    setError("");
    try {
      let q = supabase.from("support_tickets").select("id,user_id,subject,message,status,category,attachments,answered,created_at,updated_at", { count: "exact" })
        .order("updated_at", { ascending: false }).range(offset, offset + PAGE - 1);
      if (filter === "active") q = q.in("status", ["open", "reviewing"]);
      else if (filter !== "all") q = q.eq("status", filter);
      const { data, error: e, count } = await q;
      if (e) throw e;
      if (my !== gen.current) return;
      const list = (data ?? []) as Ticket[];
      setRows((old) => (offset ? [...old, ...list] : list));
      setTotal(count ?? list.length);
      const ids = Array.from(new Set(list.map((t) => t.user_id)));
      if (ids.length) {
        const { data: profs } = await supabase.from("profiles").select("id,full_name").in("id", ids);
        if (my === gen.current) setNames((old) => { const next = { ...old }; for (const p of (profs ?? []) as { id: string; full_name: string | null }[]) next[p.id] = p.full_name || "Kullanıcı"; return next; });
      }
    } catch {
      if (my === gen.current) setError("Destek talepleri yüklenemedi.");
    } finally {
      if (my === gen.current) setLoading(false);
    }
  }, [filter]);

  useEffect(() => { void load(0); }, [load]);

  function draftFor(id: string): SupportReplyDraft {
    let d = drafts.current.get(id);
    if (!d) { d = { body: "", photos: [], requestId: makeUuid(), uploaded: new Map() }; drafts.current.set(id, d); }
    return d;
  }

  async function setStatus(t: Ticket, status: TicketStatus) {
    if (!supabase || busy) return;
    setBusy(t.id);
    try {
      const { error: e } = await supabase.from("support_tickets").update({ status }).eq("id", t.id);
      if (e) throw e;
      setRows((old) => old.map((r) => (r.id === t.id ? { ...r, status } : r)));
      showToast(`Talep: ${STATUS_LABEL[status]}`);
    } catch {
      showToast("Durum güncellenemedi. Tekrar dene.", "info");
    } finally {
      setBusy(null);
    }
  }

  function confirmStatus(t: Ticket, status: TicketStatus) {
    if (status === "open" || status === "reviewing") { void setStatus(t, status); return; }
    Alert.alert(status === "completed" ? "Talep tamamlansın mı?" : "Talep kapatılsın mı?", "Kullanıcıya bildirim gider. Kapalı talebe yeni yanıt yazılamaz.", [
      { text: "Vazgeç", style: "cancel" },
      { text: status === "completed" ? "Tamamla" : "Kapat", style: status === "rejected" ? "destructive" : "default", onPress: () => void setStatus(t, status) },
    ]);
  }

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Chip label="Bekleyen" on={filter === "active"} onPress={() => setFilter("active")} />
        <Chip label="Tamamlanan" on={filter === "completed"} onPress={() => setFilter("completed")} />
        <Chip label="Kapatılan" on={filter === "rejected"} onPress={() => setFilter("rejected")} />
        <Chip label="Tümü" on={filter === "all"} onPress={() => setFilter("all")} />
        <Pressable accessibilityRole="button" accessibilityLabel="Listeyi yenile" onPress={() => void load(0)} style={{ alignItems: "center", justifyContent: "center", minHeight: 40, minWidth: 40 }}>
          <MaterialCommunityIcons name="refresh" size={20} color={colors.primaryDark} />
        </Pressable>
      </View>
      <Text style={{ color: colors.muted, fontSize: 12, fontWeight: "700" }}>{loading && !rows.length ? "Yükleniyor…" : `${total} talep`}</Text>
      {error ? (
        <View style={{ alignItems: "flex-start", gap: 8 }}>
          <Text accessibilityRole="alert" style={{ color: colors.accent, fontWeight: "700" }}>{error}</Text>
          <Chip label="Tekrar dene" on={false} onPress={() => void load(0)} />
        </View>
      ) : null}
      {!loading && !error && rows.length === 0 ? (
        <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600", paddingVertical: 12 }}>{filter === "active" ? "Bekleyen destek talebi yok." : "Bu görünümde talep yok."}</Text>
      ) : null}
      {rows.map((t) => {
        const open = openId === t.id;
        const tone = STATUS_TONE[t.status] ?? STATUS_TONE.open;
        const closed = t.status === "completed" || t.status === "rejected";
        return (
          <View key={t.id} style={{ backgroundColor: colors.surface, borderColor: open ? colors.primary : colors.line, borderRadius: 14, borderWidth: 1, overflow: "hidden" }}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${t.subject} talebi`} onPress={() => setOpenId(open ? null : t.id)} style={{ gap: 6, padding: 14 }}>
              <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                <Text numberOfLines={1} style={{ color: colors.ink, flex: 1, fontSize: 14, fontWeight: "900", minWidth: 0 }}>{t.subject}</Text>
                {t.status === "open" && !t.answered ? <View style={{ backgroundColor: colors.accent, borderRadius: 999, height: 8, width: 8 }} /> : null}
                <View style={{ backgroundColor: tone.bg, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 }}><Text style={{ color: tone.ink, fontSize: 11, fontWeight: "900" }}>{STATUS_LABEL[t.status] ?? t.status}</Text></View>
                <MaterialCommunityIcons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
              </View>
              <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12, fontWeight: "600" }}>
                {names[t.user_id] ?? "Kullanıcı"} · {t.category || "Diğer"} · {dateTime(t.created_at)}{t.answered ? " · yanıtlandı" : ""}
              </Text>
            </Pressable>
            {open ? (
              <View style={{ borderTopColor: colors.line, borderTopWidth: 1, gap: 12, padding: 14 }}>
                <Text selectable style={{ color: colors.ink, fontSize: 13.5, lineHeight: 21 }}>{t.message}</Text>
                {t.attachments?.length ? <EvidenceGallery paths={t.attachments} /> : null}
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {t.status !== "reviewing" && !closed ? <Chip label="İncelemeye al" on={false} onPress={() => confirmStatus(t, "reviewing")} /> : null}
                  {!closed ? <Chip label="Tamamlandı" on={false} onPress={() => confirmStatus(t, "completed")} /> : null}
                  {!closed ? <Chip label="Kapat" on={false} onPress={() => confirmStatus(t, "rejected")} /> : null}
                  {closed ? <Chip label="Yeniden aç" on={false} onPress={() => confirmStatus(t, "open")} /> : null}
                  {busy === t.id ? <Text style={{ color: colors.muted, fontSize: 12, alignSelf: "center" }}>Kaydediliyor…</Text> : null}
                </View>
                <SupportThread key={t.id} ticketId={t.id} closed={closed} draft={draftFor(t.id)} onDraftChange={() => {}} onSent={() => { setRows((old) => old.map((r) => (r.id === t.id ? { ...r, answered: true } : r))); showToast("Yanıt gönderildi; kullanıcıya bildirim gitti."); }} />
              </View>
            ) : null}
          </View>
        );
      })}
      {rows.length < total && !loading ? <Chip label="Daha fazla talep" on={false} onPress={() => void load(rows.length)} /> : null}
    </View>
  );
}
