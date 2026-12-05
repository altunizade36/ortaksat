import {useCallback,useRef,useState} from "react";
import {Pressable,Text,View} from "react-native";
import {MaterialCommunityIcons as Icon} from "@/components/icons";
import {useFocusEffect,useRouter} from "expo-router";
import {LineAreaChart} from "@/components/charts";
import {supabase} from "@/lib/supabase";
import {moneyIn} from "@/lib/format";
import {saleStatusLabels} from "@/lib/status-labels";
import {useStore} from "@/lib/use-store";
import {shortDate} from "@/lib/locale";
import {Alert} from "@/lib/alert";
import {showToast} from "@/lib/toast";
import {DisputeModal} from "@/components/dispute-modal";
import type {SaleStatus} from "@/lib/types";
import {MobileButton,MobileCard,mobile,ms} from "./ui";
type Entry={id:string;listingId:string;title:string;status:SaleStatus;commissionAmount:number;createdAt:string;paidAt?:string};
type Earnings={paidTotal:number;paidCount:number;approvedTotal:number;leadCount:number;total:number;series:{label:string;value:number}[];sales:Entry[]};
const statuses:Record<SaleStatus,string>=saleStatusLabels;
export function MobileEarnings(){
 const store=useStore(),router=useRouter(),[chartW,setChartW]=useState(0),[currency,setCurrency]=useState("TRY"),[data,setData]=useState<Earnings|null>(null),[loading,setLoading]=useState(true),[moreBusy,setMoreBusy]=useState(false),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 const revision=useRef(0),moreLock=useRef(false),[disputeId,setDisputeId]=useState<string|null>(null),[actBusy,setActBusy]=useState(false);
 // ÖDEME MUTABAKATI UYGULAMADA DA KAZANÇ EKRANINDA: "satıcı ödedi" bildiriminden sonra ortağın en çok
 // ihtiyaç duyduğu "Ödemeyi Aldım" eylemi yalnız "Ayrıntılı…" ekranındaydı. Onaylı + sonuç bildirimli.
 function received(e:Entry){Alert.alert(e.status==="disputed"?"Anlaşmazlık çözüldü mü?":"Ödemeyi aldın mı?",`${moneyIn(e.commissionAmount,currency)} — Onaylarsan komisyon “Ödendi” olarak kapanır ve bu işlem geri alınamaz.`,[{text:"Vazgeç",style:"cancel"},{text:"Evet, aldım",onPress:()=>{if(actBusy)return;setActBusy(true);void store.updateSaleStatus(e.id,"paid").then(ok=>{showToast(ok?"Komisyon ödendi olarak kapandı.":"İşlem kaydedilemedi. Bağlantını kontrol edip tekrar dene.",ok?"success":"info");if(ok)setRetry(v=>v+1);}).finally(()=>setActBusy(false));}}]);}
 useFocusEffect(useCallback(()=>{const n=++revision.current;setLoading(true);setError("");setData(null);void (async()=>{try{if(!supabase)throw Error();const result=await supabase.rpc("mobile_partner_earnings",{target_currency:currency,page_offset:0});if(result.error||!result.data||!Array.isArray(result.data.sales))throw Error();if(n===revision.current)setData(result.data as Earnings);}catch{if(n===revision.current)setError("Kazanç kayıtları yüklenemedi. Tekrar dene.");}finally{if(n===revision.current)setLoading(false);}})();return()=>{revision.current++;};},[currency,retry,store.currentUser.id]));
 async function more(){if(moreLock.current||!data||!supabase)return;moreLock.current=true;setMoreBusy(true);setError("");const n=revision.current;try{const result=await supabase.rpc("mobile_partner_earnings",{target_currency:currency,page_offset:data.sales.length});if(result.error||!result.data||!Array.isArray(result.data.sales))throw Error();if(n===revision.current)setData(old=>old?{...result.data,sales:[...new Map([...old.sales,...result.data.sales as Entry[]].map(e=>[e.id,e])).values()]}:null);}catch{if(n===revision.current)setError("Diğer kazanç kayıtları yüklenemedi. Tekrar dene.");}finally{moreLock.current=false;setMoreBusy(false);}}
 const statusTone=(st:SaleStatus)=>st==="paid"?{fg:"#0F7A3D",bg:"#E7F6EC"}:st==="cancelled"?{fg:"#475467",bg:"#F2F4F7"}:st==="disputed"?{fg:"#B42318",bg:"#FDECEA"}:st==="seller_paid"?{fg:"#1D4ED8",bg:"#E8EFFE"}:{fg:"#B54708",bg:"#FEF3E2"};
 const hasSeries=!!data&&data.series.some(p=>p.value>0);
 return <View style={{gap:12}}>
  {/* Para birimi: küçük hap seçici (tam genişlik açılır liste yerine). */}
  <View style={{flexDirection:"row",alignItems:"center",gap:6}}><Text style={{flex:1,color:mobile.muted,fontSize:12.5,fontWeight:"600"}}>Para birimi</Text>{["TRY","USD","EUR"].map(c=>{const on=currency===c;return <Pressable key={c} accessibilityRole="tab" accessibilityState={{selected:on}} onPress={()=>setCurrency(c)} style={{height:32,paddingHorizontal:12,borderRadius:999,borderWidth:1,borderColor:on?mobile.ink:mobile.line,backgroundColor:on?mobile.ink:"#FFFFFF",justifyContent:"center"}}><Text style={{color:on?"#FFFFFF":mobile.ink,fontSize:12.5,fontWeight:"700"}}>{c}</Text></Pressable>;})}</View>
  {loading&&<Text style={ms.muted}>Kazançların yükleniyor…</Text>}
  {!!error&&<MobileCard><Text accessibilityRole="alert" style={ms.error}>{error}</Text><MobileButton secondary onPress={()=>data?void more():setRetry(v=>v+1)}>Tekrar dene</MobileButton></MobileCard>}
  {data&&<>
   {/* ÖZET: tek kart — ödenen (büyük) + bekleyen / müşteri kaydı (alt şerit). */}
   <View style={{backgroundColor:"#FFFFFF",borderWidth:1,borderColor:mobile.line,borderRadius:13,overflow:"hidden"}}>
    <View style={{padding:14,gap:2}}><Text style={{color:mobile.muted,fontSize:12.5,fontWeight:"600"}}>Ödenen komisyon</Text><Text style={{fontSize:28,fontWeight:"800",color:mobile.ink,letterSpacing:-0.3}}>{moneyIn(data.paidTotal,currency)}</Text><Text style={{color:mobile.muted,fontSize:12}}>{data.paidCount} satıştan · satıcıların sana ödediği</Text></View>
    <View style={{flexDirection:"row",borderTopWidth:1,borderColor:mobile.line}}>{([["Ödeme bekleyen",moneyIn(data.approvedTotal,currency),data.approvedTotal>0],["Getirdiğin müşteri",String(data.leadCount),false]] as [string,string,boolean][]).map(([label,value,warn],i)=><View key={label} style={{flex:1,paddingHorizontal:14,paddingVertical:10,gap:2,borderLeftWidth:i?1:0,borderColor:mobile.line}}><Text style={{color:mobile.muted,fontSize:12,fontWeight:"600"}}>{label}</Text><Text style={{color:warn?"#B54708":mobile.ink,fontSize:17,fontWeight:"800"}}>{value}</Text></View>)}</View>
   </View>
   {/* Grafik yalnız veri varsa; genişlik kartın gerçek iç genişliğinden ölçülür (sabit hesap taşıyordu). */}
   {hasSeries&&<View onLayout={e=>setChartW(Math.floor(e.nativeEvent.layout.width)-24)} style={{backgroundColor:"#FFFFFF",borderWidth:1,borderColor:mobile.line,borderRadius:13,padding:12,gap:8}}><Text style={{color:mobile.ink,fontSize:14,fontWeight:"800"}}>Son 6 ay · ödenen komisyon</Text>{chartW>0&&<LineAreaChart points={data.series.map(p=>({...p,label:new Date(`${p.label}T12:00:00`).toLocaleDateString("tr-TR",{month:"short"})}))} width={chartW} height={170} color={mobile.teal}/>}</View>}
   <Text style={{color:mobile.ink,fontSize:14,fontWeight:"800",marginTop:4}}>Satışların <Text style={{color:mobile.muted,fontWeight:"600"}}>· {data.total}</Text></Text>
   {data.sales.length>0&&<View style={{backgroundColor:"#FFFFFF",borderWidth:1,borderColor:mobile.line,borderRadius:13,overflow:"hidden"}}>{data.sales.map((s,i)=>{const tone=statusTone(s.status);return <View key={s.id} style={{borderTopWidth:i?1:0,borderColor:mobile.line}}>
    <Pressable accessibilityRole="link" accessibilityLabel={`${s.title||"Satış kaydı"} ilanını aç`} onPress={()=>router.push(`/listing/${s.listingId}` as never)} style={({pressed})=>({flexDirection:"row",alignItems:"center",gap:10,paddingHorizontal:14,paddingVertical:11,backgroundColor:pressed?"#F6F9FF":"#FFFFFF"})}>
     <View style={{flex:1,minWidth:0,gap:4}}><Text numberOfLines={1} style={{color:mobile.ink,fontSize:13.5,fontWeight:"700"}}>{s.title||"Satış kaydı"}</Text><View style={{flexDirection:"row",alignItems:"center",gap:8}}><View style={{flexDirection:"row",alignItems:"center",gap:4,backgroundColor:tone.bg,borderRadius:6,paddingHorizontal:7,paddingVertical:2}}><View style={{width:6,height:6,borderRadius:3,backgroundColor:tone.fg}}/><Text style={{color:tone.fg,fontSize:11,fontWeight:"800"}}>{statuses[s.status]}</Text></View><Text style={{color:mobile.muted,fontSize:12}}>{shortDate(s.paidAt||s.createdAt)}</Text></View></View>
     <Text style={{color:s.status==="paid"?"#0F7A3D":mobile.ink,fontSize:15,fontWeight:"800"}}>{moneyIn(s.commissionAmount,currency)}</Text>
    </Pressable>
    {(s.status==="seller_paid"||s.status==="disputed")&&<View style={{flexDirection:"row",gap:8,paddingHorizontal:14,paddingBottom:11}}><MobileButton compact disabled={actBusy} style={{flex:1}} onPress={()=>received(s)}>{s.status==="disputed"?"Çözüldü · aldım":"Ödemeyi aldım"}</MobileButton>{s.status==="seller_paid"&&<MobileButton compact secondary disabled={actBusy} style={{flex:1}} onPress={()=>setDisputeId(s.id)}>Sorun bildir</MobileButton>}</View>}
   </View>;})}</View>}
   {!data.total&&<MobileCard><Text style={ms.muted}>Bu para biriminde henüz satış kaydın bulunmuyor.</Text></MobileCard>}
   {data.sales.length<data.total&&<MobileButton secondary disabled={moreBusy} onPress={()=>{setError("");void more();}}>{moreBusy?"Yükleniyor…":"Diğer kazançları göster"}</MobileButton>}
   <Text style={{color:mobile.muted,fontSize:11.5,lineHeight:16}}>OrtakSat para tutmaz; komisyonu satıcı sana doğrudan öder. Tutarlar ilanın para birimine göre ayrılır, kur dönüşümü yapılmaz.</Text>
  </>}
  <Pressable accessibilityRole="button" onPress={()=>router.push("/earnings?view=advanced" as never)} style={({pressed})=>({flexDirection:"row",alignItems:"center",gap:12,backgroundColor:pressed?"#F6F9FF":"#FFFFFF",borderWidth:1,borderColor:mobile.line,borderRadius:13,padding:14})}><View style={{width:38,height:38,borderRadius:10,backgroundColor:mobile.tealSoft,alignItems:"center",justifyContent:"center"}}><Icon name="file-chart-outline" size={20} color={mobile.teal}/></View><View style={{flex:1,gap:2}}><Text style={{color:mobile.ink,fontSize:14,fontWeight:"800"}}>Ayrıntılı kazanç raporu</Text><Text style={ms.muted}>Tüm işlemler, dönem filtresi ve rapor indirme</Text></View><Icon name="chevron-right" size={20} color={mobile.muted}/></Pressable>
 <DisputeModal visible={disputeId!==null} onClose={()=>setDisputeId(null)} onSubmit={(reason)=>{const id=disputeId;setDisputeId(null);if(!id)return;void store.updateSaleStatus(id,"disputed",reason).then(ok=>{showToast(ok?"Anlaşmazlık açıldı; satıcı ve yönetim bilgilendirildi.":"Anlaşmazlık açılamadı. Tekrar dene.",ok?"success":"info");if(ok)setRetry(v=>v+1);});}}/></View>;
}
