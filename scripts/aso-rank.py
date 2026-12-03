# App Store TR arama sirasi: python scripts/aso-rank.py "kelime1|kelime2|..." (Apple herkese acik arama servisi; biz=uygulamamizin sirasi)
import json, sys, time, urllib.parse, urllib.request
APP = 6839320320
terms = sys.argv[1].split("|")
for t in terms:
    url = "https://itunes.apple.com/search?" + urllib.parse.urlencode({"term": t, "country": "tr", "entity": "software", "limit": 200, "lang": "tr_tr"})
    try:
        d = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "aso-check"}), timeout=20))
    except Exception as e:
        print(f"{t:22} HATA {e}"); continue
    res = d.get("results", [])
    pos = next((i + 1 for i, r in enumerate(res) if r.get("trackId") == APP), None)
    top = ", ".join(r["trackName"][:22] for r in res[:4])
    print(f"{t:22} sonuç={len(res):3} biz={pos or '-':>4}  ilk: {top}")
    time.sleep(1.2)
