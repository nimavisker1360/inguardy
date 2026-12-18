set -Eeuo pipefail
umask 077
app=/opt/tradivix/app
cd "$app"
r=/opt/tradivix/whop-personal-20261215-r1
p=$r/private
stage=$r/preview-app
old=.next-whop-sandbox-20261215-r1
build=.next-whop-personal-20261215-r1
pg(){ runuser -u postgres -- /usr/lib/postgresql/18/bin/"$@"; }
live(){ pg psql -XAt -v ON_ERROR_STOP=1 signal_forex "$@"; }
active(){ grep -azqx "NEXT_BUILD_DIR=$1" /proc/$(systemctl show inguardy-app -p MainPID --value)/environ; }
run(){ systemd-run --quiet --wait --pipe --collect --uid=tradivix --working-directory="$stage" --property="EnvironmentFile=$r/preview.env" --setenv=NEXT_BUILD_DIR="$build" --setenv=NODE_OPTIONS=--max-old-space-size=4096 "$@"; }
exec 9>/opt/tradivix/inguardy-app-release.lock
flock -n 9
exec >"$p/activation.log" 2>&1
trap 'echo preflight-failed $LINENO' ERR
test -f "$p/restore-passed"
test -f "$p/backup-verified"
test -s "$p/before.sqlite"
test -s "$p/tester.sha"
tester=$(cat "$p/tester.sha")
[[ "$tester" =~ ^[a-f0-9]{64}$ ]]
dir="$app/.runtime/whop-sandbox-data"
marker="$dir/tester-$tester"
test ! -e "$marker"
test -z "$(find "$dir" -maxdepth 1 -name 'tester-*' -print -quit)"
test -f "$p/built"
test -f "$p/built-final"
test -f "$p/type-final.log" && test ! -s "$p/type-final.log"
test -f "$p/lint-final.log" && test ! -s "$p/lint-final.log"
test -f "$p/preview-passed"
test -s "$stage/$build/BUILD_ID"
test ! -e "$app/$build"
test "$(wc -l < "$p/files")" = 9
test "$(wc -l < "$p/existing")" = 5
test "$(wc -l < "$p/created")" = 4
active "$old"
sha256sum -c "$p/source.sha" >/dev/null
sha256sum -c "$p/env.sha" >/dev/null
(cd "$stage" && sha256sum -c "$p/sums" >/dev/null)
for f in next.config.js package-lock.json package.json prisma/schema.prisma;do cmp "$stage/$f" "$app/$f";done
while read -r f;do test ! -e "$f";done < "$p/created"
test "$(live -c 'select count(*) from _prisma_migrations where finished_at is not null')" = 77
runuser -u tradivix -- node node_modules/prisma/build/index.js migrate status > "$p/live-prisma.log" 2>&1
services(){ for svc in inguardy-app inguardy-ai-backtest inguardy-academy-worker inguardy-nowpayments inguardy-trc20-payments inguardy-tron-treasury inguardy-whop.timer nginx;do systemctl is-active -q "$svc";done; }
services
dropins=/etc/systemd/system/inguardy-app.service.d
prev=$(find "$dropins" -maxdepth 1 -name '*-sandbox.conf' -printf '%f\n' -quit)
test -n "$prev"
override="$dropins/z${prev%-sandbox.conf}-personal.conf"
test ! -e "$override"
printf '%s\n' "$override" > "$p/override"
cp -a "$dropins/$prev" "$p/prior.conf"
unit=/run/systemd/system/inguardy-personal-bridge.service
ng=/etc/nginx/sites-available/inguardy
test "$(readlink -f /etc/nginx/sites-enabled/inguardy)" = "$ng"
test ! -e "$ng.new-personal"
test "$(grep -Fc 'proxy_pass http://127.0.0.1:3002;' "$ng")" = 1
cp -a "$ng" "$p/normal"
sed 's@proxy_pass http://127.0.0.1:3002;@proxy_pass http://127.0.0.1:3118;@' "$ng" > "$p/alternate"
nginx -t
make_bridge(){
  test "$(systemctl show inguardy-personal-bridge -p LoadState --value)" = not-found
  test ! -e "$unit"
  test -z "$(ss -H -ltn 'sport = :3118')"
  systemctl cat inguardy-app | sed 's/ -p 3002$/ -p 3118/;s/^Restart=always$/Restart=no/' > "$p/bridge.template"
  grep -qx 'ExecStart=/usr/local/bin/node /opt/tradivix/app/node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3118' "$p/bridge.template"
  printf '\n[Service]\nEnvironment=NEXT_BUILD_DIR=%s\n' "$build" >> "$p/bridge.template"
  test "$(grep -c '^ExecStart=' "$p/bridge.template")" = 1
  test "$(grep -c '^EnvironmentFile=' "$p/bridge.template")" = 4
  grep -q '^EnvironmentFile=/etc/inguardy/whop.env$' "$p/bridge.template"
}
load_proxy(){
  local cfg=$1
  if ! cmp -s "$ng" "$p/normal" && ! cmp -s "$ng" "$p/alternate";then echo config-drift;return 1;fi
  install -m 0644 "$p/$cfg" "$ng.new-personal"
  mv -Tf "$ng.new-personal" "$ng"
  nginx -t
  systemctl reload nginx
  sleep 2
}
healthy(){
  local base=$1
  for i in $(seq 1 40);do
    if curl --max-time 6 -fsS -o /dev/null "$base/login" 2>/dev/null;then
     if test "$(curl -sS --max-time 8 -o /dev/null -w '%{http_code}' "$base/premium?days=30")" = 307;then return 0;fi
    fi
    sleep 1
  done
  return 1
}
# Course uploads can continue during release. Compare the complete live billing catalog.
catalog_hash(){ curl --max-time 15 -fsS "$1/api/billing" | node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8")); if(!d.enabled||d.plans.filter(x=>x.enabled&&x.methods.includes("card")).length!==8||!Number.isInteger(d.videos))process.exit(1);console.log(require("crypto").createHash("sha256").update(JSON.stringify(d.plans)).digest("hex"))'; }
baseline=$(catalog_hash https://inguardy.com)
check_new(){
  local base=$1
  healthy "$base"
  for endpoint in /api/billing/checkout /api/account/whop-sandbox /api/admin/payments/whop-sandbox;do
    test "$(curl --max-time 15 -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -d '{}' "$base$endpoint")" = 401
  done
  test "$(curl --max-time 15 -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -d '{}' "$base/api/billing/client-error")" = 401
  test "$(catalog_hash "$base")" = "$baseline"
}
retire_bridge(){
  if test -f "$unit";then
    systemctl stop inguardy-personal-bridge.service
    mv -T "$unit" "$p/retired-bridge.service"
    systemctl daemon-reload
  fi
}

make_bridge
tar -czf "$p/rollback.tgz" -T "$p/existing"
tar -tzf "$p/rollback.tgz" > "$p/rollback.list"
pg pg_dump -Fc signal_forex > "$p/immediate.dump"
pg_restore -f /dev/null "$p/immediate.dump"
live < "$p/finance.sql" > "$p/finance.immediate"
echo immediate-backup-ok
node - "$p" <<'JS'
const fs=require("fs"),{DatabaseSync,backup}=require("node:sqlite"),dir=".runtime/whop-sandbox-data/",f=fs.readdirSync(dir).filter(x=>x.endsWith(".sqlite"));
if(f.length!==1)throw Error("sqlite");
const db=new DatabaseSync(dir+f[0],{readOnly:true});
backup(db,process.argv[2]+"/immediate.sqlite").then(()=>{
 const snapshot=new DatabaseSync(process.argv[2]+"/immediate.sqlite",{readOnly:true});
 if(snapshot.prepare("PRAGMA integrity_check").get().integrity_check!=="ok")throw Error("SQLite verification");
 console.log("SQLite backup verified")
})
JS
install -d -m 0755 -o tradivix -g tradivix "$app/$build"
(cd "$stage/$build" && tar --exclude='./cache' -cf - .) | tar -xpf - -C "$app/$build"
cmp "$stage/$build/BUILD_ID" "$app/$build/BUILD_ID"
# A tab open on the last build may still request an old code-split chunk.
python3 - "$old" "$build" <<'PY'
import sys,shutil,pathlib,re
a,b=[pathlib.Path(x)/"static" for x in sys.argv[1:]]
copied=0
for f in a.rglob("*"):
 if not f.is_file() or f.is_symlink() or not re.search(r'[0-9a-f]{8,}\.(js|css|woff2?)$',f.name):continue
 dest=b/f.relative_to(a)
 if dest.exists(): continue
 dest.parent.mkdir(parents=True,exist_ok=True)
 shutil.copy2(f,dest);copied+=1
print("prior hashed assets retained",copied)
PY
chown -R tradivix:tradivix "$app/$build"

active "$old"
sha256sum -c "$p/source.sha" >/dev/null
sha256sum -c "$p/env.sha" >/dev/null
rollback(){
 trap - ERR
 echo rollback-at "$1"
 if test -f "$marker";then mv -T "$marker" "$p/reverted-marker";fi
 if test -f "$override";then mv "$override" "$p/failed.conf";fi
 tar -xzpf "$p/rollback.tgz" -C "$app"
 while read -r f;do
 if [[ "$f" == src/* ]] && test -f "$f" && cmp -s "$stage/$f" "$f";then
  install -d "$p/reverted/$(dirname "$f")"
  mv "$f" "$p/reverted/$f"
 fi
 done < "$p/created"
 systemctl daemon-reload
 if ! active "$old";then systemctl restart inguardy-app;fi
 healthy http://127.0.0.1:3002
 active "$old"
 load_proxy normal
 healthy https://inguardy.com
 retire_bridge
 echo rollback-ok
 exit 1
}
trap 'rollback $LINENO' ERR
while read -r f;do
 if ! test -d "$(dirname "$f")";then install -d -m 0750 -o tradivix -g tradivix "$(dirname "$f")";fi
 install -m 0644 -o tradivix -g tradivix "$stage/$f" "$f"
done < "$p/files"
sha256sum -c "$p/sums" >/dev/null
runuser -u tradivix -- bash -ec 'while IFS= read -r f;do test -r "$f";done' < "$p/files"
if ! test -d "$app/.runtime";then install -d -m 0700 -o tradivix -g tradivix "$app/.runtime";fi
test ! -L "$app/.runtime"
runuser -u tradivix -- test -w "$app/.runtime/whop-sandbox-data"
install -m 0600 -o tradivix -g tradivix /dev/null "$marker"
runuser -u tradivix -- test -f "$marker"
install -m 0600 "$p/bridge.template" "$unit"
systemctl daemon-reload
systemctl start inguardy-personal-bridge
check_new http://127.0.0.1:3118
echo secondary-ready
date +%s > "$p/restart-start"
load_proxy alternate
check_new https://inguardy.com
echo routed-secondary
printf '[Service]\nEnvironment=NEXT_BUILD_DIR=%s\n' "$build" > "$override"
chmod 644 "$override"
systemctl daemon-reload
systemctl restart inguardy-app
check_new http://127.0.0.1:3002
active "$build"
services
echo primary-ready
load_proxy normal
check_new https://inguardy.com
services
sha256sum -c "$p/env.sha" >/dev/null
echo routed-primary
trap 'echo cleanup-check $LINENO' ERR
sleep 5
retire_bridge
check_new https://inguardy.com
date +%s > "$p/restart-end"
live < "$p/finance.sql" > "$p/finance.after"
cmp "$p/finance.immediate" "$p/finance.after" || echo review-concurrent-activity
touch "$p/active"
echo activated
