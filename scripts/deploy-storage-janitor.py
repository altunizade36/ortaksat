"""
Depo hijyeni: migrasyonu uygular, storage-janitor işlevini yayınlar, gizli anahtarı kurar, önce KURU
ÇALIŞTIRMA (hiçbir şey taşımaz/silmez) sonucunu yazdırır, sonra her gece 04:10 pg_cron kaydını kurar.
    python scripts/deploy-storage-janitor.py            # kurar + kuru çalıştırma raporu
    python scripts/deploy-storage-janitor.py --run      # ayrıca bir kez GERÇEK çalıştırır (çöpe taşır)
Taşınan dosyalar 30 gün `_trash/<gün>/` altında durur (geri alınabilir), sonra kalıcı silinir.
"""
import importlib.util
import json
import os
import re
import secrets
import sys
import urllib.request
import uuid

spec = importlib.util.spec_from_file_location("feed", os.path.join(os.path.dirname(os.path.abspath(__file__)), "deploy-feed-functions.py"))
F = importlib.util.module_from_spec(spec)
spec.loader.exec_module(F)

SLUG = "storage-janitor"
F.sql(open(os.path.join(F.ROOT, "supabase", "migrations", "20261205140000_storage_hygiene.sql"), encoding="utf-8").read())

existing = F.sql(f"select command from cron.job where jobname = '{SLUG}'")
secret = None
if existing:
    m = re.search(r'"x-janitor-secret"\s*:\s*"([A-Za-z0-9_-]{20,})"', existing[0]["command"])
    secret = m.group(1) if m else None
secret = secret or secrets.token_urlsafe(36)
print("gizli anahtar:", F.call("/secrets", "POST", [{"name": "STORAGE_JANITOR_SECRET", "value": secret}])[0])

boundary = "----ortaksat" + uuid.uuid4().hex
meta = {"name": SLUG, "entrypoint_path": "index.ts", "verify_jwt": False}
body = (
    f'--{boundary}\r\nContent-Disposition: form-data; name="metadata"\r\nContent-Type: application/json\r\n\r\n{json.dumps(meta)}\r\n'.encode()
    + f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="index.ts"\r\nContent-Type: application/typescript\r\n\r\n'.encode()
    + F.read(os.path.join(F.FUNCS, SLUG, "index.ts")).encode("utf-8")
    + f"\r\n--{boundary}--\r\n".encode()
)
st, out = F.call(f"/functions/deploy?slug={SLUG}", "POST", raw=body, headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
print("işlev:", st, out if st >= 300 else out.get("version"))


def invoke(dry):
    req = urllib.request.Request(
        f"https://{F.REF}.supabase.co/functions/v1/{SLUG}", method="POST",
        data=json.dumps({"dry_run": dry}).encode(),
        headers={"Content-Type": "application/json", "x-janitor-secret": secret})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read().decode("utf-8"))


rep = invoke(True)
print("KURU ÇALIŞTIRMA:", json.dumps({k: (v if not isinstance(v, list) else len(v)) for k, v in rep.items()}, ensure_ascii=False))
for x in rep.get("trashed", []):
    print("  sahipsiz:", x)
for x in rep.get("invalid", []):
    print("  görsel değil:", x)

cmd = (
    "select net.http_post(url := 'https://" + F.REF + ".supabase.co/functions/v1/" + SLUG + "', "
    "headers := '{\"Content-Type\":\"application/json\",\"x-janitor-secret\":\"" + secret + "\"}'::jsonb, "
    "body := '{}'::jsonb, timeout_milliseconds := 120000)"
)
F.sql(f"select cron.unschedule(jobid) from cron.job where jobname = '{SLUG}'")
F.sql(f"select cron.schedule('{SLUG}', '10 4 * * *', $cmd$" + cmd + "$cmd$)")
print("zamanlayıcı:", F.sql(f"select jobname, schedule, active from cron.job where jobname in ('{SLUG}', 'prune-logs')"))

if "--run" in sys.argv:
    print("GERÇEK ÇALIŞTIRMA:", json.dumps(invoke(False), ensure_ascii=False)[:2000])
