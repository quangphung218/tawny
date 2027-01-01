#!/usr/bin/env bash
# Run a command with what the Electron specs need on a Linux machine without a desktop:
#   Xvfb (display), openbox (minimise, focus), a D-Bus session with gnome-keyring (safeStorage) and dunst (notifications).
# Usage: bash scripts/e2e-linux.sh npm run test:e2e:electron
# Ubuntu packages: xvfb openbox dbus gnome-keyring libsecret-1-0 libglib2.0-bin dunst. The keyring is a new one in a temporary
# folder, never the user's.
set -euo pipefail
if [ -z "${E2E_LINUX_INNER:-}" ]; then
  for c in xvfb-run openbox dbus-run-session gnome-keyring-daemon gdbus dunst; do
    command -v "$c" > /dev/null || { echo "missing: $c (apt-get install xvfb openbox dbus gnome-keyring libsecret-1-0 libglib2.0-bin dunst)" >&2; exit 1; }
  done
  export E2E_LINUX_INNER=1
  exec xvfb-run -a -s '-screen 0 1920x1200x24' dbus-run-session -- bash "$0" "$@"
fi
# Chromium picks the keyring backend from the desktop name
export XDG_CURRENT_DESKTOP=GNOME
XDG_DATA_HOME=$(mktemp -d) && export XDG_DATA_HOME
XDG_RUNTIME_DIR=$(mktemp -d) && export XDG_RUNTIME_DIR
openbox > /dev/null 2>&1 &
dunst > /dev/null 2>&1 &
printf '\n' | gnome-keyring-daemon --unlock --components=secrets > /dev/null
# Wait for this daemon to own its D-Bus name. A call before that makes D-Bus start a second daemon, which has no unlocked keyring.
gdbus wait --session --timeout 20 org.freedesktop.secrets
# Stop here when the keyring is not ready: Electron would fall back to storage without encryption and the specs would fail with
# messages that do not name the keyring. keyring-hook.cjs makes the app use this keyring.
default=$(gdbus call --session --dest org.freedesktop.secrets --object-path /org/freedesktop/secrets \
  --method org.freedesktop.Secret.Service.ReadAlias default)
case "$default" in *collection*) ;; *) echo "the keyring has no default collection: $default" >&2; exit 1 ;; esac
"$@"
