-- Müşteri (lead) ara aşamaları: ilk görüşme → RANDEVU → TEKLİF VERİLDİ → satın almaya hazır → satış / vazgeçti.
-- Komisyon/satış akışı yalnız 'converted' değerine bağlıdır; yeni değerler para akışını etkilemez.
alter type public.lead_status add value if not exists 'appointment' after 'contacted';
alter type public.lead_status add value if not exists 'offer_made' after 'appointment';
