import { homedir } from "node:os";
import { join } from "node:path";

import { operation, resource, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { browserCatalog } from "@/app/browsers";

type Argv = readonly string[];

type Around = {
  readonly home: string;
  readonly env: Readonly<Record<string, string | undefined>>;
};

type Folder = { readonly env: string; readonly home: string; readonly own: string };

type System = {
  readonly copy: readonly Argv[];
  readonly copyAs: "utf8" | "utf16le";
  readonly open: Argv;
  readonly warn: Argv | null;
  readonly monitors: { readonly when: string; readonly run: Argv } | null;
  readonly service: Argv | null;
  readonly renew: Argv | null;
  readonly state: Folder;
  readonly cache: Folder;
  readonly mainKey: "ctrl" | "cmd";
  readonly exe: "" | ".exe";
  readonly clients: string;
  readonly engine: "chrome" | "webkit";
};

export type Host = Omit<System, "monitors" | "state" | "cache"> & {
  readonly name: string;
  readonly browsers: Argv;
  readonly monitors: Argv | null;
  readonly state: string;
  readonly cache: string;
};

export const platform = tag<string>({ label: "host.platform", default: process.platform });

export const around = tag<Around>({
  label: "host.around",
  default: { home: homedir(), env: process.env },
});

export const finds = tag<(bin: string) => boolean>({
  label: "host.finds",
  default: (bin) => Bun.which(bin) !== null,
});

export const ask = tag<(argv: Argv) => Promise<{ readonly code: number; readonly out: string }>>({
  label: "host.ask",
  default: async (argv) => {
    if (!argv[0] || Bun.which(argv[0]) === null) return { code: 127, out: "" };

    const child = Bun.spawn([...argv], { stdout: "pipe", stderr: "ignore", windowsHide: true });
    const out = await new Response(child.stdout).text();
    return { code: await child.exited, out };
  },
});

const systems = tag<Readonly<Record<string, System>>>({
  label: "host.systems",
  default: {
    linux: {
      copy: [["wl-copy"], ["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]],
      copyAs: "utf8",
      open: ["xdg-open"],
      warn: ["notify-send", "-a", "Mail"],
      monitors: { when: "HYPRLAND_INSTANCE_SIGNATURE", run: ["hyprctl", "monitors", "-j"] },
      service: ["systemctl", "--user", "start", "omarchy-mail"],
      renew: ["systemctl", "--user", "restart", "omarchy-mail"],
      state: { env: "XDG_STATE_HOME", home: ".local/state", own: "omarchy-mail" },
      cache: { env: "XDG_CACHE_HOME", home: ".cache", own: "omarchy-mail" },
      mainKey: "ctrl",
      exe: "",
      clients: "oauth.json",
      engine: "chrome",
    },
    darwin: {
      copy: [["pbcopy"]],
      copyAs: "utf8",
      open: ["open"],
      warn: null,
      monitors: null,
      service: null,
      renew: null,
      state: { env: "", home: "Library/Application Support", own: "omarchy-mail" },
      cache: { env: "", home: "Library/Caches", own: "omarchy-mail" },
      mainKey: "cmd",
      exe: "",
      clients: "../Resources/oauth.json",
      engine: "webkit",
    },
    win32: {
      copy: [["clip"]],
      copyAs: "utf16le",
      open: ["rundll32", "url.dll,FileProtocolHandler"],
      warn: null,
      monitors: null,
      service: null,
      renew: null,
      state: { env: "LOCALAPPDATA", home: "AppData/Local", own: "omarchy-mail/state" },
      cache: { env: "LOCALAPPDATA", home: "AppData/Local", own: "omarchy-mail/cache" },
      mainKey: "ctrl",
      exe: ".exe",
      clients: "oauth.json",
      engine: "chrome",
    },
  },
});

const folder = operation({
  label: "host.folder",
  input: z.object({ env: z.string(), home: z.string(), own: z.string() }),
  depends: { around },
  run: ({ around }, { input }) =>
    join(around.env[input.env] || join(around.home, input.home), input.own),
});

const chromiums = operation({
  label: "host.chromiums",
  depends: { around, platform },
  run: ({ around, platform }) =>
    (browserCatalog[platform] ?? [])
      .filter((browser) => browser.family === "chromium")
      .flatMap((browser) => browser.bins)
      .map((bin) => (bin.startsWith("~/") ? join(around.home, bin.slice(2)) : bin)),
});

export const host = resource({
  label: "native.host",
  depends: { platform, around, systems, folder, chromiums },
  factory: ({ platform, around, systems, folder, chromiums }): Host => {
    const system = systems[platform];
    if (!system) throw new Error(`Mail does not know this system: ${platform}`);

    const { monitors, state, cache } = system;
    return {
      ...system,
      name: platform,
      browsers: chromiums.run(),
      monitors: monitors && around.env[monitors.when] ? monitors.run : null,
      state: folder.run({ input: state }),
      cache: folder.run({ input: cache }),
    };
  },
});
