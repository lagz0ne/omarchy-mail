import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { start } from "./drive";

const home = mkdtempSync(join(tmpdir(), "mail-smoke-"));

const port = String(20_000 + (process.pid % 20_000));

const driven = await start("/box/all", {
  MAIL_URL: "",
  PORT: port,
  MAIL_HOME: join(home, "data"),
  MAIL_NATIVE_STATE: home,
});

const res = await fetch(`http://127.0.0.1:${port}/api/health`);

console.log(`ok   the packaged app started its own mail service: ${await res.text()}`);

await driven.stop();

if (Bun.which("lsof")) {
  const pids = await Bun.$`lsof -ti tcp:${port} -sTCP:LISTEN`.nothrow().text();
  for (const pid of pids.split("\n").filter(Boolean)) process.kill(Number(pid));
}

process.exit(res.ok ? 0 : 1);
