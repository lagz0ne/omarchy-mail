import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { start } from "./drive";

const home = mkdtempSync(join(tmpdir(), "mail-walk-"));

const port = String(20_000 + (process.pid % 20_000));

const mailUrl = `http://127.0.0.1:${port}`;

const demo = Bun.spawn(["bun", "demo/serve.ts"], {
  cwd: Bun.fileURLToPath(new URL("../..", import.meta.url)),
  env: { ...process.env, DEMO_PORT: port, DEMO_HOME: join(home, "data") },
  stdout: "ignore",
  stderr: "ignore",
});

for (let i = 0; i < 100; i++) {
  const up = await fetch(`${mailUrl}/api/theme.css`).then(
    (r) => r.ok,
    () => false,
  );
  if (up) break;
  await Bun.sleep(100);
}

const driven = await start("/box/all", { MAIL_NATIVE_STATE: home, MAIL_URL: mailUrl }).catch(
  (error: unknown) => {
    demo.kill();
    throw error;
  },
);

const { app } = driven;

const label = process.argv[2] ?? "as it is";

for (let i = 0; i < 200 && (await app.getByText("Photos from the weekend").count()) === 0; i++) {
  await Bun.sleep(100);
}

await Bun.sleep(3000);

const burn = (many: number) =>
  Array.from({ length: many }, () => Bun.spawn([process.execPath, "-e", "for (;;) {}"]));

const watch = async (what: string) => {
  await driven.frames();
  const each: number[] = [];

  for (let i = 0; i < 60; i++) {
    await Bun.sleep(50);
    const { maxMs } = await driven.frames();
    if (maxMs) each.push(maxMs);
  }

  each.sort((a, b) => a - b);
  const [low, mid, high] = [0, 0.5, 0.9].map((k) =>
    (each[Math.floor(k * each.length)] ?? 0).toFixed(1),
  );
  console.log(
    `slow [${label}] ${what}: low ${low} middle ${mid} 90% ${high} ms, ${each.length} frames`,
  );
};

const cores = navigator.hardwareConcurrency;

await app.call("keystrokes", { keys: "j" });

await Bun.sleep(4000);

await watch("only the icon turns, computer quiet");

for (const many of [1, cores]) {
  const busy = burn(many);
  await Bun.sleep(300);
  await watch(`only the icon turns, ${many} of ${cores} cores busy`);
  for (const child of busy) child.kill();
}

await driven.stop();
demo.kill();
await demo.exited;
rmSync(home, { recursive: true, force: true });
process.exit(0);
