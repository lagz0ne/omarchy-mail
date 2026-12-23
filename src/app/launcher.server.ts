import { join } from "node:path";

import { capsule, operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { browsers } from "@/mail/route.server";

export type Run = (
  argv: readonly string[],
) => Promise<{ readonly code: number; readonly out: string }>;

export type Spawn = (argv: readonly string[]) => void;

const runner = tag<Run>({
  label: "launcher.run",
  default: async (argv) => {
    const bin = argv[0];
    if (bin === undefined || Bun.which(bin) === null) return { code: 127, out: "" };

    const child = Bun.spawn([...argv], { stdout: "pipe", stderr: "ignore", windowsHide: true });
    const out = await new Response(child.stdout).text();
    return { code: await child.exited, out };
  },
});

const spawner = tag<Spawn>({
  label: "launcher.spawn",
  default: (argv) => {
    Bun.spawn([...argv], {
      stdio: ["ignore", "ignore", "ignore"],
      detached: true,
      windowsHide: true,
    }).unref();
  },
});

const fetcher = tag<(url: string) => Promise<boolean>>({
  label: "launcher.alive",
  default: (url) =>
    fetch(url)
      .then((res) => res.ok)
      .catch(() => false),
});

const origin = tag<string>({ label: "launcher.origin" });

const profileDir = tag<string>({ label: "launcher.profileDir" });

const profileName = tag<string>({ label: "launcher.profileName", default: "OmarchyMail" });

const service = tag<string | null>({ label: "launcher.service", default: "omarchy-mail" });

const native = tag<{ readonly bin: string; readonly entry: string }>({
  label: "launcher.native",
  default: { bin: ".local/bin/omarchy-mail-native", entry: "Mail" },
});

const self = tag<readonly string[]>({ label: "launcher.self", default: [] });

const waitFor = tag<{ readonly tries: number; readonly every: number }>({
  label: "launcher.waitFor",
  default: { tries: 40, every: 150 },
});

export const launcher = capsule({
  label: "launcher",
  config: {
    run: runner,
    spawn: spawner,
    alive: fetcher,
    origin: origin.required,
    profileDir: profileDir.required,
    profileName,
    service,
    native,
    self,
    waitFor,
  },
  hooks: {
    async start({ config, next }) {
      await next();
      return config;
    },
  },
});

const waitUp = operation({
  label: "app.waitUp",
  depends: { launcher },
  run: async ({ launcher: l }, { clock }) => {
    for (let n = 0; n < l.waitFor.tries; n++) {
      await clock.sleep(l.waitFor.every);
      if (await l.alive(`${l.origin}/api/health`)) return true;
    }
    return false;
  },
});

export const ensureServer = operation({
  label: "app.ensureServer",
  depends: { launcher, waitUp },
  run: async ({ launcher: l, waitUp }, { raise }) => {
    if (await l.alive(`${l.origin}/api/health`)) return "running" as const;

    const unit = l.service
      ? await l.run(["systemctl", "--user", "start", l.service])
      : { code: 1, out: "" };
    if (unit.code === 0 && (await waitUp.run())) return "started" as const;

    if (l.self.length > 0) {
      l.spawn(l.self);
      if (await waitUp.run()) return "spawned" as const;
    }
    return raise("ServerDown", { origin: l.origin });
  },
});

const clients = z.catch(
  z.pipe(
    z.pipe(
      z.string(),
      z.transform((text, ctx): unknown => {
        try {
          return JSON.parse(text);
        } catch {
          ctx.issues.push({ code: "custom", message: "not JSON", input: text });
          return z.NEVER;
        }
      }),
    ),
    z.array(z.object({ class: z.string(), address: z.string() })),
  ),
  [],
);

const hasNative = operation({
  label: "app.hasNative",
  depends: { launcher, browsers },
  run: ({ launcher: l, browsers: b }) => b.which(join(b.home, l.native.bin)),
});

export const focusWindow = operation({
  label: "app.focus",
  depends: { launcher, hasNative },
  run: async ({ launcher: l, hasNative }) => {
    if (hasNative.run()) return "none" as const;

    const listed = await l.run(["hyprctl", "clients", "-j"]);
    const host = new URL(l.origin).hostname;
    const mine = `${host}__-${l.profileName}`;
    const found = clients
      .parse(listed.code === 0 ? listed.out : "")
      .find((c) => c.class.endsWith(mine));
    if (!found) return "none" as const;

    await l.run(["hyprctl", "dispatch", "focuswindow", `address:${found.address}`]);
    return "focused" as const;
  },
});

export const openWindow = operation({
  label: "app.window",
  depends: { launcher, browsers, hasNative },
  run: ({ launcher: l, browsers: b, hasNative }) => {
    if (hasNative.run()) {
      l.spawn(["gtk-launch", l.native.entry]);
      return "native";
    }

    const bin = b.catalog
      .filter((browser) => browser.family === "chromium")
      .flatMap((browser) => browser.bins)
      .map((one) => (one.startsWith("~/") ? join(b.home, one.slice(2)) : one))
      .find((one) => b.which(one));
    if (!bin) {
      l.spawn([...b.system, `${l.origin}/`]);
      return "system";
    }

    l.spawn([
      bin,
      `--app=${l.origin}/`,
      `--user-data-dir=${l.profileDir}`,
      `--profile-directory=${l.profileName}`,
      "--no-first-run",
      "--no-default-browser-check",
    ]);
    return bin;
  },
});

export const openApp = operation({
  label: "app.open",
  depends: { ensureServer, focusWindow, openWindow },
  run: async ({ ensureServer, focusWindow, openWindow }) => {
    const server = await ensureServer.run();
    const focused = await focusWindow.run();
    if (focused === "focused") return { server, window: "focused" as const };

    const browser = openWindow.run();
    return { server, window: "opened" as const, browser };
  },
});
