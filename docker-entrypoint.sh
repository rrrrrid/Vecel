#!/usr/bin/env sh
set -e

# If a persistent disk is mounted at /data (e.g., Render Paid Persistent Disk),
# seed missing state files once and symlink runtime paths into /data so accounts,
# bot_config.json, and proxies survive redeploys and restarts.
link_persistent_file() {
  app_path="$1"
  disk_name="$2"
  default_content="$3"
  disk_path="/data/${disk_name}"

  if [ ! -e "$disk_path" ]; then
    if [ -e "$app_path" ] && [ ! -L "$app_path" ]; then
      cp "$app_path" "$disk_path"
    else
      printf '%s\n' "$default_content" > "$disk_path"
    fi
  fi

  mkdir -p "$(dirname "$app_path")"
  rm -f "$app_path"
  ln -s "$disk_path" "$app_path"
}

if [ -d "/data" ] && [ -w "/data" ]; then
  echo "[ENTRYPOINT] Persistent disk detected at /data — linking bot state files..."
  link_persistent_file "/app/bot_config.json" "bot_config.json" "{}"
  link_persistent_file "/app/persistent_user_accounts.json" "persistent_user_accounts.json" "[]"
  link_persistent_file "/app/bot_engine/accounts.json" "accounts.json" "[]"
  link_persistent_file "/app/bot_engine/devices.json" "devices.json" "{}"
  link_persistent_file "/app/bot_engine/token_cache.json" "token_cache.json" "{}"
fi

exec "$@"
