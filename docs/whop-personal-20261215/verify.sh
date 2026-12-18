set -euo pipefail
cd /opt/tradivix/whop-personal-20261215-r1
p=$PWD/private
if [ "${1:-preview}" = live ];then app=/opt/tradivix/app;else app=$PWD/preview-app;fi
build=$app/.next-whop-personal-20261215-r1
(cd "$app" && sha256sum -c "$p/sums" >/dev/null)
node - "$build" <<'JS'
const fs=require('fs'),path=require('path'),assert=require('assert')
const env=require("util").parseEnv(fs.readFileSync("/etc/inguardy/whop.env","utf8"))
const root=process.argv[2]
const sb=require("util").parseEnv(fs.readFileSync("/etc/inguardy/whop-sandbox.env","utf8"))
const keys=[env.WHOP_API_KEY,env.WHOP_WEBHOOK_SECRET,sb.WHOP_SANDBOX_API_KEY,sb.WHOP_SANDBOX_WEBHOOK_SECRET]
assert(new Set(keys).size===4)
assert(keys.every(x=>x?.length>10))
let n=0
for(const f of fs.readdirSync(root+"/static",{recursive:true})){
 const file=path.join(root,"static",f)
 if(!fs.statSync(file).isFile())continue
 const data=fs.readFileSync(file)
 if(keys.some(k=>data.includes(k)))throw Error("Client asset secret detected")
 n++
}
console.log("scanned",n,"assets")
const manifest=require(root+'/server/app-paths-manifest.json')
for(const route of ['/api/account/whop-sandbox/route','/admin/payments/whop-sandbox/page','/api/admin/payments/whop-sandbox/route','/api/webhooks/whop/sandbox/route','/api/billing/client-error/route','/api/webhooks/whop/route','/api/admin/billing/route','/api/admin/billing/plans/route','/api/billing/route','/api/billing/checkout/route','/api/ai/usage/route','/api/payments/nowpayments/ipn/route'])assert(manifest[route])
JS
if [ "${1:-preview}" != live ];then exit 0;fi
nginx -t
for svc in inguardy-app inguardy-ai-backtest inguardy-academy-worker inguardy-nowpayments inguardy-trc20-payments inguardy-tron-treasury inguardy-whop.timer nginx;do echo "$svc $(systemctl is-active "$svc")";systemctl is-active -q "$svc";done
echo "Whop last run" "$(systemctl show inguardy-whop.service -p Result --value)"
echo "BUILD_ID $(cat "$build/BUILD_ID")"
for key in WHOP_ENABLED WHOP_API_KEY WHOP_WEBHOOK_SECRET WHOP_SANDBOX_ENABLED WHOP_SANDBOX_API_KEY WHOP_SANDBOX_WEBHOOK_SECRET WHOP_SANDBOX_COMPANY_ID;do grep -azq "^$key=." /proc/$(systemctl show inguardy-app -p MainPID --value)/environ;done
python3 - "$build" <<'PY'
import sys,json,hashlib,pathlib,subprocess,concurrent.futures,urllib.parse
root=pathlib.Path(sys.argv[1])
base="https://inguardy.com"
def status(path):
 return subprocess.check_output(["curl","--retry","2","-sS","-o","/dev/null","--max-time","25","-w","%{http_code} %{redirect_url}",base+path]).decode()
for path in ['/login','/pricing','/api/plans','/api/billing']:
 assert status(path).startswith('200 '),path
for path in ['/admin/payments/whop-sandbox','/premium?days=30','/premium?days=180','/premium','/dashboard/academy?test=1','/journal/playbooks','/journal/checklists','/dashboard/backtest/ai','/admin/payments','/admin/plans']:
 code=status(path)
 assert code[:3] in ['302','307','308'] and 'login' in code,path
for path in ['/api/account/whop-sandbox','/api/admin/payments/whop-sandbox','/api/journal/checklists','/api/journal/playbooks/ai','/api/backtest/ai','/api/admin/stats','/api/account/time','/api/ai/usage','/api/admin/ai-usage','/api/billing?account=1','/api/admin/billing','/api/admin/billing/plans']:
 assert status(path).startswith('401 '),path
for path,expected in [('/api/account/whop-sandbox',401),('/api/billing/client-error',401),('/api/billing/checkout',401),('/api/payments/nowpayments/create',401),('/api/payments/create',401),('/api/webhooks/whop',401),('/api/dashboard/academy/managed/assessment',401)]:
 code=subprocess.check_output(["curl","-sS","-o","/dev/null","--max-time","25","-w","%{http_code}",'-H','Content-Type: application/json','-d','{}',base+path]).decode()
 assert int(code)==expected,(path,code)
manifest=json.loads((root/'app-build-manifest.json').read_text())['pages']
def compare(path):
 raw=subprocess.check_output(["curl","--retry","2","-fsS","--max-time","40",base+'/_next/'+urllib.parse.quote(path,safe='/')])
 assert hashlib.sha256(raw).digest()==hashlib.sha256((root/path).read_bytes()).digest(),path
 return path
paths=set()
for page in ['/admin/payments/whop-sandbox/page','/pricing/page','/premium/page','/dashboard/academy/page','/admin/payments/page','/admin/plans/page','/journal/playbooks/ai/page','/dashboard/settings/page','/dashboard/backtest/ai/page']:
 matches=[k for k in manifest if k.endswith(page)]
 assert matches,page
 for k in matches: paths.update(path for path in manifest[k] if path.endswith('.js'))
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:checks=list(pool.map(compare,sorted(paths)))
print("matched bundles",len(checks))
assert status('/_next/static/chunks/1469-593fb9dbfb79c8ea.js').startswith('200 ')
assert '1469-593fb9dbfb79c8ea.js' not in str(manifest['/premium/page'])
PY
runuser -u postgres -- psql -XAt -v ON_ERROR_STOP=1 signal_forex <<'SQL'
select count(*) from _prisma_migrations where finished_at is not null;
select count(*) from "User";
select status,count(*) from "Payment" group by status;
select count(*) from "Subscription";
select count(*) from "Trade";
select count(*) from "AcademyProgress";
select count(*) from "AiDailyUsage";
select count(*) from "CheckoutOrder";
select count(*) from "CheckoutAttempt" where provider='whop';
select revision,published,jsonb_array_length(form->'questions') from "AcademyPlacementRevision" order by revision;
select slug,"whopVariant","priceUSDT","durationDays","syncError" is null,methods from "Plan" where tier is not null order by "displayOrder","durationDays";
SQL
start=@$(date -d "$(systemctl show inguardy-app -p ActiveEnterTimestamp --value)" +%s)
for s in inguardy-app inguardy-ai-backtest inguardy-whop.service;do
 journalctl -u "$s" --since "$start" --no-pager -o cat | awk -v svc="$s" 'tolower($0)~/error|failed|exception/{err++}END{print svc,NR,"log lines",err+0,"errors"}'
done
python3 - <<'PY'
from pathlib import Path
from datetime import datetime
import re
a,b=map(lambda f:int(Path('private/'+f).read_text().strip()),('restart-start','restart-end'))
lines=(l for l in open('/var/log/nginx/access.log') if '/Dec/2026:' in l)
def statuses():
 for line in lines:
  m=re.search(r'\[(.+?)\] "[^"]+" (\d{3}) ',line)
  if m and a<=datetime.strptime(m[1],'%d/%b/%Y:%H:%M:%S %z').timestamp()<=b:yield int(m[2])
codes=list(statuses())
print("requests during switch",len(codes),"5xx",sum(n>=500 for n in codes))
PY
(cd /opt/tradivix/app && sha256sum -c "$p/env.sha" --quiet)
test -f "/opt/tradivix/app/.runtime/whop-sandbox-data/tester-$(cat "$p/tester.sha")"
echo verified
