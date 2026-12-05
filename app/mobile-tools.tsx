import { displayListingTitle } from "@/lib/listing-title";
import {MobilePartnerActivity} from "@/components/mobile/partner-activity";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Switch, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { MaterialCommunityIcons as Icon } from "@/components/icons";
import { SafeRemoteImage } from "@/components/safe-remote-image";
import { AuthRequired } from "@/components/auth-gate";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { MobileBottomNav, MobileButton, MobileCard, MobileChip, MobileScreen, mobile, ms } from "@/components/mobile/ui";
import { MobileRowListing } from "@/components/mobile/catalogue";
import { getRecent, subscribeRecent } from "@/lib/recent";
import { getRecentSearches, removeRecentSearch, clearRecentSearches, subscribeRecentSearches } from "@/lib/recent-searches";
import { useSavedSearches } from "@/lib/saved-searches";
import { useCompare, COMPARE_MAX } from "@/lib/compare";
import { useStore } from "@/lib/use-store";
import { fetchListingsByIds } from "@/lib/supabase-data";
import { describeAttributes } from "@/lib/category-tree";
import { moneyIn } from "@/lib/format";
import { listingPhotos, priceChange } from "@/lib/mobile-listing";
import type { Listing } from "@/lib/types";
import { Alert } from "@/lib/alert";
import { FavoritesHubTabs } from "@/components/favorites-hub-tabs";
import type { SavedFilters } from "@/lib/saved-searches";

// Kayıtlı aramanın filtre özeti (kategori · şehir/ilçe · fiyat · komisyon · sıralama) — kartta okunur satır.
function savedSummary(f?: SavedFilters): string {
  if (!f) return "Tüm kategoriler";
  const parts: string[] = [];
  parts.push(f.cat ? f.cat.split(">").map(x=>x.trim()).filter(Boolean).slice(-2).join(" › ") : "Tüm kategoriler");
  const place = [f.city || f.province, f.district].filter(Boolean).join(" / ");
  if (place) parts.push(place);
  if (f.price) parts.push(`Fiyat: ${f.price}`);
  if (f.comm) parts.push(`Komisyon ≥ ${f.comm}`);
  if (f.rate) parts.push(`Komisyon ≥ %${f.rate}`);
  if (f.open) parts.push("Ortaklığa açık");
  if (f.verified) parts.push("Doğrulanmış satıcı");
  const attrCount = Object.values(f.attr || {}).reduce((n, v) => n + (v?.length || 0), 0) + Object.keys(f.num || {}).length;
  if (attrCount) parts.push(`${attrCount} özellik filtresi`);
  return parts.join(" · ");
}

const titles:Record<string,string>={recent:"Son Görüntülenenler",searches:"Arama Geçmişim","saved-searches":"Kaydedilen Aramalar",compare:"İlan Karşılaştırma",activity:"Ortaklık Faaliyet Geçmişi","price-watch":"Fiyat Değişikliği Takibi",quality:"İlan Kalite Kontrolü"};
export default function MobileToolsScreen(){
  const {mode="recent"}=useLocalSearchParams<{mode?:string}>(),store=useStore();
  if(!store.authReady||store.isAuthenticated&&["activity","price-watch","quality"].includes(mode)&&!store.accountLoaded)return <ScreenSkeleton/>;
  if(["activity","price-watch","quality"].includes(mode)&&!store.isAuthenticated)return <AuthRequired title="Bu araç için giriş yap"/>;
  return <Tools key={mode+store.currentUser.id} mode={mode}/>;
}
function Tools({mode}:{mode:string}){
  const store=useStore(),router=useRouter(),compare=useCompare(),saved=useSavedSearches();
  const [recent,setRecent]=useState(getRecent),[searches,setSearches]=useState(getRecentSearches),[extra,setExtra]=useState<Listing[]>([]),[error,setError]=useState(false),[retry,setRetry]=useState(0),[loading,setLoading]=useState(false),[filter,setFilter]=useState("Tümü");
  useEffect(()=>subscribeRecent(setRecent),[]);
  useEffect(()=>subscribeRecentSearches(()=>setSearches(getRecentSearches())),[]);
  const [preferenceBusy,setPreferenceBusy]=useState(false),[preferenceError,setPreferenceError]=useState("");const preferenceLock=useRef(false),prefs=store.currentUser.preferences||{},globallyMuted=prefs.notify_all_off===true||prefs.notify_listings===false,priceAlerts=!globallyMuted&&prefs.notify_type_price_drop!==false;
  async function changeAlert(key:string,value:boolean){if(preferenceLock.current)return;preferenceLock.current=true;setPreferenceBusy(true);setPreferenceError("");try{if(!await store.savePreferences({[key]:value}))throw Error();}catch{setPreferenceError("Fiyat bildirimi tercihi kaydedilemedi. Önceki ayarın korunuyor.");}finally{preferenceLock.current=false;setPreferenceBusy(false);}}
  const favorites=store.favorites.filter(f=>f.userId===store.currentUser.id);
  const ids=mode==="compare"?compare.ids:mode==="recent"?recent:mode==="price-watch"?favorites.map(f=>f.listingId):[];
  const missing=[...new Set(ids)].filter(id=>!store.listings.some(l=>l.id===id)).sort().join(",");
  useEffect(()=>{let alive=true;setExtra([]);setError(false);setLoading(!!missing);if(missing)void fetchListingsByIds(missing.split(",")).then(r=>{if(alive){if(!r)setError(true);else setExtra(r.listings);}}).catch(()=>{if(alive)setError(true);}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};},[missing,retry]);
  const map=new Map([...extra,...store.listings].map(l=>[l.id,l])),items=ids.map(id=>map.get(id)).filter((l):l is Listing=>!!l);
  const open=(id:string)=>router.push(`/listing/${id}` as never);
  const card=(l:Listing)=><MobileRowListing key={l.id} listing={l}/>;
  const mine=store.listings.filter(l=>l.ownerId===store.currentUser.id);
  const compareFields=[...new Set(items.flatMap(l=>describeAttributes(l.attributes||{}).map(a=>a.label)))];
  return <MobileScreen title={titles[mode]||"OrtakSat Araçları"} bottom={<MobileBottomNav/>}>
    {error&&<MobileCard><Text style={ms.error}>Bazı ilanlar yüklenemedi. Seçimlerin korunuyor.</Text><MobileButton secondary onPress={()=>setRetry(v=>v+1)}>Tekrar Dene</MobileButton></MobileCard>}
    {loading&&<Text style={ms.muted}>İlanlar yükleniyor…</Text>}
    {mode==="recent"&&<><Text style={[ms.muted,{marginBottom:12}]}>Bu cihazda son görüntülediğin ilanlar.</Text>{items.map(card)}{!items.length&&!loading&&<MobileCard><Text style={ms.muted}>Henüz görüntülediğin bir ilan yok.</Text><MobileButton onPress={()=>router.push("/explore")}>İlanları Keşfet</MobileButton></MobileCard>}</>}
    {mode==="searches"&&<><Text style={[ms.muted,{marginBottom:12}]}>Bu cihazdaki son aramalarını yönet.</Text>{searches.map(q=><MobileCard key={q}><View style={ms.row}><Pressable accessibilityRole="button" accessibilityLabel={`${q} aramasını aç`} onPress={()=>router.push({pathname:"/explore",params:{q,view:"list"}} as never)} style={{flex:1}}><Text style={ms.section}>{q}</Text></Pressable><MobileChip label="Sil" icon="close" onPress={()=>removeRecentSearch(q)}/></View><MobileChip label="Aramayı Kaydet" icon="bookmark-outline" onPress={()=>saved.add(q)}/></MobileCard>)}{searches.length>0&&<MobileButton secondary onPress={()=>Alert.alert("Arama Geçmişini Temizle","Bu cihazdaki son aramalar silinsin mi?",[{text:"Vazgeç",style:"cancel"},{text:"Temizle",onPress:clearRecentSearches}])}>Geçmişi Temizle</MobileButton>}{!searches.length&&<Text style={ms.muted}>Arama geçmişin boş.</Text>}</>}
    {mode==="saved-searches"&&<><View style={{marginBottom:12}}><FavoritesHubTabs active="searches"/></View>{store.isAuthenticated&&(()=>{const on=!globallyMuted&&prefs.notify_type_saved_search!==false;return <MobileCard><View style={ms.row}><View style={{flex:1,gap:5}}><Text style={ms.section}>Yeni ilan bildirimi</Text><Text style={ms.muted}>Kayıtlı aramana uyan yeni ilan yayınlanınca haber verelim (en sık 3 saatte bir).</Text></View><Switch {...({ activeThumbColor: "#FFFFFF" } as object)} accessibilityLabel="Kayıtlı arama bildirimi" value={on} disabled={preferenceBusy||globallyMuted} onValueChange={v=>void changeAlert("notify_type_saved_search",v)} trackColor={{false:mobile.line,true:mobile.teal}} thumbColor="#FFFFFF" ios_backgroundColor={mobile.line}/></View>{globallyMuted&&<Text style={ms.muted}>Genel bildirim veya ilan bildirimleri kapalı. Açmak için bildirim ayarlarını kullan.</Text>}</MobileCard>;})()}{preferenceError&&<Text accessibilityRole="alert" style={ms.error}>{preferenceError.replace("Fiyat bildirimi","Bildirim")}</Text>}{saved.error&&<Text style={ms.error}>{saved.error}</Text>}{saved.items.length>0&&<Text style={[ms.muted,{marginBottom:8}]}>{saved.items.length}/12 kayıtlı arama</Text>}{saved.items.map(s=><MobileCard key={s.id}><View style={ms.row}><Icon name="bookmark" size={20} color={mobile.teal}/><Text style={[ms.section,{flex:1}]}>{s.q||"Filtrelenmiş arama"}</Text></View><Text style={ms.muted}>{savedSummary(s.f)}</Text><Text style={[ms.muted,{fontSize:11}]}>Kaydedildi: {new Date(s.ts).toLocaleDateString("tr-TR")}</Text><View style={ms.row}><MobileButton secondary style={{flex:1}} onPress={()=>router.push({pathname:"/explore",params:{q:s.q,view:"list",saved:JSON.stringify(s.f||{})}} as never)}>Aramayı Aç</MobileButton><MobileChip label="Kaydı Sil" icon="delete-outline" onPress={()=>Alert.alert("Kayıtlı aramayı sil",`"${s.q||"Filtrelenmiş arama"}" silinsin mi?`,[{text:"Vazgeç",style:"cancel"},{text:"Sil",style:"destructive",onPress:()=>saved.remove(s.id)}])}/></View></MobileCard>)}{!saved.items.length&&<MobileCard><Text style={ms.section}>Henüz kaydettiğin arama yok</Text><Text style={ms.muted}>Keşfet'te arama yapıp filtreleri seçtikten sonra "Aramayı kaydet" ile ekleyebilirsin; uyan yeni ilan gelince haber veririz.</Text><MobileButton onPress={()=>router.push("/explore")}>Keşfet'te Ara</MobileButton><MobileButton secondary onPress={()=>router.push("/mobile-tools?mode=searches" as never)}>Arama Geçmişim</MobileButton></MobileCard>}</>}
    {mode==="compare"&&<><Text style={[ms.muted,{marginBottom:12}]}>En fazla {COMPARE_MAX} ilan karşılaştırabilirsin. Aynı kategorideki ilanları seçmek daha anlamlıdır.</Text><ScrollView style={{ flexGrow: 0 }} horizontal><View><View style={ms.row}><View style={{width:90}}/>{items.map(l=><View key={l.id} style={{width:140,gap:7,padding:8}}><SafeRemoteImage uri={l.imageUrl||l.image} style={{width:124,height:85,borderRadius:9}}/><Text numberOfLines={2} style={{color:mobile.ink,fontWeight:"700",fontSize:12}}>{displayListingTitle(l.title)}</Text><Text style={{color:mobile.teal,fontWeight:"800"}}>{moneyIn(l.price,l.currency)}</Text><MobileChip label="Kaldır" onPress={()=>compare.remove(l.id)}/><MobileButton secondary onPress={()=>open(l.id)}>İlana Git</MobileButton></View>)}</View>{compareFields.map(label=><View key={label} style={{flexDirection:"row",borderBottomWidth:1,borderColor:mobile.line}}><Text style={{width:98,padding:7,fontSize:11,color:mobile.muted}}>{label}</Text>{items.map(l=><Text key={l.id} style={{width:148,padding:7,color:mobile.ink,fontSize:11}}>{describeAttributes(l.attributes||{}).find(a=>a.label===label)?.value||"Belirtilmedi"}</Text>)}</View>)}</View></ScrollView><Text style={[ms.section,{marginVertical:15}]}>İlan Seç ({compare.ids.length}/{COMPARE_MAX})</Text>{store.listings.filter(l=>l.status==="active"&&!compare.has(l.id)).slice(0,12).map(l=><MobileCard key={l.id}><Text style={ms.label}>{displayListingTitle(l.title)}</Text><MobileChip label="Karşılaştırmaya Ekle" onPress={()=>compare.toggle(l.id)}/></MobileCard>)}</>}
    {mode==="price-watch"&&<><MobileCard><View style={ms.row}><View style={{flex:1,gap:5}}><Text style={ms.section}>Fiyat Düşüşlerini Bildir</Text><Text style={ms.muted}>Favorilerindeki ilanların fiyatı düştüğünde bildirim al.</Text></View><Switch {...({ activeThumbColor: "#FFFFFF" } as object)} accessibilityLabel="Fiyat Düşüşlerini Bildir" value={priceAlerts} disabled={preferenceBusy||globallyMuted} onValueChange={v=>void changeAlert("notify_type_price_drop",v)} trackColor={{false:mobile.line,true:mobile.teal}} thumbColor="#FFFFFF" ios_backgroundColor={mobile.line}/></View>{globallyMuted&&<Text style={ms.muted}>Genel bildirim veya ilan bildirimleri kapalı. Açmak için bildirim ayarlarını kullan.</Text>}<MobileButton secondary onPress={()=>router.push("/notification-settings" as never)}>Bildirim Ayarları</MobileButton></MobileCard>{preferenceError&&<Text accessibilityRole="alert" style={ms.error}>{preferenceError}</Text>}<View style={[ms.wrap,{marginBottom:14}]}>{["Tümü","Fiyatı Düşen","Fiyatı Artan"].map(f=><MobileChip key={f} label={f} selected={f===filter} onPress={()=>setFilter(f)}/>)}</View><Text style={[ms.muted,{marginBottom:10}]}>Değişim, favoriye eklediğinde kaydedilen fiyatla karşılaştırılır; tam fiyat geçmişi değildir.</Text>{favorites.map(f=>{const l=map.get(f.listingId);if(!l)return null;const change=priceChange(f.savedPrice,l.price);if(filter!=="Tümü"&&(!change||change.down!==(filter==="Fiyatı Düşen")))return null;return <MobileCard key={f.id}><Pressable accessibilityRole="button" accessibilityLabel={`${displayListingTitle(l.title)} fiyatını gör`} onPress={()=>open(l.id)} style={ms.row}><SafeRemoteImage uri={l.imageUrl||l.image} style={{width:65,height:65,borderRadius:8}}/><View style={{flex:1,gap:6}}><Text style={ms.section}>{displayListingTitle(l.title)}</Text><Text style={{color:mobile.teal,fontWeight:"800"}}>{moneyIn(l.price,l.currency)}</Text><Text style={ms.muted}>{f.savedPrice?`Kaydedilen fiyat: ${moneyIn(f.savedPrice,l.currency)}`:"Eski fiyat kaydı bulunmuyor"}{change?` · ${change.down?"↓":"↑"} %${change.percent}`:""}</Text></View></Pressable><MobileButton secondary icon={prefs[`notify_price_drop_skip:${l.id}`]===true?"bell-off-outline":"bell-outline"} disabled={preferenceBusy} onPress={()=>void changeAlert(`notify_price_drop_skip:${l.id}`,prefs[`notify_price_drop_skip:${l.id}`]!==true)}>{prefs[`notify_price_drop_skip:${l.id}`]===true?"Bu İlanın Bildirimlerini Aç":"Bu İlanın Bildirimlerini Kapat"}</MobileButton></MobileCard>;})}{!favorites.length&&<Text style={ms.muted}>Takip için önce bir ilanı favorilerine ekle.</Text>}{favorites.length>0&&!loading&&!favorites.some(f=>{const l=map.get(f.listingId);if(!l)return false;const c=priceChange(f.savedPrice,l.price);return filter==="Tümü"||!!c&&c.down===(filter==="Fiyatı Düşen");})&&<Text style={ms.muted}>Bu görünümde takip edilen ilan bulunmuyor.</Text>}</>}
    {mode==="activity"&&<MobilePartnerActivity/>}
    {mode==="quality"&&<><Text style={[ms.muted,{marginBottom:12}]}>Bu kontrol içerik alanlarının doluluğunu değerlendirir; satış veya sıralama garantisi vermez.</Text>{mine.map(l=>{const checks=[{label:"En az 3 fotoğraf",ok:listingPhotos(l).length>=3},{label:"Açıklama en az 100 karakter",ok:l.description.trim().length>=100},{label:"Konum belirtilmiş",ok:!!l.provinceId&&!!l.districtId},{label:"Kategori özellikleri girilmiş",ok:Object.keys(l.attributes||{}).some(k=>!k.startsWith("_"))},{label:"Fiyat belirtilmiş",ok:l.price>0}];return <MobileCard key={l.id}><Text style={ms.section}>{displayListingTitle(l.title)}</Text><Text style={{fontSize:27,fontWeight:"800",color:mobile.teal}}>{checks.filter(c=>c.ok).length*20}/100</Text>{checks.map(c=><View key={c.label} style={ms.row}><Icon name={c.ok?"check-circle":"alert-circle-outline"} color={c.ok?"#079D6D":"#EF9B26"} size={20}/><Text style={ms.muted}>{c.label}</Text></View>)}<MobileButton secondary onPress={()=>router.push(`/listing-edit/${l.id}` as never)}>İlanı Düzenle</MobileButton></MobileCard>;})}{!mine.length&&<Text style={ms.muted}>Kontrol edilecek ilanın bulunmuyor.</Text>}</>}
  </MobileScreen>;
}
