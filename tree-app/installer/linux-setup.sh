#!/bin/sh
set -eu
echo 'Save GEDCOM edits and exit Kinship Atlas before upgrading. Back up your app folder first.'
target=
if [ "$#" -eq 2 ] && [ "$1" = "--target" ]; then
  target=$2
elif [ "$#" -ne 0 ]; then
  echo 'Usage: sh KinshipAtlas-Setup-VERSION-linux-x64.run [--target "/existing/app/folder"]' >&2
  exit 1
elif [ -t 0 ]; then
  printf 'Install/upgrade folder [%s/Kinship Atlas]: ' "$HOME"
  IFS= read -r target
  target=${target:-"$HOME/Kinship Atlas"}
else
  echo 'Specify --target "/existing/app/folder" when running non-interactively.' >&2
  exit 1
fi
case "$(uname -m)" in x86_64|amd64) ;; *) echo 'This installer requires x86-64 Linux.' >&2; exit 1 ;; esac
command -v sha256sum >/dev/null || { echo 'sha256sum is required.' >&2; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
tail -n +@PAYLOAD_LINE@ "$0" > "$tmp/payload.tar.gz"
actual=$(sha256sum "$tmp/payload.tar.gz")
actual=${actual%% *}
[ "$actual" = "@PAYLOAD_SHA256@" ] || { echo 'Installer payload checksum failed.' >&2; exit 1; }
tar -xzf "$tmp/payload.tar.gz" -C "$tmp"
"$tmp/payload/runtime/node/bin/node" "$tmp/install-linux.js" "$target"
echo 'Start the app using "Start Kinship Atlas.sh" in your chosen folder.'
exit 0
__KINSHIP_PAYLOAD__
