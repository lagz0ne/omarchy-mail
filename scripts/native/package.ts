import { chmodSync, cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { baseVersion as version } from "~/components/health/health";

const root = Bun.fileURLToPath(new URL("../..", import.meta.url));

process.chdir(root);

const system = process.platform;

const exe = system === "win32" ? ".exe" : "";

const name = `Mail-${system === "darwin" ? "macos" : system === "win32" ? "windows" : "linux"}-${process.arch}`;

const top = join("dist", name);

const inside = system === "darwin" ? join(top, "Mail.app/Contents/MacOS") : top;

rmSync(top, { recursive: true, force: true });
mkdirSync(inside, { recursive: true });

await Bun.$`${process.execPath} scripts/native/build.ts ${join(root, inside, `omarchy-mail-native${exe}`)}`;
cpSync(`dist/server${exe}`, join(inside, `omarchy-mail${exe}`));

const names = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "MICROSOFT_CLIENT_ID"];

const keys = Object.fromEntries(
  names.flatMap((key) => (process.env[key] ? [[key, process.env[key]]] : [])),
);

if (Object.keys(keys).length > 0) {
  const beside = system === "darwin" ? "../Resources/oauth.json" : "oauth.json";
  await Bun.write(join(inside, beside), JSON.stringify(keys));
}

console.log(`sign-in clients: ${Object.keys(keys).join(", ") || "none"}`);

if (system === "linux") {
  cpSync("assets/icon.png", join(top, "icon.png"));
  cpSync("scripts/native/install.sh", join(top, "install.sh"));
  chmodSync(join(top, "install.sh"), 0o755);
}

if (system === "darwin") {
  const resources = join(top, "Mail.app/Contents/Resources");
  const icons = join("dist", "Mail.iconset");

  mkdirSync(resources, { recursive: true });
  mkdirSync(icons, { recursive: true });

  for (const size of [16, 32, 128, 256]) {
    const file = join(icons, `icon_${size}x${size}.png`);

    await Bun.$`sips -z ${size} ${size} assets/icon.png --out ${file}`.quiet();
  }

  await Bun.$`iconutil -c icns ${icons} -o ${join(resources, "Mail.icns")}`;
  await Bun.write(
    join(top, "Mail.app/Contents/Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Mail</string>
<key>CFBundleDisplayName</key><string>Mail</string>
<key>CFBundleIdentifier</key><string>io.github.lagz0ne.omarchymail.native</string>
<key>CFBundleExecutable</key><string>omarchy-mail-native</string>
<key>CFBundleIconFile</key><string>Mail</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
<key>CFBundleVersion</key><string>1</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
`,
  );

  await Bun.$`codesign --force --sign - ${join(inside, "omarchy-mail")}`;
  await Bun.$`codesign --force --sign - ${join(top, "Mail.app")}`;
  await Bun.$`codesign --verify --deep --strict ${join(top, "Mail.app")}`;
}

await Bun.$`tar -czf ${`${top}.tar.gz`} -C dist ${name}`;

console.log(`packed ${top}`);
