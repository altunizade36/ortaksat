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
import { Card, PressLink, PrimaryButton, SectionTitle, StatusPill } from "@/components/ui";
import { makeUuid } from "@/lib/live-service";
import { WebFooter } from "@/components/web-landing";
import { translateCopy, useLanguage } from "@/lib/i18n";
import { useIsWideWeb } from "@/lib/layout";
import { useStore } from "@/lib/use-store";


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
        <Card>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <StatusPill label="KVKK / Gizlilik" tone="info" />
          </View>
          <Text selectable style={{ color: colors.ink, fontSize: 24, fontWeight: "900", lineHeight: 30 }}>
            {translateCopy("Yasal ve destek merkezi", language)}
          </Text>
          <Text selectable style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>
            {language === "en" ? "OrtakSat does not take payments and is not the seller of products. The app provides intermediary technology infrastructure for listings, partnership applications, messages, leads, and commission records. There is no mandatory referral link, referral code, or tracking system; commission is optional and rests on the mutual agreement between the seller and the partner." : "OrtakSat ödeme almaz ve ürünlerin satıcısı değildir. Uygulama; ilan, ortaklık başvurusu, mesaj, talep ve komisyon kayıtları için aracı teknoloji altyapısı sağlar. Zorunlu bir referans bağlantısı, referans kodu veya takip sistemi yoktur; komisyon isteğe bağlıdır ve satıcı ile ortak arasındaki karşılıklı anlaşmaya dayanır."}
          </Text>
          {authError ? (
            <Text selectable style={{ color: colors.accent, fontSize: 13, lineHeight: 19 }}>
              {authError}
            </Text>
          ) : null}
        </Card>

        <Card>
          <SectionTitle title="Yasal metin özeti" />
          <LegalRow icon="shield-account" title="KVKK aydınlatma" body="E-posta, profil, ilan, ortaklık, talep, mesaj, bildirim, yorum ve komisyon kayıtları hizmeti çalıştırmak, güvenliği sağlamak ve destek vermek için işlenir." />
          <LegalRow icon="file-document-check" title="Aracı platform şartı" body="OrtakSat aracı bir ilan/iletişim platformudur; ürün sahibi, satıcısı, ödeme kuruluşu veya teslimat tarafı değildir. Ödeme almaz, para tutmaz, komisyon kesmez, kargo/teslimat yapmaz; cüzdan, bakiye veya emanet (güvenli ödeme) sistemi yoktur. Ürün doğruluğu, fiyat, stok, teslimat, iade ve komisyon ödemesi tamamen ilgili kullanıcıların sorumluluğundadır." />
          <LegalRow icon="account-cash" title="Komisyon anlaşma modeli" body="Uygulama para tutmaz ve dağıtmaz; satıştan kesinti yapmaz. Komisyon isteğe bağlıdır; satıcı komisyonsuz normal ilan da verebilir. Platformda zorunlu referans bağlantısı/kodu veya takip sistemi yoktur; komisyon satıcı ile ortak arasındaki karşılıklı anlaşmaya dayanır. Ödeme satıcı ile ortak arasında, uygulama dışında yapılır; uygulama yalnızca tarafların oluşturduğu kaydı tutar." />
          <LegalRow icon="lock-check" title="Gizlilik ve güvenlik" body="Gizli sunucu anahtarları mobil uygulamada tutulmaz. Kullanıcı verileri oturum, yetki ve dosya erişim kurallarıyla korunur." />
          <LegalRow icon="store-check" title="İlan ve paylaşım kuralları" body="Yanıltıcı fiyat, sahte stok, sahte ürün, spam paylaşım, marka ihlali, yasaklı ürün ve dolandırıcılık şüphesi moderasyona taşınır; hesap ve ilan kısıtlanabilir." />
          <PrimaryButton onPress={() => void acceptAll()}>Metinleri Okudum ve Kabul Ediyorum</PrimaryButton>
        </Card>

        <View style={{ gap: 10 }}>
          <SectionTitle title="Sözleşmeler ve Politikalar" />
          <LegalLibrary initialKey={initialDoc} />
        </View>

        <Card>
          <SectionTitle title="Destek talebi" />
          <Field label="Konu" value={subject} onChangeText={setSubject} placeholder="Talebini kısa bir özetle" />
          <Field label="Mesaj" value={message} onChangeText={setMessage} multiline placeholder="Sorunu ayrıntılı anlat (en az 20 karakter)" />
          <PrimaryButton disabled={sending} onPress={() => void sendSupport()}>{sending ? "Gönderiliyor…" : "Destek Talebi Gönder"}</PrimaryButton>
          <PrimaryButton tone="secondary" href="/support">{sentOnce ? "Talebini takip et" : "Taleplerimi gör"}</PrimaryButton>
        </Card>

        <Card>
          <SectionTitle title="Hesap silme talebi" />
          <Text selectable style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>
            {translateCopy("Hesabını silme talebi oluşturursan hesabın hemen askıya alınır ve 30 gün sonra kalıcı olarak silinir. Bu süre içinde giriş yapıp talebi iptal edebilirsin.", language)}
          </Text>
          <PrimaryButton tone="danger" icon="trash-can-outline" onPress={requestDeletion}>Hesap silme ekranına git</PrimaryButton>
        </Card>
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

function LegalRow({ body, icon, title }: { body: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; title: string }) {
  const { language } = useLanguage();
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      <MaterialCommunityIcons name={icon} size={20} color={colors.primary} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text selectable style={{ color: colors.ink, fontSize: 15, fontWeight: "900" }}>
          {translateCopy(title, language)}
        </Text>
        <Text selectable style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>
          {translateCopy(body, language)}
        </Text>
      </View>
    </View>
  );
}

function Field({
  label,
  value,
  onChangeText,
  multiline,
  placeholder
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  multiline?: boolean;
  placeholder?: string;
}) {
  const { language } = useLanguage();
  return (
    <View style={{ gap: 6 }}>
      <Text selectable style={{ color: colors.muted, fontSize: 13, fontWeight: "700" }}>
        {translateCopy(label, language)}
      </Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        multiline={multiline}
        placeholder={placeholder}
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={{
          backgroundColor: "#FAFBFC",
          borderColor: colors.line,
          borderRadius: 12,
          borderWidth: 1,
          color: colors.ink,
          fontSize: 16,
          minHeight: multiline ? 92 : 50,
          padding: 14,
          textAlignVertical: multiline ? "top" : "center"
        }}
      />
    </View>
  );
}

