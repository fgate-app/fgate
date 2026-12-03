#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
channel=${FREEDOMGATE_INSTALL_CHANNEL:-release}
for option in "$@";do
 case "$option" in --alpha|--container|--check|--help|-h) channel=alpha;; esac
done
if [ "$channel" = release ] && [ ! -f "$ROOT/packaging/prebuilt/kit.json" ];then
 sh "$ROOT/scripts/install.sh" --check
 exec python3 "$ROOT/scripts/get-release.py" --install
fi
exec sh "$ROOT/scripts/install.sh" "$@"
