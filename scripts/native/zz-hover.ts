import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dlopen, ptr } from "bun:ffi";

import { start } from "./drive";

const user32 = dlopen("user32.dll", {
  GetCursorPos: { args: ["ptr"], returns: "i32" },
  SetCursorPos: { args: ["i32", "i32"], returns: "i32" },
  GetForegroundWindow: { args: [], returns: "ptr" },
  GetWindowRect: { args: ["ptr", "ptr"], returns: "i32" },
  GetSystemMetrics: { args: ["i32"], returns: "i32" },
}).symbols;
const cursor = () => { const at = new Int32Array(2); user32.GetCursorPos(ptr(at)); return [...at]; };
const front = () => { const r = new Int32Array(4); const w = user32.GetForegroundWindow(); if (w) user32.GetWindowRect(w, ptr(r)); return [...r]; };
const port = "23456"; const home = mkdtempSync(join(tmpdir(), "hover-"));
const TZ = `Etc/GMT${14 - new Date().getUTCHours() < 0 ? "+" : "-"}${Math.abs(14 - new Date().getUTCHours())}`;
const demo = Bun.spawn(["bun", "demo/serve.ts"], { cwd: Bun.fileURLToPath(new URL("../..", import.meta.url)), env: { ...process.env, TZ, DEMO_PORT: port, DEMO_HOME: join(home, "data") }, stdout: "ignore", stderr: "ignore" });
for (let i = 0; i < 200; i++) { if (await fetch(`http://127.0.0.1:${port}/api/theme.css`).then((r) => r.ok, () => false)) break; await Bun.sleep(100); }
console.log("screen", user32.GetSystemMetrics(0), user32.GetSystemMetrics(1), "cursor at start", cursor());
const started = Date.now(); const score: Record<string, number[]> = {}; const first = cursor();
const round = async (mode: string, n: number) => {
  if (mode === "parked") user32.SetCursorPos(user32.GetSystemMetrics(0) - 1, user32.GetSystemMetrics(1) - 1);
  else user32.SetCursorPos(first[0] ?? 0, first[1] ?? 0);
  const { app, spans, stop } = await start("/box/all", { TZ, MAIL_NATIVE_STATE: mkdtempSync(join(tmpdir(), "state-")), MAIL_URL: `http://127.0.0.1:${port}` });
  const row = app.getByText("Photos from the weekend"); const has = async (name: string) => (await app.getByTestId(name).count().catch(() => 0)) > 0;
  for (let i = 0; i < 200 && !(await row.count().catch(() => 0)); i++) await Bun.sleep(50);
  await Bun.sleep(500);
  const before = spans.length; const t0 = Date.now(); await row.hover();
  const seen: Record<string, number> = {};
  for (let i = 0; i < 80 && !seen.page; i++) {
    if (!seen.peek && (await has("peek"))) { seen.peek = Date.now() - t0; if (mode === "moved") { const r = front(); user32.SetCursorPos((r[0] ?? 0) + 700, (r[1] ?? 0) + 300); } }
    if (await has("peek-page")) seen.page = Date.now() - t0;
    await Bun.sleep(50);
  }
  const mine = spans.slice(before).filter((s) => /enterRow|leaveRow|peek\.|drawPeek|drawer|pages\.(draw|put|paintOn)$/.test(s.name));
  (score[mode] ??= []).push(seen.page ? 1 : 0);
  console.log(seen.page ? "ok  " : "LOST", mode, n, JSON.stringify(seen), "cursor", cursor().join(), "window", front().join(), "|", mine.map((s) => `${s.name}@${Math.round(s.at - (mine[0]?.at ?? 0))}+${Math.round(s.ms)}`).join(" "));
  await stop();
};
for (let n = 0; n < 3; n++) await round("moved", n);
for (let n = 0; n < 16 && Date.now() - started < 9 * 60_000; n++) { await round("as-is", n); await round("parked", n); }
for (const [mode, all] of Object.entries(score)) console.log(mode, all.reduce((a, b) => a + b, 0), "of", all.length, "saw the page");
demo.kill(); process.exit(0);
