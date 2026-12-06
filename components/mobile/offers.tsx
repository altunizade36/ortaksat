import { OfferHistory } from "@/components/offer-history";
import { displayListingTitle } from "@/lib/listing-title";
import { HorizontalScroll } from "@/components/horizontal-scroll";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@/components/icons";
import { useFocusEffect, useRouter } from "expo-router";
import { SafeRemoteImage } from "@/components/safe-remote-image";
import { AuthRequired } from "@/components/auth-gate";
import { ScreenSkeleton } from "@/components/screen-skeleton";
import { useStore } from "@/lib/use-store";
import { supabase } from "@/lib/supabase";
import { fetchListingsByIds, fetchPublicProfiles } from "@/lib/supabase-data";
import { mapOffer, offerSellerRespondLive, offerBuyerActionLive } from "@/lib/live-service";
import { moneyIn } from "@/lib/format";
import { shortDate } from "@/lib/locale";
import { parseTrPrice } from "@/lib/validation";
import { Alert } from "@/lib/alert";
import type { Listing, Offer, User } from "@/lib/types";
import { MobileBottomNav, MobileField, MobileScreen, mobile, ms } from "./ui";

/** "05 Ara · 14:32" — toLocaleString("tr-TR") Android/Hermes'te çağrı başına ~2 ms (liste donması). */
function offerStamp(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${shortDate(d)} ${d.getFullYear()} · ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}


const labels: Record<Offer["status"],string> = { pending:"Yanıt Bekliyor", countered:"Karşı Teklif", accepted:"Kabul Edildi", rejected:"Reddedildi", withdrawn:"Geri Çekildi" };
export function MobileOffers() {
  const store=useStore();
  if(!store.authReady||store.isAuthenticated&&!store.accountLoaded)return <ScreenSkeleton/>;
  if(!store.isAuthenticated)return <AuthRequired title="Tekliflerin için giriş yap"/>;
  return <Offers key={store.currentUser.id}/>;
}
function Offers() {
  const store=useStore(),router=useRouter(),account=store.currentUser.id;
  const [tab,setTab]=useState("Gelen Teklifler"),[status,setStatus]=useState<Offer["status"]|"all">("all"),[rows,setRows]=useState<Offer[]>([]),[total,setTotal]=useState(0),[extra,setExtra]=useState<Listing[]>([]),[people,setPeople]=useState<User[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[busy,setBusy]=useState(false),[counterId,setCounterId]=useState<string|null>(null),[counter,setCounter]=useState(""),[retry,setRetry]=useState(0);
  const [counts,setCounts]=useState<{incoming:number;outgoing:number}|null>(null),picked=useRef(false);
  useFocusEffect(useCallback(()=>{let alive=true;void(async()=>{try{const[a,b]=await Promise.all([supabase!.from("offers").select("id",{count:"exact",head:true}).eq("seller_id",account),supabase!.from("offers").select("id",{count:"exact",head:true}).eq("buyer_id",account)]);if(!alive)return;const next={incoming:a.count||0,outgoing:b.count||0};setCounts(next);/* Gelen teklifi olmayan alıcı boş sekmeyle karşılaşmasın. */if(!picked.current){picked.current=true;if(!next.incoming&&next.outgoing)setTab("Gönderdiğim");}}catch{/* sayaç yoksa sekmeler sayısız kalır */}})();return()=>{alive=false;};},[account]));
  const revision=useRef(0),lock=useRef(false),moreLock=useRef(false),incoming=tab==="Gelen Teklifler";
  const load=useCallback(async(offset=0)=>{
    const n=revision.current;setLoading(true);
    try{let query=supabase!.from("offers").select("*",{count:"exact"}).eq(incoming?"seller_id":"buyer_id",account);if(status!=="all")query=query.eq("status",status);const{data,count,error}=await query.order("created_at",{ascending:false}).order("id").range(offset,offset+23);if(error)throw error;if(n!==revision.current)return;const next=(data||[]).map(mapOffer);setRows(old=>offset?[...new Map([...old,...next].map(o=>[o.id,o])).values()]:next);setTotal(count||0);setError("");
      try{const profiles=await fetchPublicProfiles(next.map(o=>incoming?o.buyerId:o.sellerId));if(n===revision.current)setPeople(old=>[...new Map([...(offset?old:[]),...profiles].map(p=>[p.id,p])).values()]);}catch{if(n===revision.current)setError("Teklifler yüklendi; bazı profil bilgileri yüklenemedi.");}
    }catch{if(n===revision.current)setError("Teklifler yüklenemedi. Mevcut kayıtlar korunuyor; tekrar dene.");}finally{if(n===revision.current)setLoading(false);}
  },[account,incoming,status]);
  useFocusEffect(useCallback(()=>{revision.current++;setRows([]);setCounterId(null);setError("");void load();return()=>{revision.current++;};},[load,retry]));
  const missing=[...new Set(rows.map(o=>o.listingId))].filter(id=>!store.listings.some(l=>l.id===id)).sort().join(",");
  useEffect(()=>{let alive=true;if(missing)void fetchListingsByIds(missing.split(",")).then(result=>{if(alive&&result)setExtra(result.listings);});return()=>{alive=false;};},[missing]);
  const listings=new Map([...extra,...store.listings].map(l=>[l.id,l])),users=new Map([...people,...store.users].map(u=>[u.id,u]));
  async function act(o:Offer,action:"accepted"|"rejected"|"countered"|"withdrawn"|"accept_counter"|"reject_counter"){
    if(lock.current)return;
    if(action==="countered"&&(!/^[\d.,\s]+$/.test(counter)||parseTrPrice(counter)<=0)){setError("Pozitif ve geçerli bir karşı teklif tutarı gir.");return;}
    lock.current=true;setBusy(true);setError("");
    try{const ok=incoming?await offerSellerRespondLive(o.id,action as "accepted"|"rejected"|"countered",action==="countered"?parseTrPrice(counter):undefined):await offerBuyerActionLive(o.id,action as "withdrawn"|"accept_counter"|"reject_counter");if(!ok)throw Error();setCounterId(null);setCounter("");/* Yalnız işlenen teklifi tazele: tüm listeyi baştan yüklemek "Diğer Teklifleri Göster" ile açılan sayfaları siliyordu. */const{data:fresh}=await supabase!.from("offers").select("*").eq("id",o.id).maybeSingle();if(fresh)setRows(old=>old.map(x=>x.id===o.id?mapOffer(fresh):x));else await load();void store.refreshUserData();}catch{setError("Teklif işlemi kaydedilemedi. Güncel durumu yenileyerek tekrar dene.");}finally{lock.current=false;setBusy(false);}
  }
  async function more(){if(moreLock.current)return;moreLock.current=true;try{await load(rows.length);}finally{moreLock.current=false;}}
  const tabs:Array<[string,string,number|null]>=[["Gelen Teklifler","Gelen",counts?.incoming??null],["Gönderdiğim","Gönderdiğim",counts?.outgoing??null]];
  return <MobileScreen title="Tekliflerim" bottom={<MobileBottomNav/>}>
    <View style={{flexDirection:"row",backgroundColor:"#EEF2F7",borderRadius:10,padding:3,marginTop:12,marginBottom:10}}>
      {tabs.map(([key,label,count])=>{const on=tab===key;return <Pressable key={key} accessibilityRole="tab" accessibilityState={{selected:on}} onPress={()=>{if(!busy){setTab(key);setStatus("all");}}} style={{flex:1,alignItems:"center",justifyContent:"center",flexDirection:"row",gap:6,borderRadius:8,paddingVertical:8,backgroundColor:on?"#FFFFFF":"transparent",...(on?{shadowColor:"#0F172A",shadowOpacity:0.08,shadowRadius:3,shadowOffset:{width:0,height:1},elevation:1}:null)}}>
        <Text style={{fontSize:13.5,fontWeight:"800",color:on?mobile.ink:mobile.muted}}>{label}</Text>
        {!!count&&<View style={{backgroundColor:on?"#E8EFFE":"#E4E7EC",borderRadius:999,paddingHorizontal:6,paddingVertical:1}}><Text style={{fontSize:11,fontWeight:"800",color:on?"#1D4ED8":mobile.muted}}>{count}</Text></View>}
      </Pressable>;})}
    </View>
    <HorizontalScroll contentContainerStyle={{gap:6,marginBottom:12}}>{(["all","pending","countered","accepted","rejected","withdrawn"]as const).map(value=>{const on=status===value;return <Pressable key={value} accessibilityRole="button" accessibilityState={{selected:on}} onPress={()=>{if(!busy)setStatus(value);}} style={{borderRadius:999,borderWidth:1,borderColor:on?mobile.ink:"#E4E7EC",backgroundColor:on?mobile.ink:"#FFFFFF",paddingHorizontal:11,paddingVertical:6}}><Text style={{fontSize:12.5,fontWeight:"700",color:on?"#FFFFFF":mobile.ink}}>{value==="all"?"Tümü":labels[value]}</Text></Pressable>;})}</HorizontalScroll>
    {!!error&&<View style={{backgroundColor:"#FDECEA",borderRadius:10,padding:12,gap:8,marginBottom:10}}><Text accessibilityRole="alert" style={{color:"#B42318",fontSize:13,fontWeight:"600"}}>{error}</Text><Small label="Yenile" icon="refresh" onPress={()=>setRetry(v=>v+1)} disabled={busy}/></View>}
    {loading&&!rows.length?<Text accessibilityLiveRegion="polite" style={[ms.muted,{paddingVertical:16}]}>Yükleniyor…</Text>:null}
    {!!rows.length&&<View style={{backgroundColor:"#FFFFFF",borderRadius:12,borderWidth:1,borderColor:"#E4E7EC",overflow:"hidden"}}>
    {rows.map((o,i)=>{const l=listings.get(o.listingId),person=users.get(incoming?o.buyerId:o.sellerId),value=o.status==="countered"?o.counterAmount??o.amount:o.amount,price=(n:number)=>l?moneyIn(n,l.currency):n.toLocaleString("tr-TR"),look=TONE[o.status];return <View key={o.id} style={{paddingHorizontal:12,paddingVertical:12,gap:9,borderTopWidth:i?1:0,borderTopColor:"#EEF0F3"}}>
      <Pressable accessibilityRole="link" onPress={()=>router.push(`/listing/${o.listingId}`as never)} style={{flexDirection:"row",gap:11}}>
        <SafeRemoteImage uri={l?.imageUrl||l?.image} style={{width:58,height:58,borderRadius:8,backgroundColor:"#F2F4F7"}}/>
        <View style={{flex:1,minWidth:0,gap:3}}>
          <View style={{flexDirection:"row",alignItems:"flex-start",gap:8}}><Text numberOfLines={2} style={{flex:1,fontSize:13.5,fontWeight:"700",color:mobile.ink,lineHeight:18}}>{l?displayListingTitle(l.title):"İlan bilgisi kullanılamıyor"}</Text><View style={{backgroundColor:look.bg,borderRadius:6,paddingHorizontal:7,paddingVertical:2}}><Text style={{fontSize:11,fontWeight:"800",color:look.fg}}>{labels[o.status]}</Text></View></View>
          <Text numberOfLines={1} style={{fontSize:12,color:mobile.muted}}>{person?.name||(incoming?"Alıcı":"Satıcı")} · {offerStamp(o.createdAt)}</Text>
          <View style={{flexDirection:"row",alignItems:"baseline",gap:6,flexWrap:"wrap"}}>
            <Text style={{fontSize:16,fontWeight:"800",color:mobile.ink}}>{price(value)}</Text>
            {o.status==="countered"?<Text style={{fontSize:11.5,color:mobile.muted}}>{incoming?"karşı teklifin":"satıcının teklifi"} · ilk teklif {price(o.amount)}</Text>:l&&l.price>0&&l.price!==value?<Text style={{fontSize:11.5,color:mobile.muted,textDecorationLine:"line-through"}}>{moneyIn(l.price,l.currency)}</Text>:null}
          </View>
        </View>
      </Pressable>
      {!!o.note&&<Text style={{fontSize:12.5,color:mobile.muted,marginLeft:69,fontStyle:"italic"}}>“{o.note}”</Text>}<OfferHistory listingId={o.listingId} buyerId={o.buyerId} currency={l?.currency} viewer={incoming?"seller":"buyer"} indent={69}/>
      {counterId===o.id&&o.status==="pending"?<View style={{gap:8,marginLeft:69}}><MobileField label="Karşı teklif tutarı" numeric value={counter} onChange={setCounter}/><View style={{flexDirection:"row",gap:8}}><Small primary label="Gönder" onPress={()=>void act(o,"countered")} disabled={busy}/><Small label="Vazgeç" onPress={()=>setCounterId(null)} disabled={busy}/></View></View>:
      <View style={{flexDirection:"row",flexWrap:"wrap",gap:8,justifyContent:"flex-end"}}>
        {incoming&&o.status==="pending"&&<><Small primary icon="check" label="Kabul et" disabled={busy} onPress={()=>Alert.alert("Teklifi kabul et","Alıcının teklifini kabul etmek istiyor musun?",[{text:"Vazgeç",style:"cancel"},{text:"Kabul et",onPress:()=>void act(o,"accepted")}])}/><Small label="Karşı teklif" disabled={busy} onPress={()=>{setCounterId(o.id);setCounter("");}}/><Small danger label="Reddet" disabled={busy} onPress={()=>void act(o,"rejected")}/></>}
        {!incoming&&o.status==="countered"&&<><Small primary icon="check" label="Kabul et" disabled={busy} onPress={()=>Alert.alert("Karşı teklifi kabul et",`${price(value)} tutarındaki karşı teklif kabul edilsin mi?`,[{text:"Vazgeç",style:"cancel"},{text:"Kabul et",onPress:()=>void act(o,"accept_counter")}])}/><Small label="Reddet" disabled={busy} onPress={()=>void act(o,"reject_counter")}/></>}
        {!incoming&&["pending","countered"].includes(o.status)&&<Small danger label="Geri çek" disabled={busy} onPress={()=>Alert.alert("Teklifi geri çek","Gönderdiğin teklif geri çekilsin mi?",[{text:"Vazgeç",style:"cancel"},{text:"Geri çek",onPress:()=>void act(o,"withdrawn")}])}/>}
        {o.status==="accepted"&&<Small primary icon="message-text-outline" label={incoming?"Alıcıya yaz":"Satıcıya yaz"} onPress={()=>{/* Otomatik mesaj YOK: sohbet boş açılır, mesajı kullanıcı yazar. */const c=store.startConversation(o.listingId,incoming?o.buyerId:o.sellerId,"",l);if(c)router.push(`/chat/${c.id}`as never);else setError("Sohbet başlatılamadı. İlanın veya hesabın durumunu kontrol et.");}}/>}
      </View>}
    </View>;})}
    </View>}
    {!loading&&!error&&!rows.length&&<View style={{alignItems:"center",paddingVertical:36,paddingHorizontal:20,gap:6}}><MaterialCommunityIcons name="tag-outline" size={30} color="#98A2B3"/><Text style={{fontSize:15,fontWeight:"800",color:mobile.ink}}>{status!=="all"?"Bu durumda teklif yok":incoming?"İlanlarına henüz teklif gelmedi":"Henüz teklif vermedin"}</Text><Text style={[ms.muted,{textAlign:"center"}]}>{incoming?"Alıcılar ilanına teklif verdiğinde burada yanıtlarsın.":"Beğendiğin ilanda “Teklif ver” ile pazarlık yapabilirsin."}</Text></View>}
    {rows.length<total&&!loading&&<View style={{alignItems:"center",marginTop:12}}><Small label="Daha fazla göster" onPress={()=>void more()} disabled={busy}/></View>}
    <Text style={{fontSize:11.5,color:"#98A2B3",marginTop:14,lineHeight:16}}>Kabul edilen teklif satış veya ödeme kaydı oluşturmaz; ayrıntıları satıcıyla mesajlaşarak netleştirirsin.</Text>
  </MobileScreen>;
}

const TONE:Record<Offer["status"],{fg:string;bg:string}>={pending:{fg:"#B54708",bg:"#FEF3E2"},countered:{fg:"#1D4ED8",bg:"#E8EFFE"},accepted:{fg:"#0F7A3D",bg:"#E7F6EC"},rejected:{fg:"#B42318",bg:"#FDECEA"},withdrawn:{fg:"#475467",bg:"#F2F4F7"}};
function Small({label,icon,onPress,primary,danger,disabled}:{label:string;icon?:keyof typeof MaterialCommunityIcons.glyphMap;onPress:()=>void;primary?:boolean;danger?:boolean;disabled?:boolean}){
  const fg=primary?"#FFFFFF":danger?"#B42318":mobile.ink;
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({pressed})=>({flexDirection:"row",alignItems:"center",gap:5,borderRadius:8,borderWidth:1,borderColor:primary?mobile.teal:"#D0D5DD",backgroundColor:primary?mobile.teal:pressed?"#F2F4F7":"#FFFFFF",paddingHorizontal:12,paddingVertical:7,opacity:disabled?0.55:1})}>{icon?<MaterialCommunityIcons name={icon} size={15} color={fg}/>:null}<Text style={{fontSize:12.5,fontWeight:"700",color:fg}}>{label}</Text></Pressable>;
}
