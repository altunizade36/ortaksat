# Eksik kart küçük sürümlerini (<uuid>-t.jpg) üretir. backfill-thumbnails.mjs (jimp) WEBP çözemez; bu araç Pillow ile hepsini yapar.
# Kullanım: SUPABASE_SERVICE_ROLE_KEY=... python scripts/backfill-thumbnails.py .
# (2026-12-01: canlıda 78 görselin 36 küçük sürümü eksikti, bununla tamamlandı.)
import io, json, os, re, sys, urllib.request, urllib.error
from PIL import Image

root = sys.argv[1]
env = {}
for line in open(os.path.join(root, ".env"), encoding="utf-8"):
    m = re.match(r"^\s*([A-Z0-9_]+)\s*=\s*(.*)$", line.strip())
    if m: env[m.group(1)] = m.group(2).strip("'\"")
URL = env["EXPO_PUBLIC_SUPABASE_URL"].rstrip("/")
KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
H = {"apikey": KEY, "Authorization": f"Bearer {KEY}"}

def get(u, headers=None):
    return urllib.request.urlopen(urllib.request.Request(u, headers=headers or {}), timeout=60)

urls = set()
off = 0
while True:
    rows = json.load(get(f"{URL}/rest/v1/listings?select=ad_assets&limit=1000&offset={off}", H))
    for r in rows:
        for u in (r.get("ad_assets") or []):
            if isinstance(u, str): urls.add(u)
    if len(rows) < 1000: break
    off += 1000
rows = json.load(get(f"{URL}/rest/v1/listing_public_cards?select=image_url&limit=5000", H))
for r in rows:
    if r.get("image_url"): urls.add(r["image_url"])

made = failed = ok = 0
for u in sorted(urls):
    m = re.match(r"^(.*/listing-images/(.+))\.(jpe?g|png|webp)(\?.*)?$", u, re.I)
    if not m or m.group(2).endswith("-t"): continue
    thumb_url = m.group(1) + "-t.jpg"
    try:
        get(thumb_url).close(); ok += 1; continue
    except urllib.error.HTTPError:
        pass
    try:
        img = Image.open(io.BytesIO(get(u).read()))
        img = img.convert("RGB")
        if img.width > 512:
            img = img.resize((512, round(img.height * 512 / img.width)), Image.LANCZOS)
        buf = io.BytesIO(); img.save(buf, "JPEG", quality=72, optimize=True, progressive=True)
        obj = m.group(2) + "-t.jpg"
        req = urllib.request.Request(f"{URL}/storage/v1/object/listing-images/{obj}", data=buf.getvalue(), method="POST",
            headers={**H, "Content-Type": "image/jpeg", "x-upsert": "true", "cache-control": "max-age=31536000"})
        urllib.request.urlopen(req, timeout=60).close()
        made += 1
    except Exception as e:
        failed += 1
        print("FAIL", u, e)
print(f"mevcut={ok} uretilen={made} basarisiz={failed}")
