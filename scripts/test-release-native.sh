#!/bin/bash
# Destructive smoke test for disposable GitHub runner VMs only.
set -euo pipefail
if [ "${GITHUB_ACTIONS:-}" != true ] || [ "${RUNNER_ENVIRONMENT:-}" != github-hosted ];then echo 'Use a disposable GitHub-hosted runner.' >&2;exit 1;fi
platform=$1
archive=$2
expected_version=$(node -p 'require("./package.json").version')
previous_commit=b12bd33696931747793e667485c8af5d2e366b6d
kit="$RUNNER_TEMP/native-kit"
python3 -B scripts/ready-release.py extract --archive "$archive" --root "$kit" --platform "$platform" --commit "$(git rev-parse HEAD)"
check() {
 sudo systemctl is-active --quiet freedomgate.service freedomgate-network.service
 curl --fail --silent http://127.0.0.1/api/health | python3 -c 'import json,sys;assert json.load(sys.stdin)["ready"]'
 curl --fail --silent http://127.0.0.1/ -o "$RUNNER_TEMP/page.html"
 test -s "$RUNNER_TEMP/page.html"
 sudo -u freedomgate python3 -B /opt/freedomgate/current/scripts/package-tree.py --source /opt/freedomgate/current --verify --inputs-only
}
sudo sh "$kit/scripts/install.sh" --release
check
# Exercise an actual earlier application, preserving its real database on upgrade.
git fetch --depth 1 origin "$previous_commit"
previous="$RUNNER_TEMP/prior-source"
git worktree add --detach "$previous" "$previous_commit"
sudo git config --global --add safe.directory "$previous"
sudo env FREEDOMGATE_REUSE_RELEASE="$(readlink -f /opt/freedomgate/current)" sh "$previous/scripts/install.sh" --native
check
sudo systemctl stop freedomgate.service
sudo python3 - <<'PY'
import sqlite3,json
p='/var/lib/freedomgate/freedomgate.sqlite'
with sqlite3.connect(p) as db:
 row=json.loads(db.execute('SELECT value FROM settings WHERE id=1').fetchone()[0]);row['releaseSmoke']='preserved'
 db.execute('UPDATE settings SET value=? WHERE id=1',(json.dumps(row),))
PY
sudo python3 - <<'PY_MARKER'
import json,pathlib
p=pathlib.Path('/opt/freedomgate/modules/zapret/current/manifest.json');data=json.loads(p.read_text());data['releaseSmoke']='existing-local-build';p.write_text(json.dumps(data))
PY_MARKER
sudo sh "$kit/scripts/install.sh" --release
check
sudo python3 - "$expected_version" <<'PY'
import sqlite3,json,sys
with sqlite3.connect('/var/lib/freedomgate/freedomgate.sqlite') as db:assert json.loads(db.execute('SELECT value FROM settings WHERE id=1').fetchone()[0])['releaseSmoke']=='preserved'
assert json.load(open('/opt/freedomgate/current/system-release.json'))['version']==sys.argv[1]
assert json.load(open('/opt/freedomgate/modules/zapret/current/manifest.json'))['releaseSmoke']=='existing-local-build'
PY
printf 'Fresh installation and upgrade from %s passed on %s.\n' "$previous_commit" "$platform"
