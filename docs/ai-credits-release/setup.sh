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
test -d "$p" && test ! -e "$p/prepared"
test "$(cat "$old/BUILD_ID")" = "IOibWhhPKOOaVv_Ejc8PR"
install -d -m 0710 -o root -g tradivix "$r"
install -d -m 0700 "$p"
find src prisma public/locales -type f -print0 | sort -z | xargs -0 sha256sum > "$p/source.sha"
sha256sum package.json package-lock.json next.config.js tsconfig.json >> "$p/source.sha"
sha256sum .env > "$p/env.sha"
sha256sum -c "$p/base.sha" >/dev/null
exec >"$p/setup.log" 2>&1
trap 'echo failed-line $LINENO' ERR
sha256sum -c "$p/source.sha" >/dev/null
sha256sum -c "$p/env.sha" >/dev/null
test ! -e "$stage"
pg pg_dump -Fc signal_forex > "$p/before.dump"
pg_restore -l "$p/before.dump" > "$p/before.list"
echo backup-ready
install -d -m 0750 -o tradivix -g tradivix "$stage"
tar -c --exclude='./.next*' --exclude='./.runtime' --exclude='./.git' --exclude='./node_modules' --exclude='./.env*' --exclude='./tsconfig.tsbuildinfo' --exclude='./*.log' . | tar -xf - -C "$stage" --no-same-owner
cp -a --reflink=auto node_modules "$stage/"
chown -R tradivix:tradivix "$stage"
chmod 0750 "$stage"
pg createdb "$db"
pg_restore --schema-only -f - "$p/before.dump" | pg psql -Xq -v ON_ERROR_STOP=1 "$db"
pg_restore --data-only -t Plan -t _prisma_migrations -t ReplayReferenceCandle -f - "$p/before.dump" | pg psql -Xq -v ON_ERROR_STOP=1 "$db"
test "$(pg psql -XAt "$db" -c 'select count(*) from "User";')" = 0
live -c 'COPY (SELECT * FROM "ChecklistTemplate" WHERE "libraryKey" IS NOT NULL AND "userId" IS NULL) TO STDOUT' | pg psql -Xq -v ON_ERROR_STOP=1 "$db" -c 'COPY "ChecklistTemplate" FROM STDIN'
live -c 'COPY (SELECT i.* FROM "ChecklistItem" i JOIN "ChecklistTemplate" t ON t.id=i."checklistId" WHERE t."libraryKey" IS NOT NULL AND t."userId" IS NULL) TO STDOUT' | pg psql -Xq -v ON_ERROR_STOP=1 "$db" -c 'COPY "ChecklistItem" FROM STDIN'
node - "$db" "$r/preview.env" <<'JS'
const fs=require('fs'),env=require('util').parseEnv(fs.readFileSync('.env','utf8'));
const data=Object.fromEntries(Object.entries(env).filter(([k])=>k.startsWith("NEXT_PUBLIC_")));
for(const key of ['DATABASE_URL','DIRECT_URL']){
 const url=new URL(env[key]||env.DATABASE_URL);
 if(url.pathname!=='/signal_forex')throw Error("wrong db");
 url.pathname='/'+process.argv[2];
 data[key]=url.href;
}
data.BETTER_AUTH_URL='http://127.0.0.1:3119';
data.BETTER_AUTH_SECRET=require("crypto").randomBytes(32).toString("hex");
fs.writeFileSync(process.argv[3],Object.entries(data).map(([k,v])=>k+'='+JSON.stringify(v)).join('\n')+'\n',{mode:0o600,flag:'wx'});
JS
run /usr/local/bin/node node_modules/prisma/build/index.js migrate status > "$p/migrate-before.log" 2>&1
touch "$p/prepared"; echo prepared
