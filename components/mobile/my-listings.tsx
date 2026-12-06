import { listingStrength } from "@/lib/listing-strength";
import { ListingQuotaBar, useListingQuota } from "@/components/listing-limit";
import { HorizontalScroll } from "@/components/horizontal-scroll";
import { displayListingTitle } from "@/lib/listing-title";
import React, { useCallback, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Pressable, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { MaterialCommunityIcons as Icon } from "@/components/icons";
import { SafeRemoteImage } from "@/components/safe-remote-image";
import { Alert } from "@/lib/alert";
import { useStore } from "@/lib/use-store";
import { useForegroundRefresh } from "@/lib/use-foreground-refresh";
import { listingDraftKey, localDraftSummary } from "@/lib/mobile-drafts";
import { listingPhotos, listingStatusLabels, maximumPartners } from "@/lib/mobile-listing";
import { listingCategoryTrail } from "@/lib/mobile-catalog";
import { moneyIn, groupThousands } from "@/lib/format";
import { searchKey } from "@/lib/locale";
import { showToast } from "@/lib/toast";
import type { Listing } from "@/lib/types";
import { MobileButton, MobileCard, MobileChip, MobileField, MobileScreen, IconButton, mobile, ms } from "./ui";

const STATUS_LOOK: Record<string, { fg: string; bg: string }> = {
  active: { fg: "#0F7A3D", bg: "#E7F6EC" }, pending_review: { fg: "#1D4ED8", bg: "#E8EFFE" }, draft: { fg: "#475467", bg: "#F2F4F7" },
  paused: { fg: "#475467", bg: "#F2F4F7" }, sold: { fg: "#6941C6", bg: "#F1ECFD" }, expired: { fg: "#B54708", bg: "#FEF3E2" },
  rejected: { fg: "#B42318", bg: "#FDECEA" }, archived: { fg: "#475467", bg: "#F2F4F7" }
};
const tabs = ["Tümü", "Yayında", "Taslak", "Süresi doldu", "Yayından kaldırıldı", "İncelemede", "Reddedildi", "Satıldı", "Arşivlendi"];
// Her zaman görünen sekmeler; diğerleri yalnız o durumda ilan varsa çizilir (dokuz çipin çoğu boş listeye götürüyordu).
const alwaysTabs = new Set(["Tümü", "Yayında"]);

/** İlanın alıcıya NEREDE göründüğünü tek cümleyle söyler ("nereye gönderildiği belli olsun"). */
function visibilityNote(status: Listing["status"]): { text: string; live: boolean } {
  if (status === "active") return { text: "Ana sayfa, Keşfet, arama ve bu kategoride görünüyor.", live: true };
  if (status === "pending_review") return { text: "İncelemede — onaylanınca bu kategoride yayınlanır.", live: false };
  if (status === "sold") return { text: "Satıldı — alıcılara artık gösterilmiyor.", live: false };
  if (status === "rejected") return { text: "Reddedildi — yayında değil. Düzenleyip yeniden gönderebilirsin.", live: false };
  return { text: "Yayında değil — alıcılara görünmüyor.", live: false };
}

export function MobileMyListings() {
  const store = useStore(), router = useRouter();
  const [tab,setTab] = useState("Tümü"), [query,setQuery] = useState(""), [search,setSearch] = useState(false);
  const [limit,setLimit] = useState(20), [busy,setBusy] = useState<string | null>(null);
  const [draft,setDraft] = useState<Awaited<ReturnType<typeof localDraftSummary>>>(null);
  const [draftError,setDraftError] = useState(false);
  const { quota: listingQuota } = useListingQuota();
  const readDraft = useCallback(() => { let alive = true; localDraftSummary(store.currentUser.id).then(d => {if(alive){setDraft(d);setDraftError(false);}}).catch(()=>{if(alive)setDraftError(true);}); return () => {alive=false;}; },[store.currentUser.id]);
  useFocusEffect(readDraft);
  useForegroundRefresh(store.refreshUserData);
  const mine = store.listings.filter(l=>l.ownerId===store.currentUser.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const activeMine = mine.filter(l=>l.status==="active");
  const matches = (l:Listing) => !query || searchKey(`${displayListingTitle(l.title)} ${l.category} ${l.location}`).includes(searchKey(query));
  const visible = mine.filter(l => matches(l) && (tab==="Tümü" || listingStatusLabels[l.status]===tab));
  const showDraft = !!draft && (tab==="Tümü" || tab==="Taslak") && (!query || searchKey(`${draft.title} ${draft.category}`).includes(searchKey(query)));
  const count = (label:string) => mine.filter(l=>matches(l)&&(label==="Tümü"||listingStatusLabels[l.status]===label)).length + (draft&&(label==="Tümü"||label==="Taslak")&&(!query||searchKey(draft.title).includes(searchKey(query)))?1:0);
  async function status(l:Listing,next:Listing["status"]) {
    if(busy)return; setBusy(l.id);
    try { const ok=await store.updateListingStatus(l.id,next); showToast(ok?next==="paused"?"İlan yayından kaldırıldı.":next==="sold"?"İlan satıldı olarak işaretlendi.":"İlan durumu güncellendi.":"İlan durumu kaydedilemedi. Tekrar dene."); }
    finally {setBusy(null);}
  }
  // Silme her durumda mümkün (eskiden yayındaki ilan önce yayından kaldırılmadan silinemiyordu). Geçmişi olan ilan
  // sunucuda arşive alınır; bu yüzden metin "silinir ya da arşivlenir" der, sonucu olduğundan kesin göstermez.
  function remove(l:Listing) { Alert.alert("İlanı sil", l.status==="active"?"İlan yayından kalkacak ve silinecek. Satış ya da ortaklık geçmişi varsa kayıtlar arşivde korunur. Bu işlem geri alınamaz.":"İlan silinecek. Satış ya da ortaklık geçmişi varsa kayıtlar arşivde korunur. Bu işlem geri alınamaz.", [{text:"Vazgeç",style:"cancel"},{text:"Sil",style:"destructive",onPress:()=>{if(busy)return;setBusy(l.id);void store.removeListing(l.id).then(ok=>showToast(ok?"İlan kaldırıldı.":"İlan kaldırılamadı. Tekrar dene.")).finally(()=>setBusy(null));}}]); }
  const goEdit = (l:Listing, section?:string) => router.push({pathname:"/listing-edit/[id]",params:{id:l.id,...(section?{section}:{} )}} as never);

  // Kart başına "daha fazla" eylemleri tek sayfada (iOS/Android eylem penceresi): yedi çipin yan yana kaydığı şerit kaldırıldı.
  function more(l:Listing) {
    const opts:Array<{text:string;style?:"cancel"|"destructive";onPress?:()=>void}> = [];
    opts.push({text:"Ortaklık ayarları",onPress:()=>goEdit(l,"partnership")});
    if(l.status==="active") opts.push({text:"Yayından kaldır",onPress:()=>void status(l,"paused")});
    else if(["draft","paused","expired"].includes(l.status)) opts.push({text:l.status==="draft"?"Yayına al":"Yeniden yayınla",onPress:()=>goEdit(l,"preview")});
    if(l.status==="active"||l.status==="paused") opts.push({text:"Satıldı olarak işaretle",onPress:()=>void status(l,"sold")});
    if(l.status!=="archived") opts.push({text:"Sil",style:"destructive",onPress:()=>remove(l)});
    opts.push({text:"Vazgeç",style:"cancel"});
    Alert.alert(displayListingTitle(l.title),undefined,opts);
  }
  const shown = tabs.filter(label=>alwaysTabs.has(label)||tab===label||!store.accountLoaded||count(label)>0);

  return <MobileScreen title="İlanlarım" right={<View style={ms.row}><IconButton name="magnify" label="İlanlarımda ara" onPress={()=>setSearch(v=>!v)}/><MobileChip label="İlan Ver" icon="plus" selected onPress={()=>router.push("/create")}/></View>}>
    {search&&<MobileField placeholder="İlanlarında ara" value={query} onChange={v=>{setQuery(v);setLimit(20);}}/>}
    {/* Özet satırı: kaç ilan, kaçı yayında + mağaza kısayolları küçük bağlantı (iki dev düğme yerine). */}
    <View style={{flexDirection:"row",alignItems:"center",gap:10,marginTop:4}}>
      <Text style={{flex:1,color:mobile.muted,fontSize:13,fontWeight:"600"}} numberOfLines={1}>{store.accountLoaded?`${mine.length} ilan · ${activeMine.length} yayında`:"İlanların yükleniyor…"}</Text>
      <Pressable accessibilityRole="link" onPress={()=>router.push(`/store/${store.currentUser.id}` as never)} hitSlop={8} style={{flexDirection:"row",alignItems:"center",gap:4}}><Icon name="storefront-outline" size={16} color={mobile.teal}/><Text style={{color:mobile.teal,fontSize:13,fontWeight:"700"}}>Mağazam</Text></Pressable>
      {activeMine.length>=2&&<Pressable accessibilityRole="link" onPress={()=>router.push("/magaza-sirasi" as never)} hitSlop={8} style={{flexDirection:"row",alignItems:"center",gap:4}}><Icon name="swap-vertical" size={16} color={mobile.teal}/><Text style={{color:mobile.teal,fontSize:13,fontWeight:"700"}}>Sırala</Text></Pressable>}
    </View>
    <View style={{marginTop:8}}><ListingQuotaBar quota={listingQuota}/></View>
    <HorizontalScroll showsHorizontalScrollIndicator={false} style={{flexGrow:0}} contentContainerStyle={{gap:6,paddingVertical:10}}>{shown.map(label=>{const on=tab===label;return <Pressable key={label} accessibilityRole="tab" accessibilityState={{selected:on}} onPress={()=>{setTab(label);setLimit(20);}} style={{flexDirection:"row",alignItems:"center",gap:6,height:36,paddingHorizontal:13,borderRadius:999,borderWidth:1,borderColor:on?mobile.ink:mobile.line,backgroundColor:on?mobile.ink:"#FFFFFF"}}><Text style={{color:on?"#FFFFFF":mobile.ink,fontSize:13,fontWeight:on?"800":"600"}}>{label}</Text>{store.accountLoaded&&<Text style={{color:on?"#FFFFFFBF":mobile.muted,fontSize:12,fontWeight:"700"}}>{count(label)}</Text>}</Pressable>;})}</HorizontalScroll>
    {showDraft&&draft&&<MobileCard><View style={ms.row}>{draft.image&&<SafeRemoteImage uri={draft.image} style={{width:72,height:72,borderRadius:9}}/>}<View style={{flex:1,gap:2}}><Text numberOfLines={2} style={{color:mobile.ink,fontSize:14,fontWeight:"700"}}>{draft.title||"Adsız taslak"}</Text><Text style={ms.muted}>Cihazdaki taslak · {new Date(draft.savedAt).toLocaleDateString("tr-TR")}</Text></View></View><View style={ms.row}><MobileButton style={{flex:1}} onPress={()=>router.push("/create")}>Taslağa devam et</MobileButton><MobileButton secondary onPress={()=>Alert.alert("Taslağı sil","Bu cihazdaki yarım kalan ilan silinecek.",[{text:"Vazgeç",style:"cancel"},{text:"Sil",style:"destructive",onPress:()=>{void AsyncStorage.removeItem(listingDraftKey(store.currentUser.id)).then(()=>setDraft(null)).catch(()=>showToast("Taslak silinemedi."));}}])}>Sil</MobileButton></View></MobileCard>}
    {draftError&&<MobileCard><Text style={ms.error}>Cihazdaki taslak okunamadı.</Text><MobileChip label="Taslağı tekrar yükle" onPress={()=>readDraft()}/></MobileCard>}
    {visible.slice(0,limit).map(l=>{
      const photos=listingPhotos(l),max=maximumPartners(l),trail=listingCategoryTrail(store.categoryTree,l),leaf=trail[trail.length-1],note=visibilityNote(l.status);
      const place=trail.length?trail.slice(-2).map(n=>n.label).join(" › "):l.category;
      // Stoku biten yayındaki ilan: web satıcı paneliyle aynı "Tükendi" (eskiden uygulamada "Yayında" görünüyordu).
      const soldOut=l.status==="active"&&l.attributes?._formKey!=="arayan"&&l.stockCount<=0;
      const look=soldOut?{fg:"#B42318",bg:"#FDECEA"}:STATUS_LOOK[l.status]??{fg:mobile.muted,bg:"#F2F4F7"};
      const chats=store.conversations.filter(c=>c.listingId===l.id).length;
      const strength=["active","draft","paused"].includes(l.status)?listingStrength(l):null;
      const facts:Array<[React.ComponentProps<typeof Icon>["name"],string]>=[["eye-outline",groupThousands(l.viewCount||0)],["heart-outline",String(l.favoriteCount||0)],["message-outline",String(chats)],["account-group-outline",`${l.partnerCount||0}/${max||"∞"}`]];
      return <View key={l.id} style={{backgroundColor:"#FFFFFF",borderWidth:1,borderColor:mobile.line,borderRadius:13,marginBottom:10,overflow:"hidden"}}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${displayListingTitle(l.title)} ilanını aç`} onPress={()=>router.push(`/listing/${l.id}` as never)} style={({pressed})=>({flexDirection:"row",gap:12,padding:12,backgroundColor:pressed?"#F6F9FF":"#FFFFFF"})}>
        <View><SafeRemoteImage uri={photos[0]} style={{width:88,height:88,borderRadius:10,backgroundColor:"#EEF2F8"}}/>{photos.length>1&&<Text style={{position:"absolute",right:4,bottom:4,backgroundColor:"#09275ECC",color:"white",paddingHorizontal:5,paddingVertical:1,borderRadius:5,fontSize:10,fontWeight:"700",overflow:"hidden"}}>{photos.length}</Text>}</View>
        <View style={{flex:1,minWidth:0,gap:4}}>
          <Text numberOfLines={2} style={{fontWeight:"700",fontSize:14,lineHeight:19,color:mobile.ink}}>{displayListingTitle(l.title)}</Text>
          <View style={{flexDirection:"row",alignItems:"center",gap:8,flexWrap:"wrap"}}>
            <Text style={{fontWeight:"800",fontSize:16,color:mobile.ink}}>{moneyIn(l.price,l.currency)}</Text>
            <View style={{flexDirection:"row",alignItems:"center",gap:4,backgroundColor:look.bg,borderRadius:6,paddingHorizontal:7,paddingVertical:2}}><View style={{width:6,height:6,borderRadius:3,backgroundColor:look.fg}}/><Text style={{color:look.fg,fontSize:11,fontWeight:"800"}}>{soldOut?"Tükendi":listingStatusLabels[l.status]}</Text></View>
          </View>
          <View style={{flexDirection:"row",gap:12}}>{facts.map(([icon,value])=><View key={icon} style={{flexDirection:"row",alignItems:"center",gap:3}}><Icon name={icon} size={13} color="#8B93A1"/><Text style={{color:mobile.muted,fontSize:12,fontWeight:"600"}}>{value}</Text></View>)}</View>
        </View>
      </Pressable>
      {l.rejectionReason&&<Text style={[ms.error,{marginHorizontal:12,marginVertical:0,marginBottom:8}]}>{l.rejectionReason}</Text>}
      {/* NEREDE YAYINLANIYOR: tek ince satır (kategori yolu dokununca kategori sayfası) + görünürlük. */}
      <Pressable accessibilityRole={leaf?"link":undefined} accessibilityLabel={`Yayınlandığı kategori: ${place}. ${note.text}`} disabled={!leaf} onPress={()=>leaf&&router.push(`/kategori/${leaf.slug}` as never)} style={{flexDirection:"row",gap:6,alignItems:"center",marginHorizontal:12,marginBottom:strength&&strength.score<80?6:10}}>
        <Icon name={note.live?"map-marker-check-outline":"map-marker-off-outline"} size={14} color={note.live?mobile.teal:mobile.muted}/>
        <Text numberOfLines={1} style={{flex:1,fontSize:12,color:mobile.muted}}><Text style={{color:mobile.ink,fontWeight:"700"}}>{place||"Kategori belirtilmemiş"}</Text>{note.live?" · alıcılara görünüyor":` · ${listingStatusLabels[l.status]==="İncelemede"?"onay bekliyor":"alıcılara görünmüyor"}`}</Text>
      </Pressable>
      {/* İLAN GÜCÜ: kart başına dev kutu yerine tek satır; yalnız geliştirilecek bir şey varsa. */}
      {strength&&strength.score<80&&<Pressable accessibilityRole="button" onPress={()=>goEdit(l)} style={{flexDirection:"row",alignItems:"center",gap:8,marginHorizontal:12,marginBottom:10,backgroundColor:"#F6F9FF",borderRadius:9,paddingHorizontal:10,paddingVertical:7}}>
        <Text style={{color:mobile.ink,fontSize:12,fontWeight:"800"}}>İlan gücü %{strength.score}</Text>
        <View style={{flex:1,height:5,borderRadius:3,backgroundColor:"#DCE6F5",overflow:"hidden"}}><View style={{width:`${Math.max(4,strength.score)}%`,height:5,backgroundColor:strength.score<50?"#B54708":mobile.teal}}/></View>
        <Text style={{color:mobile.teal,fontSize:12,fontWeight:"800"}}>Güçlendir ›</Text>
      </Pressable>}
      <View style={{flexDirection:"row",borderTopWidth:1,borderColor:mobile.line,backgroundColor:"#FAFCFF"}}>
        {([["pencil-outline","Düzenle",()=>goEdit(l)],["account-group-outline","Ortaklar",()=>router.push(`/partner?listingId=${l.id}&tab=active` as never)],["chart-bar","İstatistik",()=>router.push(`/listing-stats/${l.id}` as never)],["dots-horizontal",busy===l.id?"…":"Diğer",()=>more(l)]] as Array<[React.ComponentProps<typeof Icon>["name"],string,()=>void]>).map(([icon,label,onPress],i)=><Pressable key={label} accessibilityRole="button" accessibilityLabel={label==="Diğer"?"Diğer işlemler":label} onPress={onPress} style={({pressed})=>({flex:1,minHeight:44,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:5,borderLeftWidth:i?1:0,borderColor:mobile.line,backgroundColor:pressed?"#EEF3FB":"transparent"})}><Icon name={icon} size={16} color={mobile.teal}/><Text style={{color:mobile.ink,fontSize:12.5,fontWeight:"700"}}>{label}</Text></Pressable>)}
      </View>
    </View>;})}
    {!visible.length&&!showDraft&&<MobileCard><Text style={ms.section}>{store.accountLoaded?"Bu görünümde ilan bulunamadı":"İlanların yükleniyor…"}</Text><Text style={ms.muted}>Diğer durumları seçebilir veya yeni bir ilan oluşturabilirsin.</Text>{store.accountLoaded&&!mine.length&&<MobileButton icon="plus" onPress={()=>router.push("/create")}>İlk ilanını ver</MobileButton>}</MobileCard>}
    {visible.length>limit&&<MobileButton secondary onPress={()=>setLimit(v=>v+20)}>Diğer ilanları göster</MobileButton>}
    {/* Satış/komisyon yönetimi: sayfa sonunda açıklamalı tek satır (çıplak düğme neyi açtığını söylemiyordu). */}
    <Pressable accessibilityRole="button" onPress={()=>router.push({pathname:"/seller",params:{view:"advanced"}} as never)} style={({pressed})=>({flexDirection:"row",alignItems:"center",gap:12,backgroundColor:pressed?"#F6F9FF":"#FFFFFF",borderWidth:1,borderColor:mobile.line,borderRadius:13,padding:14,marginTop:4})}>
      <View style={{width:38,height:38,borderRadius:10,backgroundColor:mobile.tealSoft,alignItems:"center",justifyContent:"center"}}><Icon name="handshake-outline" size={20} color={mobile.teal}/></View>
      <View style={{flex:1,gap:2}}><Text style={{color:mobile.ink,fontSize:14,fontWeight:"800"}}>Satış ve ortak yönetimi</Text><Text style={ms.muted}>Başvurular, gelen talepler, satış kaydı ve komisyon ödemeleri</Text></View>
      <Icon name="chevron-right" size={20} color={mobile.muted}/>
    </Pressable>
  </MobileScreen>;
}
