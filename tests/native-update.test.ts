import { createHash, generateKeyPairSync, sign } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { expect, test } from "vite-plus/test";

import { around, platform } from "@/native/host";
import {
  checkUpdate,
  feed,
  launch,
  putBack,
  pull,
  restartMail,
  running,
  system,
  trusted,
  updates,
} from "@/native/update.server";
import { life } from "@/native/window";

const mine = generateKeyPairSync("ed25519");

const other = generateKeyPairSync("ed25519");

type Case = {
  name?: string;
  next?: string;
  on?: boolean;
  by?: typeof mine.privateKey;
  spoil?: boolean;
  lack?: string;
};

const usual = {
  name: "linux",
  next: "2.0.0",
  on: true,
  by: mine.privateKey,
  spoil: false,
  lack: "",
};

/** What each system runs to start the new program. */
const restarts: Record<string, (at: { home: string; here: string }) => string[]> = {
  linux: ({ here }) => [join(here, "omarchy-mail-native")],
  darwin: ({ home }) => ["open", "-n", join(home, "app/Mail.app")],
  win32: ({ here }) => [join(here, "omarchy-mail-native.exe")],
};

const seats: Record<string, string> = { darwin: "Mail.app/Contents/MacOS" };

const publish = async ({ next, by, spoil, lack }: typeof usual, seat: string, both: string[]) => {
  const inner = Object.fromEntries(
    both.filter((file) => file !== lack).map((file) => [join("Mail-x", seat, file), "new"]),
  );
  const packed = await new Bun.Archive(inner, { compress: "gzip" }).bytes();
  const sha256 = createHash("sha256").update(packed).digest("hex");
  const files = { "this-one": { name: "Mail-x.tar.gz", sha256 } };
  const list = Buffer.from(JSON.stringify({ version: next, files }));

  const served: Record<string, Uint8Array> = {
    "update.json": list,
    "update.json.sig": Buffer.from(sign(null, list, by).toString("base64")),
    "Mail-x.tar.gz": spoil ? new Uint8Array([...packed, 1]) : packed,
  };
  return served;
};

const setUp = async (input: Case) => {
  const all = { ...usual, ...input };
  const { name, on } = all;
  const home = mkdtempSync(join(tmpdir(), "mail-update-"));
  const seat = seats[name] ?? "";
  const here = join(home, "app", seat);
  const both = ["omarchy-mail", "omarchy-mail-native"].map((file) =>
    name === "win32" ? `${file}.exe` : file,
  );
  mkdirSync(here, { recursive: true });
  for (const file of both) writeFileSync(join(here, file), "old");

  const served = await publish(all, seat, both);
  const asked: string[] = [];
  const started: string[][] = [];
  const stop = new AbortController();
  const app = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS })],
    tags: [
      platform(name),
      around({ home, env: { XDG_CACHE_HOME: join(home, "cache"), LOCALAPPDATA: home } }),
      running({ version: "1.0.0", exe: join(here, both[1] ?? ""), on }),
      system("this-one"),
      feed("https://mail.test"),
      trusted(mine.publicKey.export({ type: "spki", format: "der" }).toString("base64")),
      launch((argv) => void started.push([...argv])),
      life(stop),
      pull(async (url) => {
        const file = url.slice("https://mail.test/".length);
        asked.push(file);
        const bytes = served[file];
        return bytes ? new Response(new Uint8Array(bytes)) : new Response("", { status: 404 });
      }),
    ],
  }).ready;
  const inPlace = () => both.map((file) => readFileSync(join(here, file), "utf8"));
  return { app, asked, started, stop, inPlace, here, home };
};

for (const name of ["linux", "darwin", "win32"]) {
  test(`${name}: a newer release replaces both programs, then restarts`, async () => {
    const w = await setUp({ name });
    expect(await w.app.run(checkUpdate)).toMatchObject({ state: "ready", version: "2.0.0" });
    expect(w.inPlace()).toEqual(["new", "new"]);
    expect(readdirSync(w.here).filter((file) => /\.(new|old)$/.test(file))).toEqual([]);

    await w.app.run(checkUpdate);
    expect(w.asked).toHaveLength(3);

    expect(w.app.run(restartMail)).toBe("restarting");
    expect(w.stop.signal.aborted).toBe(true);
    expect(w.started).toEqual([restarts[name]?.(w)]);
    await w.app.close();
  });
}

test("the same version is left alone", async () => {
  const w = await setUp({ next: "1.0.0" });
  expect(await w.app.run(checkUpdate)).toMatchObject({ state: "current" });
  expect(w.asked).not.toContain("Mail-x.tar.gz");
  expect(w.inPlace()).toEqual(["old", "old"]);
  await w.app.close();
});

test("a stranger's release, a changed download and a broken one are refused", async () => {
  const cases: Array<[Case, string]> = [
    [{ by: other.privateKey }, "not signed"],
    [{ spoil: true }, "does not match"],
    [{ lack: "omarchy-mail-native" }, "is missing"],
  ];
  for (const [input, why] of cases) {
    const w = await setUp(input);
    const out = await w.app.run(checkUpdate);

    expect(out.state).toBe("failed");
    expect(out.why).toContain(why);
    expect(w.inPlace()).toEqual(["old", "old"]);
    await w.app.close();
  }
});

test("a copy that is not installed never asks", async () => {
  const w = await setUp({ on: false });
  expect(await w.app.run(checkUpdate)).toMatchObject({ state: "idle" });
  expect(w.asked).toEqual([]);
  expect(existsSync(join(w.home, "cache/update"))).toBe(false);
  await w.app.close();
});

test("closing never waits for the next check", async () => {
  const app = await createScope({
    capsules: [updates()],
    tags: [platform("linux"), running({ version: "1.0.0", exe: "/app/mail", on: true })],
  }).ready;
  await Bun.sleep(20);
  const from = performance.now();
  await app.close();
  expect(performance.now() - from).toBeLessThan(1_000);
});

test("a swap that stops halfway is put back", async () => {
  const w = await setUp({});
  const moved = [join(w.here, "omarchy-mail")];
  writeFileSync(`${moved[0]}.old`, "older");

  await w.app.run(putBack, { input: { moved } });
  expect(w.inPlace()).toEqual(["older", "old"]);
  await w.app.close();
});
