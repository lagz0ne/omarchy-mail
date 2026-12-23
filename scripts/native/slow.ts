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

const { app, cells, spans } = driven;

const label = process.argv[2] ?? "as it is";

const rowsThere = async () =>
  (await app.getByType("div").all()).some(({ testId }) => testId?.startsWith("row-"));

for (let i = 0; i < 100 && !(await rowsThere()); i++) await Bun.sleep(100);

await Bun.sleep(3000);

const worst: number[] = [];

for (let press = 1; press <= 12; press++) {
  await driven.frames();
  const seenSpans = spans.length;
  const from = Date.now();
  const slow: string[] = [];
  let most = 0;
  await app.call("keystrokes", { keys: "j" });

  while (Date.now() - from < 700) {
    const { maxMs } = await driven.frames();
    const now = Date.now() - from;
    most = Math.max(most, maxMs ?? 0);
    if ((maxMs ?? 0) > 20) slow.push(`${maxMs?.toFixed(0)}ms at ${now}`);
    await Bun.sleep(8);
  }

  worst.push(most);
  const long = spans
    .slice(seenSpans)
    .filter((s) => s.ms > 15)
    .map((s) => `${s.name} ${Math.round(s.at - from)}+${Math.round(s.ms)}`);
  console.log(
    `slow [${label}] press ${press}: ${slow.join(", ") || "none"} | ${long.slice(0, 9).join(", ")}`,
  );
}

worst.sort((a, b) => a - b);

console.log(
  `slow [${label}] slowest frame per press: ${worst.map((ms) => ms.toFixed(0)).join(" ")} | ${JSON.stringify(cells.failed)}`,
);

await driven.stop();
demo.kill();
await demo.exited;
rmSync(home, { recursive: true, force: true });
process.exit(0);
