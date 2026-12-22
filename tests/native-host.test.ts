import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { expect, test } from "vite-plus/test";

import {
  answers,
  beside,
  detach,
  freshen,
  handOver,
  patience,
  wakeServer,
} from "@/native/backend.server";
import { copyText, openUrl, spawn, warnUser } from "@/native/desktop";
import { around, ask, finds, host, platform } from "@/native/host";
import { readScale } from "@/native/scale";
import { running } from "@/native/update.server";

import { closeAll, open } from "./support/native-world";

const on = async (
  name: string,
  {
    env = {},
    has = () => true,
    unit = 1,
    wakes = false,
  }: {
    env?: Record<string, string>;
    has?: (bin: string) => boolean;
    unit?: number;
    wakes?: boolean;
  } = {},
) => {
  const ran: string[] = [];
  const texts: Uint8Array[] = [];
  const up = { now: false };
  const app = await createScope({
    capsules: [exits({ file: process.env.TINKER_EXITS })],
    tags: [
      platform(name),
      around({ home: "/me", env }),
      finds(has),
      spawn((argv, text) => {
        ran.push(argv.join(" "));
        if (text) texts.push(text);
      }),
      ask(async (argv) => {
        ran.push(argv.join(" "));
        if (argv[0] === "hyprctl") return { code: 0, out: '[{"focused":true,"scale":1.5}]' };
        up.now = unit === 0;
        return { code: unit, out: "" };
      }),
      answers(async () => up.now),
      detach(async (argv) => {
        ran.push(argv.join(" ").replaceAll("\\", "/"));
        up.now = wakes;
      }),
      beside("/app"),
      patience({ tries: 2, every: 1 }),
    ],
  }).ready;
  return { app, ran, texts };
};

const wake = { input: { origin: "http://127.0.0.1:1", shared: true } };

const linuxOnly = /wl-copy|xclip|xdg-open|hyprctl|systemctl|notify-send/;

for (const name of ["darwin", "win32"]) {
  test(`${name}: no Linux command ever runs`, async () => {
    const { app, ran } = await on(name, {
      env: { HYPRLAND_INSTANCE_SIGNATURE: "x" },
      wakes: true,
    });

    expect(app.run(copyText, { input: { text: "Xin chào" } })).toBe("copied");
    expect(app.run(openUrl, { input: { url: "https://a.dev/" } })).toBe("opened");
    expect(app.run(warnUser, { input: { title: "a", text: "b" } })).toBe("silent");
    expect(await app.run(readScale, { input: { fixed: 0 } })).toBe(2);
    expect(await app.run(wakeServer, wake)).toBe("started");

    expect(ran).toHaveLength(3);
    expect(ran.filter((line) => linuxOnly.test(line))).toEqual([]);
    expect(ran.at(-1)).toBe(`/app/omarchy-mail${name === "win32" ? ".exe" : ""} serve`);
    await app.close();
  });
}

test("each system has its own folders, main key and browsers", async () => {
  const mac = (await on("darwin")).app.resolve(host);
  expect(mac.mainKey).toBe("cmd");
  expect(mac.state).toContain("Library");
  expect(mac.browsers.every((bin) => bin.startsWith("/Applications/"))).toBe(true);

  const windows = (await on("win32", { env: { LOCALAPPDATA: "C:/L" } })).app.resolve(host);
  expect(windows.state).toContain("L");
  expect(windows.browsers.some((bin) => bin.endsWith("msedge.exe"))).toBe(true);
  expect(windows.browsers.some((bin) => bin.startsWith("~"))).toBe(false);

  const linux = (await on("linux", { env: { XDG_CACHE_HOME: "/c" } })).app.resolve(host);
  expect(linux.cache.replaceAll("\\", "/")).toBe("/c/omarchy-mail");
  expect(linux.browsers).toContain("chromium");

  const other = await on("beos");
  expect(() => other.app.resolve(host)).toThrow(/does not know this system/);
});

test("windows copies text its clipboard can read", async () => {
  const { app, texts } = await on("win32");
  app.run(copyText, { input: { text: "ỹ" } });
  expect([...(texts[0] ?? [])]).toEqual([0xff, 0xfe, 0xf9, 0x1e]);
  await app.close();
});

test("linux: works without Hyprland or Wayland tools", async () => {
  const x11 = await on("linux", { has: (bin) => bin === "xclip" });
  expect(x11.app.run(copyText, { input: { text: "x" } })).toBe("copied");
  expect(x11.ran).toEqual(["xclip -selection clipboard"]);
  expect(await x11.app.run(readScale, { input: { fixed: 0 } })).toBe(2);
  expect(x11.app.run(warnUser, { input: { title: "a", text: "b" } })).toBe("silent");

  const bare = await on("linux", { has: () => false });
  expect(bare.app.run(copyText, { input: { text: "x" } })).toBe("missing");
  expect(await bare.app.run(wakeServer, wake)).toBe("absent");

  const hypr = await on("linux", { env: { HYPRLAND_INSTANCE_SIGNATURE: "x" } });
  expect(await hypr.app.run(readScale, { input: { fixed: 0 } })).toBe(1.5);
  expect(hypr.app.run(warnUser, { input: { title: "a", text: "b" } })).toBe("told");
});

test("the mail service: found running, started by the system, or silent", async () => {
  const unit = await on("linux", { unit: 0 });
  expect(await unit.app.run(wakeServer, wake)).toBe("service");
  expect(await unit.app.run(wakeServer, wake)).toBe("running");
  expect(unit.ran).toEqual(["systemctl --user start omarchy-mail"]);

  const own = await on("linux", { wakes: true });
  const apart = { input: { ...wake.input, shared: false } };
  expect(await own.app.run(wakeServer, apart)).toBe("started");
  expect(own.ran).toEqual(["/app/omarchy-mail serve"]);

  expect(await (await on("darwin")).app.run(wakeServer, wake)).toBe("silent");
});

test("an email link is handed to the server", async () => {
  const w = await open();
  expect(await w.app.run(handOver, { input: { link: "mailto:ada@x.org" } })).toBe("handed");
  await closeAll();
});

test("after an update, an older mail service is renewed", async () => {
  const cases = [
    { version: "0.0.1", unit: 0, out: "current" },
    { version: "99.0.0", unit: 0, out: "restarted" },
    { version: "99.0.0", unit: 1, out: "started" },
  ];
  for (const { version, unit, out } of cases) {
    const up = { now: false };
    const w = await open(0, [
      running({ version, exe: "/app/omarchy-mail-native", on: true }),
      ask(async () => ({ code: unit, out: "" })),
      answers(async () => up.now),
      detach(async () => void (up.now = true)),
      patience({ tries: 2, every: 1 }),
    ]);

    expect(await w.app.run(freshen, wake)).toBe(out);
    await closeAll();
  }
});
