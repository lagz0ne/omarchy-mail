import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import { start } from "./drive";

const home = mkdtempSync(join(tmpdir(), "mail-smoke-"));

const port = String(20_000 + (process.pid % 20_000));

const bin = process.env.MAIL_NATIVE_BIN ?? "";

const mac = process.platform === "darwin";

const top = mac ? dirname(dirname(dirname(dirname(bin)))) : dirname(bin);

const keys = generateKeyPairSync("ed25519");

const packed = await Bun.file(`${top}.tar.gz`).bytes();

const list = Buffer.from(
  JSON.stringify({
    version: "99.0.0",
    files: {
      [`${process.platform}-${process.arch}`]: {
        name: basename(`${top}.tar.gz`),
        sha256: createHash("sha256").update(packed).digest("hex"),
      },
    },
  }),
);

const mark = sign(null, list, keys.privateKey).toString("base64");

const shelf = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: (req) => {
    if (req.url.endsWith("/update.json")) return new Response(list);
    return new Response(req.url.endsWith(".sig") ? mark : packed);
  },
});

const env = {
  MAIL_URL: "",
  PORT: port,
  MAIL_HOME: join(home, "data"),
  MAIL_NATIVE_STATE: home,
  MAIL_UPDATES: `http://127.0.0.1:${shelf.port}`,
  MAIL_UPDATE_KEY: keys.publicKey.export({ type: "spki", format: "der" }).toString("base64"),
};

const driven = await start("/settings", env);

const res = await fetch(`http://127.0.0.1:${port}/api/health`);

console.log(`ok   the packaged app started its own mail service: ${await res.text()}`);

const was = statSync(bin).ino;

const wait = async (what: string, ok: () => Promise<boolean> | boolean) => {
  for (let i = 0; i < 600; i++) {
    if (await ok()) return;
    await Bun.sleep(50);
  }
  throw new Error(`never: ${what}: ${JSON.stringify(driven.cells.update)}`);
};

const button = driven.app.getByTestId("update");

await wait("the update button", async () => (await button.count()) > 0);

await button.click();

await wait("updated", () => JSON.stringify(driven.cells.update).includes('"ready"'));

if (statSync(bin).ino === was) throw new Error("the app was not replaced");

await driven.stop();

const again = await start("/settings", { ...env, MAIL_UPDATES: "off" });

await again.stop();

void shelf.stop(true);

console.log("ok   it replaced itself with a signed release, and the new copy starts");

if (Bun.which("lsof")) {
  const pids = await Bun.$`lsof -ti tcp:${port} -sTCP:LISTEN`.nothrow().text();
  for (const pid of pids.split("\n").filter(Boolean)) process.kill(Number(pid));
}

process.exit(res.ok ? 0 : 1);
