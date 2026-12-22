import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { createScope } from "@tinkered/core";

import { baseVersion as version } from "~/components/health/health";

import { feed, pull, readRelease, release } from "@/native/update.server";

const [folder = "release"] = process.argv.slice(2);

const pem = process.env.UPDATE_KEY ?? "";

if (!pem) throw new Error("UPDATE_KEY is missing");

const systems: Record<string, string> = {
  "Mail-linux-x64.tar.gz": "linux-x64",
  "Mail-macos-arm64.tar.gz": "darwin-arm64",
  "Mail-windows-x64.tar.gz": "win32-x64",
  "Mail-windows-arm64.tar.gz": "win32-arm64",
};

const names = readdirSync(folder).filter((name) => name in systems);

if (names.length !== 4) throw new Error(`expected four systems, found: ${names.join(", ")}`);

const files = Object.fromEntries(
  names.map((name) => {
    const sha256 = createHash("sha256")
      .update(readFileSync(join(folder, name)))
      .digest("hex");
    return [systems[name], { name, sha256 }];
  }),
);

const list = Buffer.from(JSON.stringify(release.parse({ version, files }), null, 2));

const key = createPrivateKey(pem);

writeFileSync(join(folder, "update.json"), list);
writeFileSync(join(folder, "update.json.sig"), sign(null, list, key).toString("base64"));

const app = createScope({
  tags: [
    feed("release"),
    pull(async (url) => new Response(Bun.file(join(folder, url.replace("release/", ""))))),
  ],
});

const read = await app.run(readRelease);

await app.close();

const own = createPublicKey(key).export({ type: "spki", format: "der" }).toString("base64");

console.log(`release ${read.version}, signed and readable by the app; key ${own.slice(-12)}`);
