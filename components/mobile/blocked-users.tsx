import{useCallback,useState}from"react";
import{Text,View}from"react-native";
import{useFocusEffect}from"expo-router";
import{UserAvatar}from"@/components/user-avatar";
import{MaterialCommunityIcons as Icon}from"@/components/icons";
import{fetchBlockedProfiles,type BlockedProfile}from"@/lib/live-service";
import{useStore}from"@/lib/use-store";
import{useIsWideWeb}from"@/lib/layout";
import{searchKey}from"@/lib/locale";
import{Alert}from"@/lib/alert";
import{SetButton,SetPage,SetSection,setStamp}from"@/components/settings-kit";
import{MobileBottomNav,MobileField,MobileScreen,mobile,ms}from"./ui";
/** Engellenenler — web + uygulama TEK bileşen (eskiden iki ayrı tasarım vardı). Arama yalnız uzun listede. */
export function MobileBlockedUsers(){const store=useStore(),wide=useIsWideWeb(),[profiles,setProfiles]=useState<BlockedProfile[]>([]),[query,setQuery]=useState(""),[loading,setLoading]=useState(true),[error,setError]=useState(""),[busy,setBusy]=useState<string|null>(null);
 const load=useCallback(async()=>{setLoading(true);setError("");try{setProfiles(await fetchBlockedProfiles(true));}catch{setError("Engellenen kullanıcılar yüklenemedi. Tekrar dene.");}finally{setLoading(false);}},[]);
 useFocusEffect(useCallback(()=>{void load();},[load]));
 const all=Array.from(new Set([...store.blockedUserIds,...profiles.map(p=>p.id)])).map(id=>profiles.find(p=>p.id===id)||{id,name:store.findUser(id)?.name||"Kullanıcı",avatarUrl:store.findUser(id)?.avatar,blockedAt:undefined});
 const rows=all.filter(p=>!query||searchKey(p.name).includes(searchKey(query))).sort((a,b)=>(b.blockedAt||"").localeCompare(a.blockedAt||""));
 function remove(profile:BlockedProfile){Alert.alert("Engeli Kaldır",`${profile.name} tekrar seninle iletişime geçebilecek. Engel kaldırılsın mı?`,[{text:"Vazgeç",style:"cancel"},{text:"Engeli Kaldır",onPress:()=>{if(busy)return;setBusy(profile.id);setError("");void store.unblockUser(profile.id).then(ok=>{if(!ok)setError("Engel kaldırılamadı. Kullanıcı listede korunuyor.");else setProfiles(ps=>ps.filter(p=>p.id!==profile.id));}).catch(()=>setError("Engel kaldırılamadı. Tekrar dene.")).finally(()=>setBusy(null));}}]);}
 return <MobileScreen title="Engellenenler" headerShown={wide} bottom={wide?undefined:<MobileBottomNav/>}><SetPage>
  <Text style={{color:mobile.muted,fontSize:13,lineHeight:19,marginTop:10}}>Engellediğin kişiler sana mesaj yazamaz ve ortaklık isteği gönderemez. Önceki mesajlar silinmez.</Text>
  {!!error&&<View style={{backgroundColor:"#FDECEA",borderRadius:10,gap:8,marginTop:12,padding:12}}><Text accessibilityRole="alert" style={{color:"#B42318",fontSize:13,fontWeight:"600"}}>{error}</Text><SetButton icon="refresh" label="Tekrar dene" onPress={()=>void load()}/></View>}
  {all.length>6&&<View style={{marginTop:12}}><MobileField placeholder="İsimle ara…" value={query} onChange={setQuery}/></View>}
  {loading&&!all.length?<Text style={[ms.muted,{paddingVertical:16}]}>Yükleniyor…</Text>:null}
  {rows.length>0&&<SetSection title={`${all.length} kişi`}>{rows.map((profile,i)=><View key={profile.id} style={{alignItems:"center",borderTopColor:"#E9EDF3",borderTopWidth:i?1:0,flexDirection:"row",gap:12,paddingHorizontal:14,paddingVertical:10}}>
   <UserAvatar uri={profile.avatarUrl} name={profile.name} size={40}/>
   <View style={{flex:1,gap:2,minWidth:0}}><Text numberOfLines={1} style={{color:mobile.ink,fontSize:14,fontWeight:"700"}}>{profile.name}</Text><Text style={{color:mobile.muted,fontSize:12}}>{profile.blockedAt?`Engellendi · ${setStamp(profile.blockedAt,false)}`:"Engellendi"}</Text></View>
   <SetButton label={busy===profile.id?"Kaldırılıyor…":"Engeli kaldır"} disabled={!!busy} onPress={()=>remove(profile)}/>
  </View>)}</SetSection>}
  {!loading&&!error&&!rows.length&&<View style={{alignItems:"center",gap:6,paddingHorizontal:20,paddingVertical:36}}><Icon name="shield-check-outline" size={30} color="#98A2B3"/><Text style={{color:mobile.ink,fontSize:15,fontWeight:"800"}}>{query?"Aramana uyan kişi yok":"Engellediğin kimse yok"}</Text>{!query&&<Text style={[ms.muted,{textAlign:"center"}]}>Bir kullanıcıyı sohbet ekranındaki menüden ya da profilinden engelleyebilirsin.</Text>}</View>}
 </SetPage></MobileScreen>;
}
