#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
# Existing source workers must reach the target coordinator instead of starting
# a separate release download. Explicit selection always takes precedence.
case "$ROOT" in
 /opt/freedomgate/module-updates/system-work-*/source)
  if [ -f "$ROOT/../job.json" ] && [ -z "${FREEDOMGATE_RESOURCE_NODE:-}" ];then
   FREEDOMGATE_RESOURCE_NODE=$(command -v node);export FREEDOMGATE_RESOURCE_NODE
  fi;;
esac
channel=${FREEDOMGATE_INSTALL_CHANNEL:-}
if [ -z "$channel" ];then
 if [ -n "${FREEDOMGATE_RESOURCE_NODE:-}" ];then channel=alpha;else channel=release;fi
fi
for option in "$@";do
 case "$option" in --nightly|--alpha|--container|--check|--help|-h) channel=alpha;; esac
done
if [ "$channel" = release ] && [ ! -f "$ROOT/packaging/prebuilt/kit.json" ];then
 sh "$ROOT/scripts/install.sh" --check
 exec python3 "$ROOT/scripts/get-release.py" --install
fi
exec sh "$ROOT/scripts/install.sh" "$@"
