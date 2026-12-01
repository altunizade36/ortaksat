// Kategori öneri motoru regresyon denetimi: gerçek arama ifadeleri DOĞRU dala gitmeli.
// Kullanım: node --experimental-strip-types scripts/check-category-search.mts
// (2026-12-02 taramasında "ofis sandalyesi"→Sandal, "temizlik şirketi"→sirke, "arı"→parfüm gibi ~45 yanlış
// yönlenme bulunup HINTS ile düzeltildi; bu liste onların geri gelmesini engeller.)
import { suggestCategories } from "../lib/category-tree.ts";

const EXPECT: Array<[string, string]> = [
  ["ofis sandalyesi", "İkinci El & Sıfır Alışveriş › Ev & Yaşam › Mobilya › Ofis Koltuğu"],
  ["kol saati", "İkinci El & Sıfır Alışveriş › Moda › Saat"],
  ["güneş gözlüğü", "İkinci El & Sıfır Alışveriş › Moda › Gözlük"],
  ["kar lastiği", "Yedek Parça, Aksesuar, Donanım & Tuning › Otomotiv Ekipmanları › Jant & Lastik › Lastik (Kış)"],
  ["köpek tasması", "İkinci El & Sıfır Alışveriş › Evcil Hayvan Ürünleri › Tasma & Gezdirme"],
  ["yavru kedi", "Hayvanlar Alemi › Sahiplendirme › Kedi"],
  ["mağaza", "Emlak › İş Yeri › Satılık › Dükkan & Mağaza"],
  ["mağaza mankeni", "İş Makineleri & Sanayi"],
  ["büro", "Emlak › İş Yeri › Satılık › Ofis & Büro"],
  ["devremülk", "Emlak › Devre Mülk"],
  ["ev arkadaşı", "Emlak › Oda / Yurt / Pansiyon › Kiralık Oda"],
  ["kooperatif", "Emlak › Konut › Satılık › Özel Konut Tipleri › Kooperatif Dairesi"],
  ["satılık arsa", "Emlak › Arsa / Arazi › Satılık"],
  ["sahibinden satılık daire", "Emlak › Konut › Satılık › Daire"],
  ["günlük kiralık araç", "Vasıta › Kiralık Araçlar"],
  ["günlük kiralık daire", "Emlak › Konut › Turistik Günlük Kiralık"],
  ["kiralık daire", "Emlak › Konut › Kiralık › Daire"],
  ["renault clio", "Vasıta › Otomobil › Renault › Clio"],
  ["tır", "Vasıta › Ağır Vasıta"],
  ["motor", "Vasıta › Motosiklet"],
  ["motor yağı", "Yedek Parça, Aksesuar, Donanım & Tuning › Otomotiv Ekipmanları › Akü, Yağ & Bakım › Motor Yağı"],
  ["taksi plakası", "Vasıta › Ticari Hat & Ticari Plaka"],
  ["kazalı araç", "Vasıta › Hasarlı Araçlar"],
  ["fren balatası", "Yedek Parça, Aksesuar, Donanım & Tuning › Otomotiv Ekipmanları › Yedek Parça › Otomobil & Arazi Aracı"],
  ["kepçe", "İş Makineleri & Sanayi › İş Makineleri"],
  ["sera", "Emlak › Arsa / Arazi"],
  ["sera naylonu", "İş Makineleri & Sanayi › Tarım Makineleri"],
  ["boyacı", "Ustalar & Hizmetler › Ev Tadilat & Dekorasyon"],
  ["temizlik şirketi", "Ustalar & Hizmetler › Temizlik & Bakım"],
  ["temizlikçi kadın", "Yardımcı Arayanlar"],
  ["matematik özel ders", "Özel Ders & Eğitim › Akademik Dersler › Matematik"],
  ["yazılımcı", "İş İlanları › Bilişim & Yazılım"],
  ["arı", "Hayvanlar Alemi › Böcekler & Arıcılık"],
  ["arı kovanı", "Hayvanlar Alemi › Çiftlik & Hayvancılık Ekipmanı"],
  ["iphone", "İkinci El & Sıfır Alışveriş › Telefon & Aksesuar › Cep Telefonu"],
  ["airfryer", "İkinci El & Sıfır Alışveriş › Küçük Ev Aletleri"],
  ["kurbanlık", "Hayvanlar Alemi › Büyükbaş Hayvanlar"],
  ["granit küptaş", "Ustalar & Hizmetler › Ev Tadilat & Dekorasyon"],
];

let fail = 0;
for (const [q, want] of EXPECT) {
  const got = suggestCategories(q, 1)[0]?.labels.join(" › ") ?? "-";
  const ok = got.startsWith(want);
  if (!ok) fail++;
  console.log(`${ok ? "✓" : "✗"} ${q} → ${got}${ok ? "" : `   (beklenen: ${want})`}`);
}
console.log(fail ? `\n${fail} yanlış yönlenme` : `\nTümü doğru (${EXPECT.length})`);
process.exit(fail ? 1 : 0);
