A native mail client for Gmail and Outlook. Installed copies of this version update themselves from here.

**Linux (x64)**: unpack `Mail-linux-x64.tar.gz` and run `./install.sh`. Needs glibc 2.39 or newer, and Chrome, Chromium, Edge or Brave to show HTML mail.

**macOS (Apple Silicon)**: unpack `Mail-macos-arm64.tar.gz` and move `Mail.app` to Applications. The app is not signed by Apple, so before the first launch run `xattr -dr com.apple.quarantine /Applications/Mail.app`.

**Windows (x64 and ARM)**: unpack the archive, keep its files together, and run `omarchy-mail-native.exe` (SmartScreen: More info → Run anyway). Needs Chrome, Edge or Brave to show HTML mail.

Your mail stays on your computer.
