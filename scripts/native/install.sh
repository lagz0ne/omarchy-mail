#!/usr/bin/env bash
# Builds the native app into one file and installs it for this user as "Mail".
# Notifications and the server open it through this launcher entry.
set -euo pipefail
cd "$(dirname "$0")/../.."

bun scripts/native/build.ts

bin=$HOME/.local/bin/omarchy-mail-native
install -Dm755 dist/omarchy-mail-native "$bin.new"
mv -f "$bin.new" "$bin"
install -Dm644 assets/icon.png "$HOME/.local/share/icons/hicolor/256x256/apps/omarchy-mail.png"

run=$bin
if [ -x "$HOME/.local/bin/focus-or-launch" ]; then
  run="$HOME/.local/bin/focus-or-launch --class omarchy-mail-native -- $bin"
fi

entry=$HOME/.local/share/applications/Mail.desktop
mkdir -p "$(dirname "$entry")"
cat > "$entry" <<D
[Desktop Entry]
Version=1.0
Name=Mail
Comment=Gmail and Outlook in one window
Exec=$run
Icon=omarchy-mail
Terminal=false
Type=Application
StartupNotify=true
StartupWMClass=omarchy-mail-native
Categories=Network;Email;
D
echo "Installed $bin and the launcher entry Mail"
