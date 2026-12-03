"""
avatar-default-check işlevini yayınlar + gizli anahtarı + 5 dakikalık pg_cron kaydını kurar, sonra bir kez çalıştırır.
    python scripts/deploy-avatar-check.py
Ortak yardımcılar scripts/deploy-feed-functions.py'den alınır (main çalışmaz).
"""
import importlib.util
import json
import os
import re
import secrets
import uuid

spec = importlib.util.spec_from_file_location("feed", os.path.join(os.path.dirname(os.path.abspath(__file__)), "deploy-feed-functions.py"))
F = importlib.util.module_from_spec(spec)
spec.loader.exec_module(F)

SLUG = "avatar-default-check"

F.sql(open(os.path.join(F.ROOT, "supabase", "migrations", "20261203210000_avatar_default_check.sql"), encoding="utf-8").read())

existing = F.sql(f"select command from cron.job where jobname = '{SLUG}'")
secret = None
if existing:
    m = re.search(r'"x-avatar-secret"\s*:\s*"([A-Za-z0-9_-]{20,})"', existing[0]["command"])
    secret = m.group(1) if m else None
secret = secret or secrets.token_urlsafe(36)
print("gizli anahtar:", F.call("/secrets", "POST", [{"name": "AVATAR_CHECK_SECRET", "value": secret}])[0])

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

cmd = (
    "select net.http_post(url := 'https://" + F.REF + ".supabase.co/functions/v1/" + SLUG + "', "
    "headers := '{\"Content-Type\":\"application/json\",\"x-avatar-secret\":\"" + secret + "\"}'::jsonb, "
    "body := '{}'::jsonb, timeout_milliseconds := 60000)"
)
F.sql(f"select cron.unschedule(jobid) from cron.job where jobname = '{SLUG}'")
F.sql(f"select cron.schedule('{SLUG}', '*/5 * * * *', $cmd$" + cmd + "$cmd$)")
print("zamanlayıcı:", F.sql(f"select jobname, schedule, active from cron.job where jobname = '{SLUG}'"))
F.sql(cmd)
print("ilk çalıştırma tetiklendi")
