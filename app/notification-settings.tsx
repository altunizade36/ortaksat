import{useEffect,useRef,useState}from"react";
import{Text,View}from"react-native";
import{useIsWideWeb}from"@/lib/layout";
import{showToast}from"@/lib/toast";
import{AuthRequired}from"@/components/auth-gate";
import{ScreenSkeleton}from"@/components/screen-skeleton";
import{MobileBottomNav,MobileScreen,mobile}from"@/components/mobile/ui";
import{SetPage,SetSection,SetToggle}from"@/components/settings-kit";
import{useStore}from"@/lib/use-store";
import{legacyMuteMigrationPatch,notificationGroups,notificationTypeFlag}from"@/lib/notification-preferences";
const FAIL="Bildirim tercihi kaydedilemedi. Önceki ayarın korunuyor; tekrar dene.";
export default function NotificationSettingsScreen(){const store=useStore();if(!store.authReady||store.isAuthenticated&&!store.accountLoaded)return <ScreenSkeleton/>;if(!store.isAuthenticated)return <AuthRequired title="Bildirim ayarları için giriş yap"/>;return <NotificationSettings key={store.currentUser.id}/>;}
function NotificationSettings(){const store=useStore(),prefs=store.currentUser.preferences||{},[busy,setBusy]=useState(false),[error,setError]=useState(""),lock=useRef(false),allOff=prefs.notify_all_off===true,wide=useIsWideWeb(),migratedFor=useRef<string|null>(null);
 // Eski "sustur" (notif_mute_*) seçimi burada KAPALI görünüyordu ama sunucu yalnız notify_type_* okuduğu için
 // bildirim gitmeye devam ediyordu (taşıma yalnız web bildirim listesinde çalışıyordu). Bir kez sunucuya taşı.
 useEffect(()=>{if(migratedFor.current===store.currentUser.id)return;migratedFor.current=store.currentUser.id;const patch=legacyMuteMigrationPatch(store.currentUser.preferences??{});if(!Object.keys(patch).length)return;void store.savePreferences(patch).catch(()=>false);},[store]);
 async function change(key:string,value:boolean){if(lock.current)return;lock.current=true;setBusy(true);setError("");try{if(!await store.savePreferences({[key]:value}))throw new Error();}catch{setError(FAIL);showToast(FAIL);}finally{lock.current=false;setBusy(false);}}
 return <MobileScreen title="Bildirim Ayarları" headerShown={wide} bottom={wide?undefined:<MobileBottomNav/>}><SetPage>
  {error?<View style={{backgroundColor:"#FDECEA",borderRadius:10,marginTop:10,padding:12}}><Text accessibilityRole="alert" style={{color:"#B42318",fontSize:13,fontWeight:"600"}}>{error}</Text></View>:null}
  {/* Ana anahtar en üstte: kapalıyken alt gruplar soluk ve kilitli. */}
  <SetSection hint="Tercihler yeni uygulama içi ve anlık bildirimlere uygulanır; daha önce gelenler silinmez.">
   <SetToggle first icon="bell-off-outline" label="Tüm bildirimleri kapat" detail={allOff?"Şu an hiçbir yeni bildirim almıyorsun.":"Uygulama içi ve anlık bildirimleri durdurur."} disabled={busy} value={allOff} onChange={value=>void change("notify_all_off",value)}/>
  </SetSection>
  {notificationGroups.map(group=>{const enabled=prefs[`notify_${group.key}`]!==false,live=enabled&&!allOff;return <SetSection key={group.key} title={group.title.replace(/ Bildirimleri$/,"")} style={{opacity:allOff?0.55:1}}>
   <SetToggle first label={group.title} detail={group.description} disabled={busy||allOff} value={live} onChange={value=>void change(`notify_${group.key}`,value)}/>
   {group.types.map(type=><SetToggle key={type.key} label={type.label} dim={!live} disabled={busy||!live} value={notificationTypeFlag(prefs,type.key)&&live} onChange={value=>void change(`notify_type_${type.key}`,value)}/>)}
   {group.key==="messages"&&<SetToggle label="Yalnız uygulama içinde göster" detail="Mesajlar için anlık bildirim (push) gönderilmez." dim={!live} disabled={busy||!live} value={prefs.notify_message_inapp_only===true} onChange={value=>void change("notify_message_inapp_only",value)}/>}
  </SetSection>;})}
  <SetSection title="Özetler" hint="Her pazartesi sabah, o hafta hareket olduysa tek bir uygulama içi bildirim gelir. E-posta gönderilmez." style={{opacity:allOff?0.55:1}}>
   <SetToggle first icon="calendar-week" label="Haftalık özet" detail="İlan görüntülenmeleri, yeni mesajlar, ortaklık başvuruları ve müşteri taleplerinin sayısı." dim={allOff} disabled={busy||allOff} value={prefs.weeklyDigest!==false&&!allOff} onChange={value=>void change("weeklyDigest",value)}/>
  </SetSection>
 </SetPage></MobileScreen>;
}
