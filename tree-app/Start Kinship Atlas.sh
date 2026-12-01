#!/bin/sh
set -eu
app_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec "$app_dir/runtime/node/bin/node" "$app_dir/launcher/linux-launcher.js" "$@"
