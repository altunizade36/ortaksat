-- E-posta koruması: test/sahte adreslere gönderim yok + günlük tavan (kota tükenmesi 2026-12-03).
create table if not exists private.email_send_log (
  id bigserial primary key,
  user_id uuid,
  kind text,
  sent_at timestamptz not null default now()
);
create index if not exists email_send_log_sent_at on private.email_send_log (sent_at);
revoke all on private.email_send_log from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.email_on_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_email text; v_optin boolean; v_key text; v_from text; v_site text;
  v_subject text; v_lead text; v_html text; v_recent int;
begin
  if new.type not in ('application', 'message', 'sale', 'payout', 'lead', 'review', 'price_drop', 'sold', 'offer') then return new; end if;

  select count(*) into v_recent from public.notifications
  where user_id = new.user_id
    and type in ('application', 'message', 'sale', 'payout', 'lead', 'review', 'price_drop', 'sold', 'offer')
    and created_at > now() - interval '1 hour';
  if v_recent > 6 then return new; end if;

  if new.type = 'message' then
    if exists (select 1 from public.notifications
               where user_id = new.user_id and type = 'message' and id <> new.id
                 and created_at > now() - interval '15 minutes') then
      return new;
    end if;
  end if;

  select value into v_key from private.integration_secrets where name = 'RESEND_API_KEY';
  if v_key is null or v_key = '' then return new; end if;
  select email into v_email from auth.users where id = new.user_id;
  if v_email is null then return new; end if;
  -- TEST/SAHTE ADRES: e-posta YOK (E2E testleri canlı veritabanına yazar; kota tükeniyor + geri dönen
  -- e-postalar alan adı itibarını bozuyordu). Kullanıcı yine uygulama içi bildirimi alır.
  if v_email ~* '@(ortaksat-e2e\.com|eposta\.com|example\.(com|org|net)|test\.com|mailinator\.com)$'
     or v_email ~* '\.(test|invalid|local|example|localhost)$'
     or v_email ~* '^e2e_' then
    return new;
  end if;
  -- GÜNLÜK TAVAN: 24 saatte 80 e-posta (Resend ücretsiz kota 100/gün). Aşılırsa e-posta atlanır.
  if (select count(*) from private.email_send_log where sent_at > now() - interval '24 hours') >= 80 then
    return new;
  end if;
  select coalesce(email_notifications, true) into v_optin from public.profiles where id = new.user_id;
  if v_optin is false then return new; end if;

  select value into v_from from private.integration_secrets where name = 'EMAIL_FROM';
  select value into v_site from private.integration_secrets where name = 'SITE_URL';
  v_from := coalesce(nullif(v_from, ''), 'OrtakSat <bildirim@ortaksat.com>');
  v_site := coalesce(nullif(v_site, ''), 'https://ortaksat.com');

  case new.type
    when 'message'    then v_subject := 'OrtakSat: yeni mesajın var';            v_lead := 'Hesabına yeni bir mesaj geldi. Okumak için OrtakSat''a giriş yap.';
    when 'application' then v_subject := 'OrtakSat: ortaklık güncellemesi';       v_lead := 'Ortaklık başvurularında veya durumunda bir güncelleme var. Ayrıntılar için giriş yap.';
    when 'sale'        then v_subject := 'OrtakSat: satış/komisyon güncellemesi'; v_lead := 'Bir satış veya komisyon kaydında güncelleme var. Ayrıntılar için giriş yap.';
    when 'payout'      then v_subject := 'OrtakSat: ödeme bildirimi';             v_lead := 'Komisyon/ödeme durumunda bir güncelleme var. Ayrıntılar için giriş yap.';
    when 'lead'        then v_subject := 'OrtakSat: yeni talep';                  v_lead := 'İlgili bir ilanda yeni bir alıcı talebi var. Ayrıntılar için giriş yap.';
    when 'review'      then v_subject := 'OrtakSat: yeni değerlendirme';          v_lead := 'Hakkında yeni bir değerlendirme (yorum/puan) var. Görmek için giriş yap.';
    when 'price_drop'  then v_subject := 'OrtakSat: favorinde fiyat düştü';       v_lead := 'Favori listendeki bir üründe fiyat düştü. İncelemek için giriş yap.';
    when 'sold'        then v_subject := 'OrtakSat: favorindeki ürün satıldı';    v_lead := 'Favori listendeki bir ürün satıldı. Benzerlerine bakmak için giriş yap.';
    when 'offer'       then v_subject := 'OrtakSat: teklif bildirimi';            v_lead := 'Bir ilanda teklifle ilgili bir gelişme var. Ayrıntılar için giriş yap.';
    else v_subject := 'OrtakSat bildirimi'; v_lead := 'Hesabında yeni bir gelişme var. Ayrıntılar için giriş yap.';
  end case;

  v_html := format($html$<div style="margin:0;padding:24px;background:#F4F6F8;font-family:Inter,-apple-system,Segoe UI,Roboto,Arial,sans-serif"><div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E6EAEE;border-radius:16px;overflow:hidden"><div style="background:linear-gradient(135deg,#0645C9,#09275E);padding:20px 24px"><span style="color:#FFFFFF;font-size:20px;font-weight:800">Ortak<span style="color:#E5F0FF">Sat</span></span></div><div style="padding:24px"><h1 style="margin:0 0 10px;font-size:18px;font-weight:800;color:#0F172A">%s</h1><p style="margin:0 0 20px;font-size:14px;line-height:22px;color:#475569">%s</p><a href="%s/notifications" style="display:inline-block;background:#0645C9;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:700;padding:11px 20px;border-radius:10px">OrtakSat'a giriş yap</a></div><div style="padding:16px 24px;border-top:1px solid #EEF1F4;background:#FAFBFC"><p style="margin:0;font-size:11px;line-height:16px;color:#94A3B8">Güvenliğin için bu e-posta hiçbir kişisel ayrıntı veya bağlantı içermez; tüm bilgiyi yalnızca giriş yaptıktan sonra uygulamada görürsün. OrtakSat sana asla şifre/kod sormaz. Destek: destek@ortaksat.com.</p></div></div></div>$html$, v_subject, v_lead, v_site);

  insert into private.email_send_log(user_id, kind) values (new.user_id, new.type::text);
  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'),
    body := jsonb_build_object('from', v_from, 'to', v_email, 'subject', v_subject, 'html', v_html)
  );
  return new;
exception when others then
  return new;
end;
$function$;
