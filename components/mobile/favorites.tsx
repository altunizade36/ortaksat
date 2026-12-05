import { isPublicPartnershipListing } from "@/lib/listing-actions";
import { HorizontalScroll } from "@/components/horizontal-scroll";
import { displayListingTitle } from "@/lib/listing-title";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { MaterialCommunityIcons as Icon } from "@/components/icons";
import { OptionSheet } from "@/components/option-sheet";
import { SafeRemoteImage } from "@/components/safe-remote-image";
import { UserAvatar } from "@/components/user-avatar";
import { useStore } from "@/lib/use-store";
import { fetchListingsByIds } from "@/lib/supabase-data";
import { useForegroundRefresh } from "@/lib/use-foreground-refresh";
import { listingPhotos, maximumPartners, priceChange } from "@/lib/mobile-listing";
import { moneyIn } from "@/lib/format";
import { searchKey } from "@/lib/locale";
import { showToast } from "@/lib/toast";
import { Alert } from "@/lib/alert";
import { COMPARE_MAX, clearCompare, toggleCompare } from "@/lib/compare";
import { FavoritesHubTabs } from "@/components/favorites-hub-tabs";
import { FAVORITE_RED } from "@/components/favorite-heart";
import { CollectionManageModal, FavoriteCollectionModal } from "@/components/favorite-collection-modal";
import type { Favorite, Listing, User } from "@/lib/types";
import { MobileBottomNav, MobileButton, MobileCard, MobileChip, MobileField, MobileScreen, IconButton, mobile, ms, useMobileLayout } from "./ui";

const tabs = ["Tümü", "Ortaklığa Açık", "Yüksek Komisyon", "Fiyatı Düşen", "Son Eklenen"];
const sorts = ["En son kaydedilen", "Fiyat: düşükten yükseğe", "Fiyat: yüksekten düşüğe"];
export function MobileFavorites() {
  const store = useStore(), router = useRouter();
  // İlan başına fiyat alarmı (varsayılan açık). Sunucu notify_price_drop_skip:<id> = true ise bildirim yazmaz.
  const prefs=(store.currentUser.preferences??{}) as Record<string,unknown>;
  const alertsOff=prefs.notify_all_off===true||prefs.notify_listings===false||prefs.notify_type_price_drop===false;
  const priceAlertOn=(id:string)=>!alertsOff&&prefs[`notify_price_drop_skip:${id}`]!==true;
  const togglePriceAlert=(id:string)=>{if(alertsOff){showToast("Fiyat bildirimleri ayarlardan kapalı");return;}const on=!priceAlertOn(id);void store.savePreferences({[`notify_price_drop_skip:${id}`]:!on}).then(ok=>showToast(ok?(on?"Fiyat düşünce haber vereceğiz":"Bu ilan için fiyat alarmı kapatıldı"):"Tercih kaydedilemedi"));};
  // Tablette kartlar tek sütunda 1100+ dp'ye uzuyordu (görsel ~350×103 şerit) → 2 sütunlu ızgara.
  const { tablet, maxWidth } = useMobileLayout();
  const gridCard = tablet ? { width: Math.floor((maxWidth - 32 - 10) / 2), marginBottom: 0 } : undefined;
  const [tab,setTab] = useState(tabs[0]), [query,setQuery] = useState(""), [search,setSearch] = useState(false);
  const [sort,setSort] = useState(sorts[0]), [menu,setMenu] = useState(false), [limit,setLimit] = useState(20);
  const [remote,setRemote] = useState<Listing[]>([]), [owners,setOwners] = useState<User[]>([]);
  const [retry,setRetry] = useState(0), [loading,setLoading] = useState(true), [failed,setFailed] = useState(false);
  const accountRef = useRef(store.currentUser.id);
  const favorites = store.favorites.filter(f=>f.userId===store.currentUser.id);
  // KOLEKSİYONLAR artık uygulamanın içinde (eskiden web düzenine atıyordu): filtre çipleri + kart klasör düğmesi + düzenle.
  const collections=Array.from(new Set(favorites.map(f=>f.collection).filter((c):c is string=>!!c)));
  const [colFilter,setColFilter]=useState<string|null>(null),[assign,setAssign]=useState<Listing[]>([]),[manageCol,setManageCol]=useState<string|null>(null);
  useEffect(()=>{if(colFilter&&!collections.includes(colFilter))setColFilter(null);},[colFilter,collections.join("|")]);
  // TOPLU SEÇİM: kaldır / koleksiyona taşı / karşılaştır.
  const [selecting,setSelecting]=useState(false),[picked,setPicked]=useState<Set<string>>(new Set());
  const exitSelecting=()=>{setSelecting(false);setPicked(new Set());};
  const togglePick=(id:string)=>setPicked(prev=>{const next=new Set(prev);if(next.has(id))next.delete(id);else next.add(id);return next;});
  const missingKey = favorites.map(f=>f.listingId).filter(id=>!store.listings.some(l=>l.id===id)).sort().join(",");
  useEffect(()=>{
    let active=true; setLoading(!!missingKey); setFailed(false);
    if(accountRef.current!==store.currentUser.id){accountRef.current=store.currentUser.id;setRemote([]);setOwners([]);}
    if(!missingKey)return;
    const ids=missingKey.split(",");
    void (async()=>{
      const rows:Listing[]=[], users:User[]=[]; let error=false;
      for(let i=0;i<ids.length;i+=300){
        const result=await fetchListingsByIds(ids.slice(i,i+300));
        if(!active)return;
        if(!result){error=true;continue;} rows.push(...result.listings);users.push(...result.users);
      }
      if(active){setRemote(previous=>error?Array.from(new Map([...previous,...rows].map(l=>[l.id,l])).values()):rows);setOwners(previous=>error?Array.from(new Map([...previous,...users].map(u=>[u.id,u])).values()):users);setFailed(error);}
    })().catch(()=>{if(active)setFailed(true);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[missingKey,retry,store.currentUser.id]);
  useForegroundRefresh(store.refreshUserData);
  const byId = useMemo(()=>new Map([...remote,...store.listings].map(l=>[l.id,l])),[remote,store.listings]);
  const rows = favorites.map(f=>({favorite:f,listing:byId.get(f.listingId)})).filter(({listing:l})=>!query||!!l&&searchKey(`${displayListingTitle(l.title)} ${l.category} ${l.location}`).includes(searchKey(query)));
  const matches = ({favorite:f,listing:l}: typeof rows[number],group:string) => group==="Tümü" || group==="Ortaklığa Açık"&&!!l&&isPublicPartnershipListing(l) || group==="Yüksek Komisyon"&&!!l&&l.commissionType==="rate"&&l.commissionValue>=15 || group==="Fiyatı Düşen"&&!!l&&priceChange(f.savedPrice,l.price)?.down || group==="Son Eklenen"&&!!f.createdAt&&Date.now()-new Date(f.createdAt).getTime()>=0&&Date.now()-new Date(f.createdAt).getTime()<7*86400000;
  const selected=rows.filter(row=>matches(row,tab)&&(!colFilter||row.favorite.collection===colFilter)).sort((a,b)=>sort===sorts[1]?(a.listing?.price??Infinity)-(b.listing?.price??Infinity):sort===sorts[2]?(b.listing?.price??0)-(a.listing?.price??0):(b.favorite.createdAt||"").localeCompare(a.favorite.createdAt||""));
  function message(l:Listing) {
    if(l.status!=="active"||l.demo||store.isUserBlocked(l.ownerId)){showToast("Bu ilan için mesaj başlatılamıyor.");return;}
    const conversation=store.startConversation(l.id,l.ownerId,"",l);
    if(conversation)router.push(`/chat/${conversation.id}` as never);else showToast("Mesaj başlatılamadı. Tekrar dene.");
  }
  function card(f:Favorite,l?:Listing) {
    if(!l)return loading?null:<MobileCard key={f.id} style={gridCard}><Text style={ms.section}>{failed?"İlan bilgisi yüklenemedi":"Kaydettiğin ilan artık yayında olmayabilir"}</Text><MobileChip label="Favorilerden kaldır" icon="heart-off-outline" onPress={()=>store.toggleFavorite(f.listingId)}/></MobileCard>;
    const photos=listingPhotos(l),owner=store.findUser(l.ownerId)||owners.find(u=>u.id===l.ownerId),change=priceChange(f.savedPrice,l.price),open=isPublicPartnershipListing(l),max=maximumPartners(l);
    const on=picked.has(l.id);
    return <MobileCard key={f.id} style={[gridCard,selecting&&on?{borderColor:mobile.teal,borderWidth:2}:null]}>
      {selecting&&<Pressable testID="native-fav-select" accessibilityRole="checkbox" accessibilityState={{checked:on}} accessibilityLabel={`${displayListingTitle(l.title)} seç`} onPress={()=>togglePick(l.id)} style={{position:"absolute",top:0,left:0,right:0,bottom:0,zIndex:2,borderRadius:14,backgroundColor:on?"#0645C914":"transparent"}}><View style={{position:"absolute",top:8,left:8,width:26,height:26,borderRadius:8,borderWidth:2,borderColor:on?mobile.teal:"#AAB4C3",backgroundColor:on?mobile.teal:"white",alignItems:"center",justifyContent:"center"}}>{on&&<Icon name="check" size={17} color="white"/>}</View></Pressable>}
      <View style={{flexDirection:"row",gap:10}}><Pressable accessibilityRole="button" accessibilityLabel={`${displayListingTitle(l.title)} ilanını aç`} onPress={()=>router.push(`/listing/${l.id}` as never)} style={{width:"32%"}}><SafeRemoteImage uri={photos[0]} style={{width:"100%",height:103,borderRadius:9}}/><Text style={{position:"absolute",bottom:4,left:4,backgroundColor:"#17232FBB",color:"white",padding:4,fontSize:9,borderRadius:5}}>{photos.length?`1/${photos.length}`:"Fotoğraf yok"}</Text></Pressable><View style={{flex:1,gap:5}}><View style={ms.row}><Text numberOfLines={2} style={{flex:1,fontWeight:"700",color:mobile.ink,fontSize:14}}>{displayListingTitle(l.title)}</Text><Pressable testID="native-fav-collection" accessibilityRole="button" accessibilityLabel={f.collection?`Koleksiyon: ${f.collection}`:"Koleksiyona ekle"} onPress={()=>setAssign([l])} hitSlop={8}><Icon name={f.collection?"folder":"folder-plus-outline"} size={21} color={f.collection?mobile.teal:mobile.muted}/></Pressable><Pressable testID="native-fav-price-alert" accessibilityRole="switch" accessibilityState={{checked:priceAlertOn(l.id)}} accessibilityLabel={priceAlertOn(l.id)?"Fiyat düşüş alarmı açık":"Fiyat düşüş alarmı kapalı"} onPress={()=>togglePriceAlert(l.id)} hitSlop={8}><Icon name={priceAlertOn(l.id)?"bell-ring-outline":"bell-off-outline"} size={21} color={priceAlertOn(l.id)?mobile.teal:mobile.muted}/></Pressable><Pressable accessibilityRole="button" accessibilityLabel={`${displayListingTitle(l.title)} favorilerden kaldır`} onPress={()=>store.toggleFavorite(l.id)} hitSlop={8}><Icon name="heart" size={23} color={FAVORITE_RED}/></Pressable></View><View style={[ms.row,{flexWrap:"wrap"}]}><Text style={{fontSize:21,fontWeight:"800",color:mobile.teal}}>{moneyIn(l.price,l.currency)}</Text>{change&&<Text style={{fontSize:10,color:change.down?mobile.teal:"#CF3154",backgroundColor:change.down?"#EFF2FC":"#FFEFF3",padding:4,borderRadius:4}}>{change.down?"↓":"↑"} %{change.percent}</Text>}</View><Text numberOfLines={1} style={ms.muted}>⌖ {l.location}</Text>{f.collection?<Text numberOfLines={1} style={{color:mobile.muted,fontSize:10}}>📁 {f.collection}</Text>:null}<Text style={{color:open?mobile.teal:mobile.muted,fontSize:10}}>{open?"Ortaklığa Açık":l.partnershipMode==="invite"?"Yalnız davetle ortaklık":"Ortaklığa Kapalı"}{open?` · ${l.commissionType==="rate"?`%${l.commissionValue}`:moneyIn(l.commissionValue,l.currency)} · ${l.partnerCount||0}/${max||"∞"} ortak`:""}</Text></View></View>
      <View style={[ms.row,{flexWrap:"wrap"}]}><Pressable accessibilityRole="button" accessibilityLabel={`${owner?.name||"Satıcı"} profilini aç`} onPress={()=>router.push(`/store/${l.ownerId}` as never)} style={{flex:1,minWidth:95,flexDirection:"row",gap:6,alignItems:"center"}}><UserAvatar uri={owner?.avatar} size={30}/><View style={{flex:1}}><Text numberOfLines={1} style={{fontWeight:"700",fontSize:11,color:mobile.ink}}>{owner?.name||"Satıcı profili"}</Text><Text style={{fontSize:10,color:mobile.muted}}>Satıcı</Text></View></Pressable>{l.ownerId!==store.currentUser.id&&<MobileChip icon="chat" label="Mesaj Gönder" onPress={()=>message(l)}/>}<MobileChip icon="open-in-new" label="İlanı Gör" onPress={()=>router.push(`/listing/${l.id}` as never)}/></View>
    </MobileCard>;
  }
  return <MobileScreen title="Favorilerim" right={<View style={ms.row}><IconButton name="magnify" label={search?"Aramayı kapat":"Favorilerde ara"} onPress={()=>{setSearch(v=>!v);setQuery("");setLimit(20);}}/>{favorites.length>0&&<IconButton name={selecting?"check":"checkbox-multiple-marked-outline"} label={selecting?"Seçimi bitir":"Seç ve düzenle"} onPress={()=>selecting?exitSelecting():setSelecting(true)}/>}<IconButton name="dots-horizontal" label="Favori seçenekleri" onPress={()=>setMenu(true)}/></View>} bottom={<MobileBottomNav active="profile"/>}>
    <View style={{marginBottom:10}}><FavoritesHubTabs active="listings"/></View>
    {search&&<MobileField placeholder="Favorilerinde ara" value={query} onChange={v=>{setQuery(v);setLimit(20);}}/>}
    <HorizontalScroll  showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:7,paddingVertical:12}}>{tabs.map(label=><MobileChip key={label} label={`${label} (${loading&&label!=="Tümü"?"…":rows.filter(r=>matches(r,label)).length})`} selected={tab===label} onPress={()=>{setTab(label);setLimit(20);}}/>)}</HorizontalScroll>
    {collections.length>0&&<HorizontalScroll showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:7,paddingBottom:12}}><MobileChip icon="folder-multiple-outline" label="Tüm koleksiyonlar" selected={!colFilter} onPress={()=>setColFilter(null)}/>{collections.map(c=><MobileChip key={c} label={`${c} (${favorites.filter(f=>f.collection===c).length})`} selected={colFilter===c} onPress={()=>{setColFilter(colFilter===c?null:c);setLimit(20);}}/>)}{colFilter&&<MobileChip icon="pencil-outline" label="Düzenle" onPress={()=>setManageCol(colFilter)}/>}</HorizontalScroll>}
    {selecting&&(()=>{const visible=selected.slice(0,limit).map(r=>r.listing).filter((l):l is Listing=>!!l),chosen=visible.filter(l=>picked.has(l.id)),allOn=visible.length>0&&chosen.length===visible.length;return <MobileCard testID="native-fav-selection-bar" style={{backgroundColor:"#EFF2FC",borderColor:mobile.teal}}><View style={ms.row}><Text style={[ms.section,{flex:1}]}>{chosen.length} ilan seçildi</Text><MobileChip label={allOn?"Seçimi temizle":"Tümünü seç"} onPress={()=>setPicked(allOn?new Set():new Set(visible.map(l=>l.id)))}/></View><View style={[ms.row,{flexWrap:"wrap"}]}><MobileChip icon="folder-move-outline" label="Koleksiyona taşı" onPress={()=>chosen.length?setAssign(chosen):showToast("Önce ilan seç")}/><MobileChip icon="compare" label="Karşılaştır" onPress={()=>{if(chosen.length<2){showToast("Karşılaştırmak için en az 2 ilan seç");return;}clearCompare();chosen.slice(0,COMPARE_MAX).forEach(l=>toggleCompare(l.id));exitSelecting();router.push("/mobile-tools?mode=compare" as never);}}/><MobileChip icon="heart-off-outline" label="Kaldır" onPress={()=>{if(!chosen.length){showToast("Önce ilan seç");return;}Alert.alert("Favorilerden kaldır",`${chosen.length} ilan favorilerinden kaldırılsın mı?`,[{text:"Vazgeç",style:"cancel"},{text:"Kaldır",style:"destructive",onPress:()=>{void store.removeFavorites(chosen.map(l=>l.id)).then(ok=>{if(ok){showToast(`${chosen.length} ilan favorilerden kaldırıldı`);exitSelecting();}});}}]);}}/><MobileChip icon="close" label="Vazgeç" onPress={exitSelecting}/></View></MobileCard>;})()}
    {!selecting&&<MobileCard style={{backgroundColor:"#EFF2FC",flexDirection:"row",alignItems:"center"}}><Icon name="heart-circle" size={30} color={mobile.teal}/><Text style={[ms.muted,{flex:1}]}>Kaydettiğin ilanları, fiyat değişikliklerini ve ortaklığa açık ürünleri buradan takip edebilirsin. Son eklenenler son 7 günde kaydettiklerindir.</Text></MobileCard>}
    {!loading&&!failed&&(()=>{const gone=favorites.filter(f=>!byId.get(f.listingId)).map(f=>f.listingId);return gone.length>0?<MobileCard style={{flexDirection:"row",alignItems:"center",gap:10}}><Icon name="heart-broken-outline" size={22} color={mobile.muted}/><Text style={[ms.muted,{flex:1}]}>{gone.length} favori ilanı artık yayında değil.</Text><MobileChip label="Temizle" icon="broom" onPress={()=>{void store.removeFavorites(gone).then(ok=>{if(ok)showToast("Yayında olmayan ilanlar favorilerden kaldırıldı");});}}/></MobileCard>:null;})()}
    {failed&&<MobileCard><Text style={ms.error}>Bazı ilanlar yüklenemedi. Kaydedilen favorilerin korunuyor.</Text><MobileChip label="Tekrar yükle" onPress={()=>setRetry(v=>v+1)}/></MobileCard>}
    <View style={tablet?{flexDirection:"row",flexWrap:"wrap",gap:10,alignItems:"flex-start",marginBottom:10}:undefined}>{selected.slice(0,limit).map(({favorite,listing})=>card(favorite,listing))}</View>
    {loading&&<Text style={ms.muted}>İlan bilgileri yükleniyor…</Text>}
    {!selected.length&&!loading&&!failed&&<MobileCard><Text style={ms.section}>{favorites.length?"Bu görünümde favori bulunamadı":"Henüz favori ilanın yok"}</Text><Text style={ms.muted}>Diğer filtreleri seçebilir veya keşfet ekranından ilan kaydedebilirsin.</Text>{favorites.length>0&&(query||tab!==tabs[0])&&<MobileButton secondary onPress={()=>{setQuery("");setTab(tabs[0]);setLimit(20);}}>Arama ve filtreleri temizle</MobileButton>}<MobileButton secondary onPress={()=>router.push("/explore")}>İlanları Keşfet</MobileButton></MobileCard>}
    {selected.length>limit&&<MobileButton secondary onPress={()=>setLimit(v=>v+20)}>Diğer favorileri göster</MobileButton>}
    <OptionSheet visible={menu} title="Favori seçenekleri" options={[...sorts,...(favorites.length?[selecting?"Seçimi Bitir":"Seç ve Düzenle"]:[]),"Fiyat Takibi","Yenile"]} value={sort} onClose={()=>setMenu(false)} onSelect={value=>{setMenu(false);if(value==="Seç ve Düzenle")setSelecting(true);else if(value==="Seçimi Bitir")exitSelecting();else if(value==="Fiyat Takibi")router.push("/mobile-tools?mode=price-watch" as never);else if(value==="Yenile"){setRetry(v=>v+1);void store.refreshUserData();}else{setSort(value);setLimit(20);}}}/>
    <FavoriteCollectionModal targets={assign} onClose={()=>{setAssign([]);if(selecting)exitSelecting();}}/>
    <CollectionManageModal name={manageCol} listingIds={manageCol?favorites.filter(f=>f.collection===manageCol).map(f=>f.listingId):[]} onClose={()=>setManageCol(null)} onRenamed={next=>setColFilter(next)}/>
  </MobileScreen>;
}
