#!/usr/bin/env bash
# Builds the native app into one file and installs it for this user as "Mail".
# Notifications and the server open it through this launcher entry.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)

bin=$HOME/.local/bin/omarchy-mail-native
if [ -x "$here/omarchy-mail-native" ]; then
  # Unpacked from a download: the app and its server sit beside this script.
  built=$here/omarchy-mail-native
  icon=$here/icon.png
  install -Dm755 "$here/omarchy-mail" "$HOME/.local/bin/omarchy-mail.new"
  mv -f "$HOME/.local/bin/omarchy-mail.new" "$HOME/.local/bin/omarchy-mail"
  if [ -f "$here/oauth.json" ]; then
    install -Dm600 "$here/oauth.json" "$HOME/.local/bin/oauth.json"
  fi
else
  cd "$here/../.."
  bun scripts/native/build.ts
  built=dist/omarchy-mail-native
  icon=assets/icon.png
fi

install -Dm755 "$built" "$bin.new"
mv -f "$bin.new" "$bin"
install -Dm644 "$icon" "$HOME/.local/share/icons/hicolor/256x256/apps/omarchy-mail.png"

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
links=$HOME/.local/share/applications/omarchy-mail-link.desktop
cat > "$links" <<D
[Desktop Entry]
Version=1.0
Name=Mail
Comment=Starts a mail from an email link
Exec=$bin %u
Icon=omarchy-mail
Terminal=false
Type=Application
NoDisplay=true
MimeType=x-scheme-handler/mailto;
D
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
if [ -z "$(xdg-mime query default x-scheme-handler/mailto)" ] || [ "${MAIL_LINKS:-}" = 1 ]; then
  xdg-mime default omarchy-mail-link.desktop x-scheme-handler/mailto
fi
echo "Installed $bin and the launcher entry Mail"
