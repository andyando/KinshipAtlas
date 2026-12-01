#!/bin/sh
set -eu
config_dir=${XDG_CONFIG_HOME:-"$HOME/.config"}/kinship-atlas
target=
if [ "${1:-}" = "--install-dir" ]; then
  [ "$#" -ge 2 ] || { echo '--install-dir needs a folder.' >&2; exit 1; }
  target=$2
  shift 2
elif [ -f "$config_dir/install-dir" ]; then
  IFS= read -r target < "$config_dir/install-dir"
fi
if [ -z "$target" ]; then
  [ -t 0 ] || { echo 'First use: kinship-atlas --install-dir "/existing/app/folder"' >&2; exit 1; }
  printf 'Install/upgrade folder [%s/Kinship Atlas]: ' "$HOME"
  IFS= read -r target
  target=${target:-"$HOME/Kinship Atlas"}
fi
case "$target" in /*) ;; *) target="$PWD/$target" ;; esac
if [ ! -f "$target/.kinship-package-id" ] || [ "$(cat "$target/.kinship-package-id")" != "@BUILD_ID@" ]; then
  /usr/lib/kinship-atlas/installer.run --target "$target"
fi
mkdir -p "$config_dir"
printf '%s\n' "$target" > "$config_dir/install-dir"
exec "$target/Start Kinship Atlas.sh" "$@"
