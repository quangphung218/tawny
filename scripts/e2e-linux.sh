#!/usr/bin/env bash
# Run a command with what the Electron specs need on a Linux machine without a desktop:
#   Xvfb (display), openbox (minimise, focus), a D-Bus session with gnome-keyring (safeStorage) and dunst (notifications).
# Usage: bash scripts/e2e-linux.sh npm run test:e2e:electron
# Ubuntu packages: xvfb openbox dbus gnome-keyring dunst. The keyring is a new one in a temporary folder, never the user's.
set -euo pipefail
if [ -z "${E2E_LINUX_INNER:-}" ]; then
  for c in xvfb-run openbox dbus-run-session gnome-keyring-daemon dunst; do
    command -v "$c" > /dev/null || { echo "missing: $c (apt-get install xvfb openbox dbus gnome-keyring dunst)" >&2; exit 1; }
  done
  export E2E_LINUX_INNER=1
  exec xvfb-run -a -s '-screen 0 1920x1200x24' dbus-run-session -- bash "$0" "$@"
fi
# Chromium picks the keyring backend from the desktop name
export XDG_CURRENT_DESKTOP=GNOME
XDG_DATA_HOME=$(mktemp -d) && export XDG_DATA_HOME
openbox > /dev/null 2>&1 &
dunst > /dev/null 2>&1 &
printf '\n' | gnome-keyring-daemon --unlock --components=secrets > /dev/null
"$@"
