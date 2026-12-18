#!/bin/bash
# Only after the tester requests the end of this test.
set -Eeuo pipefail
umask 077
test "$(id -u)" = 0
exec 9>/opt/tradivix/inguardy-app-release.lock
flock -n 9
p=/opt/tradivix/whop-personal-20261215-r1/private
test -f "$p/active"
tester=$(cat "$p/tester.sha")
[[ "$tester" =~ ^[a-f0-9]{64}$ ]]
cd /opt/tradivix/app
dir=.runtime/whop-sandbox-data
test ! -L "$dir"
marker="$dir/tester-$tester"
test ! -L "$marker"
if test -f "$marker";then
 test ! -e "$p/retired-marker"
 mv -T "$marker" "$p/retired-marker"
fi
test -f "$p/retired-marker"
test ! -e "$marker"
systemctl is-active --quiet inguardy-app
curl -fsS --max-time 15 https://inguardy.com/api/billing | node -e 'const d=JSON.parse(require("fs").readFileSync(0));if(!d.enabled||!d.plans.some(x=>x.enabled&&x.methods.includes("card")))process.exit(1)'
echo "Personal sandbox ended. Live card catalog available."
