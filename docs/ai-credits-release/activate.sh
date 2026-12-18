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
exec 9>/opt/tradivix/inguardy-app-release.lock
flock -n 9
active "$old"
run(){ systemd-run --quiet --wait --pipe --collect --uid=tradivix --working-directory="$stage" --property="EnvironmentFile=$r/preview.env" --setenv=NEXT_BUILD_DIR="$build" --setenv=NODE_OPTIONS=--max-old-space-size=4096 "$@"; }
pg(){ runuser -u postgres -- /usr/lib/postgresql/18/bin/"$@"; }
live(){ pg psql -XAt -v ON_ERROR_STOP=1 signal_forex "$@"; }
exec > "$p/activation.log" 2>&1
trap 'echo preflight-failed $LINENO' ERR
test -f "$p/built"
test -f "$p/preview-passed"
test ! -e "$p/preview.json"
test ! -e "$app/$build"
test -s "$stage/$build/BUILD_ID"
test "$(wc -l < "$p/files")" = 75
test "$(wc -l < "$p/existing")" = 63
test "$(wc -l < "$p/new")" = 12
sha256sum -c "$p/source.sha" >/dev/null
sha256sum -c "$p/env.sha" >/dev/null
(cd "$stage" && sha256sum -c "$p/sums")
cmp "$stage/package-lock.json" package-lock.json
cmp "$stage/package.json" package.json
cmp "$stage/next.config.js" next.config.js
while IFS= read -r f;do test ! -e "$f";done < "$p/new"
test "$(find prisma/migrations -mindepth 1 -maxdepth 1 -type d|wc -l)" = 75
test "$(live -c 'select count(*) from _prisma_migrations where finished_at is not null')" = 75
runuser -u tradivix -- node node_modules/prisma/build/index.js migrate status > "$p/status-before.log" 2>&1
services(){ for svc in inguardy-app inguardy-ai-backtest inguardy-nowpayments inguardy-academy-worker nginx;do systemctl is-active "$svc";done; }
idle(){ test "$(live -c 'select count(*) from "AiBacktestJob" where status in ($$running$$,$$queued$$)')" = 0; }
services
idle
dropins=/etc/systemd/system/inguardy-app.service.d
prev=$(find "$dropins" -maxdepth 1 -name '*-guide-en.conf' -printf '%f\n' -quit)
test -n "$prev"
override="$dropins/z${prev%-guide-en.conf}-ai-credits.conf"
test ! -e "$override"
printf '%s\n' "$override" > "$p/override"
cp -a "$dropins/$prev" "$p/prior.conf"
tar -czf "$p/rollback.tgz" -T "$p/existing" node_modules/.prisma/client
tar -tzf "$p/rollback.tgz" > "$p/rollback.list"
pg pg_dump -Fc signal_forex > "$p/immediate.dump"
pg_restore -l "$p/immediate.dump" > "$p/immediate.list"
grep -q 'TABLE DATA public PlaybookStrategy' "$p/immediate.list"
echo immediate-backup-ok
install -d -m 0755 -o tradivix -g tradivix "$app/$build"
(cd "$stage/$build" && tar --exclude='./cache' -cf - .) | tar -xpf - -C "$app/$build"
chown -R tradivix:tradivix "$app/$build"
cmp "$stage/$build/BUILD_ID" "$app/$build/BUILD_ID"
test -s "$app/$build/server/app-paths-manifest.json"
wait_http(){ for i in $(seq 1 35);do if curl -fsS --max-time 6 -o /dev/null "$1/login" 2>/dev/null;then return 0;fi; sleep 1;done;return 1; }
rollback(){
 trap - ERR
 echo reverting-line "$1"
 if test -e "$override";then mv "$override" "$p/override.failed";fi
 systemctl stop inguardy-ai-backtest || :
 tar -xzpf "$p/rollback.tgz" -C "$app"
 while read -r f;do
 if [[ "$f" == src/* ]] && test -e "$f" && cmp -s "$stage/$f" "$f";then
  install -d "$p/reverted/$(dirname "$f")"
  mv "$f" "$p/reverted/$f"
 fi
 done < "$p/new"
 systemctl daemon-reload
 systemctl restart inguardy-app
 systemctl start inguardy-ai-backtest
 wait_http https://inguardy.com
 active "$old"
 echo rollback-ok
 exit 1
}
active "$old"
sha256sum -c "$p/base.sha" >/dev/null
sha256sum -c "$p/env.sha" >/dev/null
idle
trap 'rollback $LINENO' ERR
systemctl stop inguardy-ai-backtest
idle
migration=prisma/migrations/20261214220000_time_and_ai_usage
install -d -m 0750 -o tradivix -g tradivix "$migration"
install -m 0640 -o tradivix -g tradivix "$stage/$migration/migration.sql" "$migration/migration.sql"
runuser -u tradivix -- node node_modules/prisma/build/index.js migrate deploy > "$p/live-migrate.log" 2>&1
test "$(live -c 'select count(*) from _prisma_migrations where finished_at is not null')" = 76
echo migration-ok
while read -r f;do
 if ! test -d "$(dirname "$f")";then install -d -m 0750 -o tradivix -g tradivix "$(dirname "$f")";fi
 install -m 0644 -o tradivix -g tradivix "$stage/$f" "$f"
done < "$p/files"
sha256sum -c "$p/sums" >/dev/null
runuser -u tradivix -- bash -ec 'while IFS= read -r f;do test -r "$f"; done' < "$p/files"
runuser -u tradivix -- node node_modules/prisma/build/index.js generate > "$p/live-generate.log" 2>&1
runuser -u tradivix -- node node_modules/prisma/build/index.js migrate status > "$p/live-status.log" 2>&1
sha256sum -c "$p/env.sha" >/dev/null
echo schema-ok
printf '[Service]\nEnvironment=NEXT_BUILD_DIR=%s\n' "$build" > "$override"
chmod 644 "$override"
systemctl daemon-reload
systemctl restart inguardy-app
systemctl start inguardy-ai-backtest
wait_http http://127.0.0.1:3002
wait_http https://inguardy.com
active "$build"
services
for path in api/ai/usage api/account/time api/admin/ai-usage api/journal/playbooks/ai api/backtest/ai api/journal/checklists api/journal/checklists/runs api/journal/playbooks api/journal/analytics/discipline;do
 code=$(curl --max-time 15 -sS -o /dev/null -w '%{http_code}' "https://inguardy.com/$path")
 echo "$path" "$code"
 test "$code" = 401
done
bash "$r/verify.sh"
echo activated
touch "$p/active"
