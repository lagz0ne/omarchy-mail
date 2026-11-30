import { readdirSync } from "node:fs";
import { join } from "node:path";

const out = join(import.meta.dir, "dist");
const unpacked = readdirSync(out).find((d) => /-unpacked$|^mac/.test(d));
if (!unpacked) throw new Error(`no packaged app in ${out}`);

const exe = {
  linux: [join(out, unpacked, "omarchy-mail-desktop"), "--no-sandbox"],
  darwin: [join(out, unpacked, "Mail.app/Contents/MacOS/Mail")],
  win32: [join(out, unpacked, "Mail.exe")],
}[process.platform as "linux" | "darwin" | "win32"];

const shot = join(import.meta.dir, `smoke-${process.platform}.png`);
const started = performance.now();

const child = Bun.spawn(exe, {
  env: { ...process.env, MAIL_SMOKE: shot, LOG_LEVEL: process.env.LOG_LEVEL ?? "40" },
  stdio: ["ignore", "inherit", "inherit"],
});

const code = await child.exited;

console.log(
  `smoke: ${process.platform} exit ${code} after ${Math.round(performance.now() - started)}ms, screenshot ${shot}`,
);

process.exit(code);
