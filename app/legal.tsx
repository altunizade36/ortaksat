import { MaterialCommunityIcons } from "@/components/icons";
import { Link, useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { Alert } from "@/lib/alert";
import { showToast } from "@/lib/toast";

import { Accordion } from "@/components/accordion";
import { AnchoredDropdown, useAnchor } from "@/components/anchored-dropdown";
import { colors } from "@/components/colors";
import { Seo } from "@/components/seo";
import { LegalDisclaimer } from "@/components/legal-disclaimer";
import { LegalLibrary } from "@/components/legal-library";
import { PressLink, SectionTitle } from "@/components/ui";
import { makeUuid } from "@/lib/live-service";
import { WebFooter } from "@/components/web-landing";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { SetBlock, SetButton, SetRow, SetSection } from "@/components/settings-kit";
import { useIsWideWeb } from "@/lib/layout";
import { useStore } from "@/lib/use-store";


/** Telefon görünümündeki kısa özet (başlık, açıklama). Tam metinler aşağıdaki kütüphanede. */
const LEGAL_SUMMARY: Array<[string, string]> = [
  ["Aracı platform", "OrtakSat ilan ve iletişim altyapısı sağlar; ödeme almaz, para tutmaz, kargo yapmaz. Ürün, fiyat, teslimat ve iade ilgili kullanıcıların sorumluluğundadır."],
  ["Komisyon", "İsteğe bağlıdır ve satıcı ile ortak arasındaki anlaşmaya dayanır; ödeme uygulama dışında yapılır, uygulama yalnız kaydı tutar."],
  ["Kişisel veriler (KVKK)", "Hesap, ilan, mesaj ve komisyon kayıtları hizmeti çalıştırmak, güvenliği sağlamak ve destek vermek için işlenir."],
  ["İlan kuralları", "Yanıltıcı fiyat, sahte ürün, spam ve yasaklı ürün incelemeye alınır; hesap ve ilan kısıtlanabilir."]
];

export default function LegalScreen() {
  const { language } = useLanguage();
  const legalParams = useLocalSearchParams<{ doc?: string }>();
  const initialDoc = typeof legalParams.doc === "string" ? legalParams.doc : undefined;
  const {
    authError,
    createSupportTicket,
    currentUser,
    recordLegalConsent
  } = useStore();
  const router = useRouter();
  const isWideWeb = useIsWideWeb();
  // Alanlar BOŞ başlar (eskiden hazır "Destek talebi / Merhaba…" metniyle anlamsız talepler gidiyordu).
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [category, setCategory] = useState("Genel");
  const [sending, setSending] = useState(false);
  const [sentOnce, setSentOnce] = useState(false);
  const sendLock = useRef(false);
  // Aynı talebin çift tıkla iki kez açılmaması: kimlik başarıya kadar sabit (sunucu tekrarında 23505).
  const ticketId = useRef(makeUuid());

  async function acceptAll() {
    const results = await Promise.all([
      recordLegalConsent("privacy"),
      recordLegalConsent("terms"),
      recordLegalConsent("kvkk"),
      recordLegalConsent("seller_rules")
    ]);
    if (results.every(Boolean)) showToast(translateCopy("Rıza kaydedildi — onayların canlı hesabına işlendi", language));
    else Alert.alert(translateCopy("Giriş gerekli", language), translateCopy("Rıza kaydı için e-posta ile giriş yapmalısın.", language));
  }

  async function sendSupport() {
    if (sendLock.current) return;
    // Doğrulama /support ekranıyla AYNI (konu ≥3, mesaj ≥20 karakter; sunucu sınırları 100 / 2000).
    if (subject.trim().length < 3) { Alert.alert(translateCopy("Konu eksik", language), translateCopy("Talebini kısaca özetleyen bir konu yaz (en az 3 karakter).", language)); return; }
    if (message.trim().length < 20) { Alert.alert(translateCopy("Mesaj çok kısa", language), translateCopy("Sorunu anlayabilmemiz için en az 20 karakterle anlat.", language)); return; }
    sendLock.current = true;
    setSending(true);
    try {
      const ok = await createSupportTicket(subject.trim().slice(0, 100), message.trim().slice(0, 2000), { id: ticketId.current, category });
      if (ok) {
        showToast(translateCopy("Destek talebin alındı. Yanıt gelince bildirim alacaksın.", language));
        setSubject(""); setMessage(""); setCategory("Genel"); setSentOnce(true);
        ticketId.current = makeUuid();
      } else Alert.alert(translateCopy("Gönderilemedi", language), translateCopy("Giriş yaptığından emin ol ve tekrar dene. Yazdıkların korunuyor.", language));
    } catch {
      Alert.alert(translateCopy("Gönderilemedi", language), translateCopy("Bağlantını kontrol edip tekrar dene. Yazdıkların korunuyor.", language));
    } finally {
      sendLock.current = false;
      setSending(false);
    }
  }

  // Hesap silme TEK ekranda yürür (/hesap-silme): neyin silindiği/saklandığı, 30 günlük süre,
  // kimlik doğrulama (şifre ya da yazılı onay) ve talebin iptali orada.
  function requestDeletion() {
    router.push("/hesap-silme" as never);
  }

  if (isWideWeb) {
    const faqs: Array<{ q: string; a: string }> = [
      { q: "OrtakSat komisyon oranları nasıl belirlenir?", a: "Komisyon oranını ilanı açan satıcı, ürün başına yüzde veya sabit tutar olarak kendisi belirler. Ortak, paylaşmadan önce kazancını ilanda görür." },
      { q: "Kişisel verilerim nasıl korunuyor?", a: "Verileriniz 6698 sayılı KVKK kapsamında işlenir ve korunur. Detaylar için KVKK Aydınlatma Metni'ni inceleyebilirsiniz." },
      { q: "Son yapılan satıştan sonra iptal edebilir miyim?", a: "Satış ve iade koşulları satıcı ile alıcı arasında belirlenir. Anlaşmazlık durumunda Güven Merkezi üzerinden kayıt açabilirsiniz." },
      { q: "Hesabımı silersem verilerim ne olur?", a: "Hesap silme talebiniz KVKK kapsamında en geç 30 gün içinde sonuçlandırılır ve kişisel verileriniz kalıcı olarak silinir." },
      { q: "Hangi içerikler yasaklıdır?", a: "Sahte/taklit ürünler, yasa dışı ürünler, yanıltıcı içerik, spam ve marka ihlali yasaktır. Tam liste Yasaklı İçerikler sekmesindedir." },
      { q: "Uygunsuzluk durumunda nasıl destek alırım?", a: "Aşağıdaki formdan bir destek talebi oluşturabilir veya bir ilanı/kullanıcıyı Güven Merkezi üzerinden bildirebilirsiniz. Talebiniz kayıt altına alınır ve incelenir." }
    ];
    // Şu an yalnızca uygulama içi destek talebi aktiftir (telefon/WhatsApp hattı yoktur).
    const channels: Array<{ icon: keyof typeof MaterialCommunityIcons.glyphMap; title: string; sub: string; cta: string; tint: string; color: string; href: "/support" | "/trust" }> = [
      { icon: "ticket-confirmation-outline", title: "Destek Talebi", sub: "Talep oluştur, yanıtları takip et", cta: "Taleplerim", tint: colors.infoSoft, color: colors.info, href: "/support" },
      { icon: "flag-outline", title: "İlan / Kullanıcı Bildirimi", sub: "Güven Merkezi üzerinden bildirin", cta: "Güven Merkezi", tint: colors.accentSoft, color: colors.accent, href: "/trust" }
    ];

    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" showsVerticalScrollIndicator={false} contentContainerStyle={{ backgroundColor: colors.background, flexGrow: 1, paddingBottom: 0 }} style={{ backgroundColor: colors.background }}>
        <View style={{ gap: 16, paddingHorizontal: 20, paddingTop: 16 }}>
          <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Link href="/" asChild><Pressable><Text style={{ color: colors.muted, fontSize: 13, fontWeight: "700" }}>Ana Sayfa</Text></Pressable></Link>
            <MaterialCommunityIcons name="chevron-right" size={15} color={colors.subtle} />
            <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>Yasal ve Destek Merkezi</Text>
          </View>

          <View style={{ alignItems: "flex-start", flexDirection: "row", gap: 16 }}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ color: colors.ink, fontSize: 30, fontWeight: "900" }}>Yasal ve Destek Merkezi</Text>
              <Text style={{ color: colors.muted, fontSize: 14, fontWeight: "600", maxWidth: 620 }}>Platform kuralları, KVKK, komisyon süreçleri, destek talepleri, uyuşmazlık çözüm yöntemleri ve hesap işlemlerinizle ilgili tüm bilgilere buradan ulaşabilirsiniz.</Text>
            </View>
            <View style={{ alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 16, height: 70, justifyContent: "center", width: 90 }}>
              <MaterialCommunityIcons name="shield-lock" size={36} color={colors.primaryDark} />
            </View>
          </View>

          <LegalDisclaimer title="OrtakSat aracı bir platformdur — ödeme/komisyon/kargo işlemez" />

          {/* Gruplu hukuki belge kütüphanesi (tek kaynak: legal-content) */}
          <Text style={{ color: colors.ink, fontSize: 20, fontWeight: "900" }}>Sözleşmeler ve Politikalar</Text>
          <LegalLibrary initialKey={initialDoc} />

          <View style={{ alignItems: "flex-start", flexDirection: "row", gap: 20 }}>
            {/* Main content */}
            <View style={{ flex: 1, gap: 18, minWidth: 0 }}>
              {/* Support + data request row */}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
                <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, flexBasis: 320, flexGrow: 1, gap: 12, minWidth: 0, padding: 20 }}>
                  <Text style={{ color: colors.ink, fontSize: 17, fontWeight: "900" }}>Destek Talebi Oluştur</Text>
                  <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "600" }}>Yaşadığınız sorun veya talebiniz için bize ulaşın. En kısa sürede dönüş yapacağız.</Text>
                  <DeskField label="Konu" value={subject} onChangeText={setSubject} placeholder="Talebinizi kısa bir özetle" />
                  <View style={{ zIndex: 20 }}><DeskSelect label="Kategori" value={category} options={["Genel", "İlan & Ortaklık", "Komisyon", "Güvenlik", "Hesap", "Teknik"]} onSelect={setCategory} /></View>
                  <DeskField label="Mesajınız" value={message} onChangeText={setMessage} multiline placeholder="Lütfen talebinizi detaylı olarak açıklayın." />
                  <View style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                    <Pressable accessibilityRole="button" accessibilityState={{ disabled: sending }} disabled={sending} onPress={() => void sendSupport()} style={{ alignItems: "center", backgroundColor: colors.primary, borderRadius: 10, flexDirection: "row", gap: 7, minHeight: 44, opacity: sending ? 0.6 : 1, paddingHorizontal: 20 }}>
                      <MaterialCommunityIcons name="send" size={16} color="#FFFFFF" />
                      <Text style={{ color: "#FFFFFF", fontSize: 13.5, fontWeight: "900" }}>{sending ? "Gönderiliyor…" : "Talebi Gönder"}</Text>
                    </Pressable>
                    <PressLink href="/support" style={{ alignItems: "center", flexDirection: "row", gap: 5, minHeight: 44, paddingHorizontal: 6 }}>
                      <Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "800" }}>{sentOnce ? "Talebini takip et →" : "Taleplerimi gör →"}</Text>
                    </PressLink>
                  </View>
                </View>

                <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, flexBasis: 320, flexGrow: 1, gap: 12, minWidth: 0, padding: 20 }}>
                  <Text style={{ color: colors.ink, fontSize: 17, fontWeight: "900" }}>Hesap Silme / Veri Talebi</Text>
                  <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "600" }}>Hesabınızı silmek veya kişisel verilerinizle ilgili talepte bulunmak için aşağıdaki seçenekleri kullanabilirsiniz.</Text>
                  {[
                    { icon: "shield-remove-outline" as const, t: "Silme talebinden sonra 30 gün içinde vazgeçebilirsiniz; süre dolunca hesabınız kalıcı olarak silinir." },
                    { icon: "timer-sand" as const, t: "KVKK kapsamında talepleriniz en geç 30 gün içinde sonuçlandırılır." },
                    { icon: "file-document-outline" as const, t: "Veri görüntüleme, düzeltme ve taşıma taleplerini KVKK sayfasından oluşturabilirsiniz." }
                  ].map((r) => (
                    <View key={r.t} style={{ alignItems: "flex-start", flexDirection: "row", gap: 10 }}>
                      <MaterialCommunityIcons name={r.icon} size={18} color={colors.muted} style={{ marginTop: 1 }} />
                      <Text style={{ color: colors.ink, flex: 1, fontSize: 12.5, fontWeight: "600", lineHeight: 18 }}>{r.t}</Text>
                    </View>
                  ))}
                  <View style={{ alignItems: "flex-start", backgroundColor: colors.warningSoft, borderRadius: 10, flexDirection: "row", gap: 8, padding: 11 }}>
                    <MaterialCommunityIcons name="alert-outline" size={16} color={colors.warning} style={{ marginTop: 1 }} />
                    <Text style={{ color: colors.muted, flex: 1, fontSize: 11.5, fontWeight: "600", lineHeight: 16 }}>Silme talebi 30 gün boyunca iptal edilebilir; bu süre dolunca işlem geri alınamaz. Devam etmeden önce koşulları okuyun.</Text>
                  </View>
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <Link href="/kvkk" asChild>
                      <Pressable style={{ alignItems: "center", borderColor: colors.line, borderRadius: 10, borderWidth: 1, flex: 1, paddingVertical: 11 }}><Text style={{ color: colors.primaryDark, fontSize: 13, fontWeight: "800" }}>Veri Talebi Oluştur</Text></Pressable>
                    </Link>
                    <Pressable onPress={requestDeletion} style={{ alignItems: "center", backgroundColor: colors.accentSoft, borderColor: colors.accent, borderRadius: 10, borderWidth: 1, flex: 1, paddingVertical: 11 }}><Text style={{ color: colors.accent, fontSize: 13, fontWeight: "800" }}>Hesabımı Sil</Text></Pressable>
                  </View>
                </View>
              </View>

              {/* FAQ */}
              <View style={{ gap: 12 }}>
                <Text style={{ color: colors.ink, fontSize: 18, fontWeight: "900" }}>Sık sorulan yasal sorular</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                  <View style={{ flex: 1, gap: 12, minWidth: 280 }}>
                    {faqs.filter((_, i) => i % 2 === 0).map((f) => <Accordion key={f.q} title={f.q}><Text style={{ color: colors.muted, fontSize: 13, fontWeight: "500", lineHeight: 20 }}>{f.a}</Text></Accordion>)}
                  </View>
                  <View style={{ flex: 1, gap: 12, minWidth: 280 }}>
                    {faqs.filter((_, i) => i % 2 === 1).map((f) => <Accordion key={f.q} title={f.q}><Text style={{ color: colors.muted, fontSize: 13, fontWeight: "500", lineHeight: 20 }}>{f.a}</Text></Accordion>)}
                  </View>
                </View>
              </View>
            </View>

            {/* Right sidebar */}
            <View style={{ gap: 16, width: 300 }}>
              <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 12, padding: 18 }}>
                <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900" }}>Destek kanallarımız</Text>
                {channels.map((c) => (
                  <View key={c.title} style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
                    <View style={{ alignItems: "center", backgroundColor: c.tint, borderRadius: 10, height: 38, justifyContent: "center", width: 38 }}>
                      <MaterialCommunityIcons name={c.icon} size={19} color={c.color} />
                    </View>
                    <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
                      <Text style={{ color: colors.ink, fontSize: 13, fontWeight: "800" }}>{c.title}</Text>
                      <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 11.5, fontWeight: "600" }}>{c.sub}</Text>
                    </View>
                    {/* Eskiden düz View'du (basılamıyordu) → gerçek bağlantı. */}
                    <PressLink href={c.href} accessibilityLabel={c.cta} style={{ alignItems: "center", borderColor: colors.line, borderRadius: 8, borderWidth: 1, justifyContent: "center", minHeight: 36, paddingHorizontal: 10 }}><Text style={{ color: colors.primaryDark, fontSize: 11, fontWeight: "800" }}>{c.cta}</Text></PressLink>
                  </View>
                ))}
              </View>

              <View style={{ backgroundColor: colors.surface, borderColor: colors.line, borderRadius: 16, borderWidth: 1, gap: 10, padding: 18 }}>
                <Text style={{ color: colors.ink, fontSize: 16, fontWeight: "900" }}>Destek nasıl işler?</Text>
                <SupportStep icon="pencil-outline" text="Aşağıdaki formdan destek talebini oluştur." />
                <SupportStep icon="content-save-check-outline" text="Talebin kayıt altına alınır ve sırayla incelenir." />
                <SupportStep icon="flag-outline" text="Bir ilan/kullanıcı için Güven Merkezi'nden bildirim açabilirsin." />
                <Text style={{ color: colors.subtle, fontSize: 11.5, fontWeight: "600", lineHeight: 17 }}>Şu an telefon/canlı destek hattı bulunmuyor; en hızlı ve kayıtlı yol destek talebidir.</Text>
              </View>

              <View style={{ backgroundColor: colors.primarySoft, borderColor: colors.primary, borderRadius: 16, borderWidth: 1, gap: 10, padding: 18 }}>
                <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
                  <MaterialCommunityIcons name="shield-check" size={20} color={colors.primaryDark} />
                  <Text style={{ color: colors.ink, fontSize: 15, fontWeight: "900" }}>Güvenliğiniz önceliğimiz</Text>
                </View>
                <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "600", lineHeight: 18 }}>Kişisel verileriniz 6698 sayılı KVKK kapsamında korunur. Detaylı bilgi için KVKK Aydınlatma Metni'ni inceleyebilirsiniz.</Text>
                <Link href="/kvkk" asChild>
                  <Pressable style={{ alignItems: "center", backgroundColor: colors.surface, borderRadius: 10, paddingVertical: 11 }}><Text style={{ color: colors.primaryDark, fontSize: 12.5, fontWeight: "800" }}>KVKK Aydınlatma Metni'ni İncele</Text></Pressable>
                </Link>
              </View>
            </View>
          </View>
        </View>

        <View style={{ marginTop: 20 }}><WebFooter /></View>
      </ScrollView>
    );
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ gap: 14, maxWidth: 860, marginHorizontal: "auto", padding: 16, paddingBottom: 90, width: "100%" }}>
        <Seo title="Yasal & Destek — Sözleşmeler, KVKK, gizlilik | OrtakSat" description="OrtakSat yasal belgeleri: kullanım şartları, aracılık sözleşmesi, KVKK aydınlatma, gizlilik ve çerez politikası, yasaklı ürünler. Tümü tek sayfada." path="/legal" />
        {/* Telefon (uygulama + dar web): düz giriş + tek kutuda özet; destek formu /support'ta (burada tekrar yok). */}
        <View style={{ gap: 6 }}>
          <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 18, fontWeight: "900" }}>{translateCopy("Yasal ve destek merkezi", language)}</Text>
          <Text selectable style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>
            {language === "en" ? "OrtakSat does not take payments and is not the seller of products. Commission is optional and rests on the agreement between the seller and the partner." : "OrtakSat ödeme almaz ve ürünlerin satıcısı değildir. Komisyon isteğe bağlıdır; satıcı ile ortak arasındaki anlaşmaya dayanır."}
          </Text>
          {authError ? <Text selectable style={{ color: colors.accent, fontSize: 13, lineHeight: 19 }}>{authError}</Text> : null}
        </View>

        <SetSection title={translateCopy("Kısaca", language)} style={{ marginTop: 4 }}>
          {LEGAL_SUMMARY.map(([title, body], i) => (
            <SetBlock key={title} first={!i} style={{ gap: 3 }}>
              <Text style={{ color: colors.ink, fontSize: 13.5, fontWeight: "800" }}>{translateCopy(title, language)}</Text>
              <Text selectable style={{ color: colors.muted, fontSize: 12.5, lineHeight: 18 }}>{translateCopy(body, language)}</Text>
            </SetBlock>
          ))}
          <SetBlock><SetButton icon="check" label={translateCopy("Metinleri okudum, onaylıyorum", language)} onPress={() => void acceptAll()} /></SetBlock>
        </SetSection>

        <View style={{ gap: 10 }}>
          <SectionTitle title="Sözleşmeler ve Politikalar" />
          <LegalLibrary initialKey={initialDoc} />
        </View>

        <SetSection title={translateCopy("Destek ve hesap", language)} style={{ marginTop: 0 }}>
          <SetRow first icon="headset" label={translateCopy("Destek talebi oluştur", language)} detail={translateCopy("Sorununu yaz, yanıtı bildirim olarak al", language)} onPress={() => router.push("/support" as never)} />
          <SetRow icon="help-circle-outline" label={translateCopy("Sık sorulan sorular", language)} onPress={() => router.push("/sss" as never)} />
          <SetRow danger icon="trash-can-outline" label={translateCopy("Hesap silme", language)} detail={translateCopy("30 gün içinde geri alınabilir", language)} onPress={requestDeletion} />
        </SetSection>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function DeskField({ label, value, onChangeText, multiline, placeholder }: { label: string; value: string; onChangeText: (v: string) => void; multiline?: boolean; placeholder?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        multiline={multiline}
        placeholder={placeholder}
        placeholderTextColor={colors.subtle}
        style={{ backgroundColor: colors.surfaceAlt, borderColor: colors.line, borderRadius: 10, borderWidth: 1, color: colors.ink, fontSize: 14, minHeight: multiline ? 96 : 46, paddingHorizontal: 12, paddingVertical: 11, textAlignVertical: multiline ? "top" : "center" }}
      />
    </View>
  );
}

function DeskSelect({ label, value, options, onSelect }: { label: string; value: string; options: string[]; onSelect: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  // ÇAPALI KATMAN (ebeveyne-absolute → kırpılma/taşma giderildi).
  const { ref: anchorRef, rect: anchorRect, measure } = useAnchor(open);
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: colors.muted, fontSize: 12.5, fontWeight: "800" }}>{label}</Text>
      <View ref={anchorRef} collapsable={false} onLayout={measure}>
        <Pressable onPress={() => { if (open) { setOpen(false); return; } measure(); setOpen(true); }} style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderColor: open ? colors.primary : colors.line, borderRadius: 10, borderWidth: 1, flexDirection: "row", gap: 8, minHeight: 46, paddingHorizontal: 12 }}>
          <Text style={{ color: colors.ink, flex: 1, fontSize: 14, fontWeight: "700" }}>{value}</Text>
          <MaterialCommunityIcons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
        </Pressable>
      </View>
      <AnchoredDropdown visible={open} anchor={anchorRect} onClose={() => setOpen(false)} maxHeight={300} minWidth={200}>
        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
          {options.map((o) => (
            <Pressable key={o} onPress={() => { onSelect(o); setOpen(false); }} style={({ pressed }) => ({ backgroundColor: pressed || o === value ? colors.surfaceAlt : "transparent", paddingHorizontal: 12, paddingVertical: 10 })}>
              <Text style={{ color: o === value ? colors.primaryDark : colors.ink, fontSize: 13, fontWeight: o === value ? "800" : "600" }}>{o}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </AnchoredDropdown>
    </View>
  );
}

function SupportStep({ icon, text }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; text: string }) {
  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 10 }}>
      <View style={{ alignItems: "center", backgroundColor: colors.surfaceAlt, borderRadius: 8, height: 32, justifyContent: "center", width: 32 }}>
        <MaterialCommunityIcons name={icon} size={16} color={colors.primaryDark} />
      </View>
      <Text style={{ color: colors.ink, flex: 1, fontSize: 13, fontWeight: "700", lineHeight: 18 }}>{text}</Text>
    </View>
  );
}
