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
exec > "$p/stage.log" 2>&1
trap 'echo failed-line $LINENO' ERR
test -f "$p/prepared"
sha256sum -c "$p/source.sha" >/dev/null
sha256sum -c "$p/env.sha" >/dev/null
diff "$p/files" <(tar -tzf "$p/delta.tgz")
tar -xzf "$p/delta.tgz" --no-same-owner -C "$stage"
cd "$stage"
sha256sum -c "$p/sums" >/dev/null
chown -R tradivix:tradivix src prisma public/locales
xargs -d "\n" chmod 0640 < "$p/files"
echo migrating
run /usr/local/bin/node node_modules/prisma/build/index.js validate > "$p/validate.log" 2>&1
run /usr/local/bin/node node_modules/prisma/build/index.js migrate deploy > "$p/migrate-stage.log" 2>&1
run /usr/local/bin/node node_modules/prisma/build/index.js generate > "$p/generate.log" 2>&1
run /usr/local/bin/node node_modules/prisma/build/index.js migrate status > "$p/status.log" 2>&1
test "$(pg psql -XAt "$db" -c 'select count(*) from _prisma_migrations where finished_at is not null')" = 76
echo building
run /usr/local/bin/node node_modules/next/dist/bin/next build > "$p/build.log" 2>&1 &
pid=$!
run /usr/local/bin/node --import tsx --test src/lib/display-time.test.ts src/lib/discipline/analytics.test.ts src/lib/playbooks/workflow.test.ts src/server/ai-backtest/playbooks.test.ts src/lib/checklists/runs.test.ts src/lib/playbooks/playbooks.test.ts src/server/ai-backtest/ai-backtest.test.ts > "$p/unit.log" 2>&1
run /usr/bin/npm test > "$p/general.log" 2>&1
run /usr/local/bin/node node_modules/eslint/bin/eslint.js $(grep -E '\.tsx?$' "$p/files") > "$p/lint.log" 2>&1
echo tested
wait "$pid"
test -s "$stage/$build/BUILD_ID"
echo compiled
run /usr/local/bin/node node_modules/typescript/bin/tsc --noEmit > "$p/types.log" 2>&1
node - "$app/$old" "$stage/$build" <<'JS'
const [a,b]=process.argv.slice(2).map(dir=>Object.keys(require(dir+'/server/app-paths-manifest.json')).sort())
require("assert").deepStrictEqual([...a,"/api/admin/ai-usage/route","/api/account/time/route","/api/ai/usage/route"].sort(),b)
console.log(a.length,"previous routes",b.length,"total")
JS
touch "$p/built"
systemd-run --quiet --unit=inguardy-credits-preview --collect --uid=tradivix --working-directory="$stage" --property=RuntimeMaxSec=1800 --property="EnvironmentFile=$r/preview.env" --setenv=NEXT_BUILD_DIR="$build" --setenv=NODE_ENV=production /usr/local/bin/node "$stage/node_modules/next/dist/bin/next" start -H 127.0.0.1 -p 3119

for i in $(seq 1 50);do if curl -sSf --max-time 4 -o /dev/null http://127.0.0.1:3119/login;then break;fi;sleep 1;done
curl -fsS --max-time 15 -o /dev/null http://127.0.0.1:3119/login
for path in api/ai/usage api/account/time api/admin/ai-usage api/journal/playbooks api/journal/checklists;do
 test "$(curl -sS --max-time 15 -o /dev/null -w '%{http_code}' http://127.0.0.1:3119/$path)" = 401
done
systemctl stop inguardy-credits-preview
touch "$p/preview-passed"
