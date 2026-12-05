import { useEffect, useRef, useState } from "react";
import { displayNameIssue, usernameIssue as usernameIssueOf } from "@/lib/display-name";
import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { UserAvatar } from "@/components/user-avatar";
import { OptionSheet } from "@/components/option-sheet";
import { Alert } from "@/lib/alert";
import {LocationSelector} from "@/components/location-selector";
import {provinces} from "@/lib/locations";
import {supabase} from "@/lib/supabase";
import {useUnsavedForm} from "@/lib/use-unsaved-form";
import { uploadProfileAvatar, uploadProfileCover } from "@/lib/live-service";
import { CoverField } from "@/components/cover-field";
import { useStore } from "@/lib/use-store";
import { showToast } from "@/lib/toast";
import { MobileButton, MobileField, MobileScreen, mobile } from "./ui";
import { SetButton, SetPage, SetRow, SetSection } from "@/components/settings-kit";
import { hasProfilePhoto } from "@/lib/profile-photo";

export function MobileProfileEditor() {
  const store = useStore(), user = store.currentUser, router = useRouter();
  const [name, setName] = useState(user.name), [phone, setPhone] = useState(user.phone || ""), [bio, setBio] = useState(user.bio || ""), [city, setCity] = useState(user.city || ""), [avatar, setAvatar] = useState(user.avatar), [cover, setCover] = useState<string | null>(user.cover ?? null);
  const [photoMenu, setPhotoMenu] = useState(false), [picking, setPicking] = useState(false), [saving, setSaving] = useState(false), [error, setError] = useState("");
  const [username,setUsername]=useState(user.username||""),[districtId,setDistrictId]=useState<number|undefined>(user.districtId),[website,setWebsite]=useState(user.website||""),[instagram,setInstagram]=useState(user.instagram||""),[email,setEmail]=useState(""),[usernameIssue,setUsernameIssue]=useState("");
  const locked = useRef(false);
  useEffect(()=>{let alive=true;void supabase?.auth.getUser().then(({data})=>{if(alive)setEmail(data.user?.email||"");});return()=>{alive=false;};},[]);
  useEffect(()=>{let alive=true;setUsernameIssue("");if(!username||username===user.username)return;{const issue=usernameIssueOf(username);if(issue){setUsernameIssue(issue);return;}}const timer=setTimeout(()=>{void supabase?.from("profiles").select("id").eq("username",username).neq("id",user.id).limit(1).then(({data,error})=>{if(alive)setUsernameIssue(error?"Kullanıcı adı kontrol edilemedi; kaydederken yeniden kontrol edilecek.":data?.length?"Bu kullanıcı adı kullanılıyor.":"");});},350);return()=>{alive=false;clearTimeout(timer);};},[username,user.username,user.id]);
  const dirty = name !== user.name || phone !== (user.phone || "") || bio !== (user.bio || "") || city !== (user.city || "") || avatar !== user.avatar || cover !== (user.cover ?? null) || username!==(user.username||"") || districtId!==user.districtId || website!==(user.website||"") || instagram!==(user.instagram||"");
  const allowLeave=useUnsavedForm(dirty,saving||picking);
  function leave(){if(!saving&&!picking){if(router.canGoBack())router.back();else router.replace("/profile");}}
  async function pick(camera: boolean) {
    if (picking || saving) return;
    setPicking(true); setError("");
    try {
      const permission = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) { setError(camera ? "Fotoğraf çekmek için kamera izni gerekli." : "Fotoğraf seçmek için galeri izni gerekli."); return; }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.85 };
      const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (!result.canceled) {
        const photo = result.assets[0];
        // Büyük fotoğraf reddedilmez: yüklemede 512 px'e otomatik küçültülür (uploadProfileAvatar).
        setAvatar(photo.uri);
      }
    } catch { setError("Fotoğraf alınamadı. Tekrar dene."); } finally { setPicking(false); }
  }
  async function save() {
    if (locked.current || picking) return;
    if (name.trim().length < 2) { setError("Ad soyad en az 2 karakter olmalı."); return; }
    if (phone.trim() && !/^\+?[\d\s()-]{10,24}$/.test(phone.trim())) { setError("Geçerli bir telefon numarası gir."); return; }
    if(username&&!!usernameIssueOf(username)||usernameIssue==="Bu kullanıcı adı kullanılıyor."){setError("Geçerli ve kullanılmayan bir kullanıcı adı seç.");return;}
    {const issue=displayNameIssue(name);if(issue){setError(issue);return;}}
    if(website&&(!/^https:\/\/[^\s]+$/i.test(website)||website.length>200)){setError("Web sitesi https:// ile başlamalı ve en fazla 200 karakter olmalı.");return;}
    if(instagram&&!/^[A-Za-z0-9_.]{1,30}$/.test(instagram)){setError("Geçerli bir Instagram kullanıcı adı gir.");return;}
    locked.current = true; setSaving(true); setError("");
    try {
      const nextAvatar = avatar && avatar !== user.avatar && store.backendMode === "supabase" ? await uploadProfileAvatar(avatar, user.id) : avatar;
      if (avatar && !nextAvatar) throw new Error("Avatar upload failed");
      const nextCover = cover && !/^https?:\/\//i.test(cover) && store.backendMode === "supabase" ? await uploadProfileCover(cover, user.id) : cover;
      if (!await store.updateProfile({ name: name.trim(), phone: phone.trim(), avatar: nextAvatar || "", removeAvatar: !avatar && hasProfilePhoto(user.avatar), bio: bio.trim(), city, username, districtId:districtId||null,website,instagram, expertiseCategories: user.expertiseCategories, cover: nextCover })) throw new Error("Profile save failed");
      showToast("Profilin güncellendi."); allowLeave(); router.replace("/profile");
    } catch { setError("Profil kaydedilemedi. Değişikliklerin bu ekranda korunuyor; tekrar dene."); } finally { locked.current = false; setSaving(false); }
  }
  const saveLabel = saving ? "Kaydediliyor…" : "Kaydet";
  return <MobileScreen title="Profili Düzenle" onBack={leave} right={dirty ? <Pressable accessibilityRole="button" accessibilityLabel="Değişiklikleri kaydet" disabled={saving || picking} onPress={() => void save()} hitSlop={8} style={{ paddingHorizontal: 6, paddingVertical: 6 }}><Text style={{ color: mobile.teal, fontSize: 15, fontWeight: "800", opacity: saving || picking ? 0.5 : 1 }}>{saveLabel}</Text></Pressable> : undefined}>
    <SetPage>
    {/* Fotoğraf: ince satır + küçük düğme (dev mavi kart yok). */}
    <SetSection title="Profil fotoğrafı" style={{ marginTop: 10 }}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 14, padding: 14 }}>
        <UserAvatar uri={avatar} name={name} size={64} />
        <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
          <Text style={{ color: mobile.ink, fontSize: 14, fontWeight: "700" }}>{hasProfilePhoto(avatar) ? "Fotoğrafın" : "Fotoğraf yok"}</Text>
          <Text style={{ color: mobile.muted, fontSize: 12, lineHeight: 16 }}>Yüzünün ya da mağaza logonun net göründüğü bir kare fotoğraf.</Text>
        </View>
        <SetButton icon="camera-outline" label={picking ? "Alınıyor…" : hasProfilePhoto(avatar) ? "Değiştir" : "Ekle"} disabled={picking || saving} onPress={() => setPhotoMenu(true)} />
      </View>
    </SetSection>
    <SetSection title="Kapak görseli">
      <View style={{ gap: 10, padding: 14 }}><CoverField value={cover} onChange={setCover} disabled={picking || saving} /></View>
    </SetSection>

    <SetSection title="Herkese açık profil">
      <View style={{ gap: 14, padding: 14 }}>
        <View><MobileField label="Ad soyad / mağaza adı" required value={name} onChange={setName} maxLength={100} /></View>
        <View style={{ gap: 4 }}><View><MobileField label="Kullanıcı adı" value={username} onChange={v=>setUsername(v.replace(/^@/,"").toLowerCase())} maxLength={30} placeholder="ornek_magaza"/></View>{usernameIssue ? <Text style={{ color: usernameIssue.startsWith("Bu kullanıcı") ? "#B42318" : mobile.muted, fontSize: 12 }}>{usernameIssue}</Text> : null}</View>
        <View><MobileField label="Hakkında" value={bio} onChange={setBio} multiline maxLength={500} placeholder="Ne satıyorsun, nasıl teslim ediyorsun?" /></View>
        <View style={{ marginTop: 2 }}><LocationSelector value={{provinceId:provinces.find(p=>p.name===city)?.id,districtId}} onChange={loc=>{setCity(provinces.find(p=>p.id===loc.provinceId)?.name||"");setDistrictId(loc.districtId);}} mode="profile" showNeighborhood={false}/></View>
        <View><MobileField label="Web sitesi" value={website} onChange={setWebsite} placeholder="https://" maxLength={200}/></View>
        <View><MobileField label="Instagram" value={instagram} onChange={v=>setInstagram(v.replace(/^@/,""))} placeholder="kullanici_adi" maxLength={30}/></View>
      </View>
    </SetSection>

    <SetSection title="İletişim" hint="Telefonunu değiştirirsen önceki telefon doğrulaması kaldırılır. E-postan profilinde görünmez.">
      <View style={{ padding: 14 }}><View><MobileField label="Telefon" value={phone} onChange={setPhone} maxLength={24} placeholder="05xx xxx xx xx" /></View></View>
      <SetRow icon="email-outline" label={email || "E-posta"} detail="Değiştirmek için hesap güvenliği" onPress={() => router.push("/account-security" as never)} />
    </SetSection>

    <SetSection>
      <SetRow first icon="storefront-outline" label="Mağaza ve uzmanlık" detail="Mağaza bilgileri, uzmanlık alanları" onPress={() => router.push({ pathname: "/profile-edit", params: { view: "advanced", section: "store" } } as never)} />
    </SetSection>

    {error ? <View style={{ backgroundColor: "#FDECEA", borderRadius: 10, marginTop: 14, padding: 12 }}><Text accessibilityRole="alert" style={{ color: "#B42318", fontSize: 13, fontWeight: "600" }}>{error}</Text></View> : null}
    <View style={{ marginTop: 16 }}><MobileButton icon="content-save-outline" disabled={saving || picking || !dirty} onPress={() => void save()}>{saving ? "Kaydediliyor…" : dirty ? "Değişiklikleri kaydet" : "Değişiklik yok"}</MobileButton></View>
    </SetPage>
    <OptionSheet visible={photoMenu} title="Profil Fotoğrafı" options={hasProfilePhoto(avatar) ? ["Galeriden Seç", "Fotoğraf Çek", "Fotoğrafı Kaldır"] : ["Galeriden Seç", "Fotoğraf Çek"]} onClose={() => setPhotoMenu(false)} onSelect={value => { setPhotoMenu(false); if (value === "Fotoğrafı Kaldır") { setAvatar(""); return; } void pick(value === "Fotoğraf Çek"); }} />
  </MobileScreen>;
}
