import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { expect, test } from "vite-plus/test";

import { ensureServer, focusWindow, launcher, openApp, openWindow } from "@/app/launcher.server";
import { browsers } from "@/mail/route.server";

type World = {
  up: boolean;
  startsAfter: number;
  installed: string[];
  windows: { class: string; address: string }[];
  ran: string[];
  spawned: string[][];
  clients: string;
  unit: number;
  platform: string;
  service: string | null;
  self: string[];
};

const starting = (world: World) =>
  world.ran.includes("systemctl --user start omarchy-mail") ||
  world.spawned.some((argv) => argv[1] === "serve");

const boot = async (world: World) =>
  createScope({
    capsules: [
      exits({ file: process.env.TINKER_EXITS }),
      browsers({
        home: "/home/me",
        platform: world.platform,
        which: (bin) => world.installed.includes(bin),
      }),
      launcher({
        origin: "http://127.0.0.1:6245",
        profileDir: "/data/window",
        service: world.service,
        self: world.self,
        waitFor: { tries: 3, every: 1 },
        alive: async () => world.up || (starting(world) && --world.startsAfter <= 0),
        spawn: (argv) => void world.spawned.push([...argv]),
        run: async (argv) => {
          const line = argv.join(" ");
          world.ran.push(line);
          if (argv[0] === "systemctl") return { code: world.unit, out: "" };
          if (line === "hyprctl clients -j") {
            return { code: 0, out: world.clients || JSON.stringify(world.windows) };
          }
          return { code: 0, out: "" };
        },
      }),
    ],
  }).ready;

const fresh = (more: Partial<World> = {}): World => ({
  up: true,
  startsAfter: 1,
  installed: ["chromium"],
  windows: [],
  ran: [],
  spawned: [],
  clients: "",
  unit: 0,
  platform: "linux",
  service: "omarchy-mail",
  self: [],
  ...more,
});

const appArgs = [
  "--app=http://127.0.0.1:6245/",
  "--user-data-dir=/data/window",
  "--profile-directory=OmarchyMail",
  "--no-first-run",
  "--no-default-browser-check",
];

test("open: a running server and an open window: the window is focused", async () => {
  const world = fresh({ windows: [{ class: "chrome-127.0.0.1__-OmarchyMail", address: "0xa" }] });
  const app = await boot(world);

  expect(await app.run(openApp)).toEqual({ server: "running", window: "focused" });
  expect(world.ran).toContain("hyprctl dispatch focuswindow address:0xa");
  expect(world.spawned).toEqual([]);
  await app.close();
});

test("open: no server yet, no window: the service starts and a window opens", async () => {
  const world = fresh({
    up: false,
    startsAfter: 2,
    installed: ["microsoft-edge-stable"],
    windows: [{ class: "msedge-127.0.0.1__-Default", address: "0xb" }],
  });
  const app = await boot(world);
  expect(await app.run(openApp)).toEqual({
    server: "started",
    window: "opened",
    browser: "microsoft-edge-stable",
  });
  expect(world.spawned[0]).toEqual(["microsoft-edge-stable", ...appArgs]);
  await app.close();
});

test("open: no service unit: the binary starts its own server", async () => {
  const world = fresh({ up: false, unit: 5, self: ["/opt/mail/mail", "serve"] });
  const app = await boot(world);

  expect(await app.run(ensureServer)).toBe("spawned");
  expect(world.ran).toContain("systemctl --user start omarchy-mail");
  expect(world.spawned).toEqual([["/opt/mail/mail", "serve"]]);
  await app.close();
});

test("open: with the native app installed, its launcher entry opens or focuses it", async () => {
  const world = fresh({
    installed: ["/home/me/.local/bin/omarchy-mail-native", "chromium"],
    windows: [{ class: "chrome-127.0.0.1__-OmarchyMail", address: "0xa" }],
  });
  const app = await boot(world);

  expect(await app.run(openApp)).toEqual({
    server: "running",
    window: "opened",
    browser: "native",
  });
  expect(world.spawned).toEqual([["gtk-launch", "Mail"]]);
  expect(world.ran).toEqual([]);
  await app.close();
});

test("open on macOS: no service, Chrome from Applications, own server", async () => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const world = fresh({
    up: false,
    platform: "darwin",
    service: null,
    self: ["/Applications/Mail.app/Contents/MacOS/mail", "serve"],
    installed: [chrome],
  });
  const app = await boot(world);

  expect(await app.run(openApp)).toEqual({ server: "spawned", window: "opened", browser: chrome });
  expect(world.ran.some((line) => line.startsWith("systemctl"))).toBe(false);
  expect(world.spawned[1]).toEqual([chrome, ...appArgs]);
  await app.close();
});

test("open on Windows: Edge is used when Chrome is missing", async () => {
  const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
  const world = fresh({ platform: "win32", service: null, installed: [edge] });
  const app = await boot(world);

  expect(app.run(openWindow)).toBe(edge);
  expect(world.spawned).toEqual([[edge, ...appArgs]]);
  await app.close();
});

test("open: no Chromium-family browser: the system browser opens the app", async () => {
  const world = fresh({ installed: ["firefox"] });
  const app = await boot(world);

  expect(app.run(openWindow)).toBe("system");
  expect(world.spawned).toEqual([["xdg-open", "http://127.0.0.1:6245/"]]);
  await app.close();
});

test("a server that never comes up, and broken hyprctl output", async () => {
  const world = fresh({
    up: false,
    startsAfter: 99,
    self: ["/opt/mail/mail", "serve"],
    clients: "not json",
  });
  const app = await boot(world);

  const down = await app.settle(ensureServer);
  expect(down.status === "failed" && Object(down.error).kind).toBe("ServerDown");
  expect(world.spawned).toEqual([["/opt/mail/mail", "serve"]]);
  expect(await app.run(focusWindow)).toBe("none");
  await app.close();
});

test("no service and no way to start one: the server is down", async () => {
  const world = fresh({ up: false, service: null });
  const app = await boot(world);

  const down = await app.settle(ensureServer);
  expect(down.status === "failed" && Object(down.error).kind).toBe("ServerDown");
  expect(world.ran).toEqual([]);
  await app.close();
});
