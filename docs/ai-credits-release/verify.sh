set -Eeuo pipefail
umask 077
cd /opt/tradivix/app
app=$PWD
r=/opt/tradivix/ai-credits-20261214-r1
stage=$r/preview-app
p=$r/private
old=.next-workflow-guide-en-20261214-r1
build=.next-ai-credits-20261214-r1
db=inguardy_credits_test_20261214
active(){ grep -azqx "NEXT_BUILD_DIR=$1" /proc/$(systemctl show inguardy-app -p MainPID --value)/environ; }
pg(){ runuser -u postgres -- /usr/lib/postgresql/18/bin/"$@"; }
live(){ pg psql -XAt -v ON_ERROR_STOP=1 signal_forex "$@"; }
run(){ systemd-run --quiet --wait --pipe --collect --uid=tradivix --working-directory="$stage" --property="EnvironmentFile=$r/preview.env" --setenv=NEXT_BUILD_DIR="$build" --setenv=NODE_OPTIONS=--max-old-space-size=4096 "$@"; }
active "$build"
sha256sum -c "$p/sums" >/dev/null
sha256sum -c "$p/env.sha" >/dev/null
echo "Build $(cat "$app/$build/BUILD_ID")"
for svc in inguardy-app inguardy-ai-backtest inguardy-nowpayments inguardy-academy-worker nginx;do echo "$svc $(systemctl is-active "$svc")";systemctl is-active -q "$svc";done
python3 - "$app/$build" <<'PY'
import sys,json,hashlib,pathlib,subprocess,concurrent.futures
root=pathlib.Path(sys.argv[1])
base="https://inguardy.com"
def status(path):
 return subprocess.check_output(["curl","--retry","2","-sS","-o","/dev/null","--max-time","25","-w","%{http_code} %{redirect_url}",base+path]).decode()
assert status('/login').startswith('200 ')
for path in ['/journal/playbooks','/journal/playbooks/ai','/journal/checklists','/journal/checklists/run','/journal','/dashboard/backtest/ai','/journal/analytics/discipline','/admin/dashboard','/admin/academy']:
 code=status(path)
 print(path,code[:3])
 assert code[:3] in ['302','307','308'] and 'login' in code,code[:100]
for path in ['/api/journal/playbooks','/api/journal/checklists','/api/journal/playbooks/ai','/api/journal/checklists/runs','/api/journal/trades','/api/backtest/ai','/api/journal/analytics/discipline','/api/admin/stats','/api/account/time','/api/ai/usage','/api/admin/ai-usage']:
 code=status(path)
 print(path,code[:3])
 assert code.startswith('401 '),code[:100]
manifest=json.loads((root/'app-build-manifest.json').read_text())['pages']
def compare(path):
 import urllib.parse
 raw=subprocess.check_output(["curl","--retry","2","-fsS","--max-time","40",base+'/_next/'+urllib.parse.quote(path,safe='/')])
 assert hashlib.sha256(raw).digest()==hashlib.sha256((root/path).read_bytes()).digest(),path
 return path
paths=set()
for page in ['/journal/playbooks/page','/journal/playbooks/ai/page','/journal/playbooks/[id]/page','/journal/playbooks/[id]/edit/page','/journal/checklists/page','/journal/checklists/run/page','/journal/page','/journal/[id]/page','/journal/analytics/discipline/page','/admin/dashboard/page','/dashboard/settings/page','/dashboard/backtest/ai/page']:
 matches=[k for k in manifest if k.endswith(page)]
 assert matches,page
 for k in matches: paths.update(path for path in manifest[k] if path.endswith('.js'))
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:checks=list(pool.map(compare,sorted(paths)))
print("matched static bundles",len(checks))
PY
live -c 'select count(*) from _prisma_migrations where finished_at is not null'
echo verified
