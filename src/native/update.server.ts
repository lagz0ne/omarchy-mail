import { createHash, createPublicKey, verify } from "node:crypto";
import { existsSync, renameSync } from "node:fs";
import { chmod, cp, mkdir, readFile, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { capsule, data, operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { baseVersion as version } from "~/components/health/health";

import { host } from "./host";
import { life } from "./window";

export const running = tag<{
  readonly version: string;
  readonly exe: string;
  readonly on: boolean;
}>({
  label: "update.running",
  default: {
    version,
    exe: process.execPath,
    on:
      !/^bun(\.exe)?$/.test(basename(process.execPath)) &&
      !process.env.MAIL_URL &&
      process.env.MAIL_UPDATES !== "off",
  },
});

export const system = tag<string>({
  label: "update.system",
  default: `${process.platform}-${process.arch}`,
});

export const feed = tag<string>({
  label: "update.feed",
  default:
    process.env.MAIL_UPDATES || "https://github.com/lagz0ne/omarchy-mail/releases/latest/download",
});

export const trusted = tag<string>({
  label: "update.trusted",
  default:
    process.env.MAIL_UPDATE_KEY || "MCowBQYDK2VwAyEAcTrjKc7lQvfM3GBLbEicMz1IBdEEdfui+HZOlLrafWc=",
});

export const pull = tag<(url: string, signal: AbortSignal) => Promise<Response>>({
  label: "update.pull",
  default: (url, signal) => fetch(url, { redirect: "follow", signal }),
});

export const launch = tag<(argv: readonly string[]) => void>({
  label: "update.launch",
  default: (argv) =>
    Bun.spawn([...argv], { stdio: ["ignore", "ignore", "ignore"], detached: true }).unref(),
});

const rhythm = tag<{ readonly first: number; readonly every: number }>({
  label: "update.rhythm",
  default: { first: 20_000, every: 6 * 3_600_000 },
});

const file = z.object({
  name: z.string().check(z.regex(/^[\w-][\w.-]*\.tar\.gz$/)),
  sha256: z.string().check(z.regex(/^[0-9a-f]{64}$/)),
});

export const release = z.object({
  version: z.string().check(z.regex(/^\d+\.\d+\.\d+$/)),
  files: z.record(z.string(), file),
});

type State = {
  readonly state: "idle" | "checking" | "getting" | "ready" | "current" | "failed";
  readonly version: string;
  readonly why: string;
  readonly mine: string;
  readonly on: boolean;
};

export const update = data<State>({
  label: "update.state",
  initial: { state: "idle", version: "", why: "", mine: version, on: false },
});

const getBytes = operation({
  label: "update.getBytes",
  input: z.object({ name: z.string() }),
  depends: { feed, pull },
  run: async ({ feed, pull }, { input, signal }) => {
    const res = await pull(`${feed}/${input.name}`, signal);
    if (!res.ok) throw new Error(`${input.name} answered ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  },
});

export const readRelease = operation({
  label: "update.readRelease",
  depends: { getBytes, trusted },
  run: async ({ getBytes, trusted }) => {
    const [list, mark] = await Promise.all([
      getBytes.run({ input: { name: "update.json" } }),
      getBytes.run({ input: { name: "update.json.sig" } }),
    ]);
    const key = createPublicKey({
      key: Buffer.from(trusted, "base64"),
      format: "der",
      type: "spki",
    });
    const signature = Buffer.from(Buffer.from(mark).toString("utf8").trim(), "base64");
    if (!verify(null, list, key, signature)) throw new Error("The release is not signed by Mail");

    return release.parse(JSON.parse(Buffer.from(list).toString("utf8")));
  },
});

const fetchFiles = operation({
  label: "update.fetch",
  input: z.extend(file, { folder: z.string() }),
  depends: { getBytes },
  run: async ({ getBytes }, { input: { name, sha256, folder } }) => {
    const bytes = await getBytes.run({ input: { name } });
    const sum = createHash("sha256").update(bytes).digest("hex");
    if (sum !== sha256) throw new Error("The download does not match the release");

    await rm(folder, { recursive: true, force: true });
    await mkdir(folder, { recursive: true });
    await new Bun.Archive(bytes).extract(folder);
    return join(folder, name.replace(/\.tar\.gz$/, ""));
  },
});

const pairsOf = operation({
  label: "update.pairs",
  input: z.object({ from: z.string() }),
  depends: { host, running },
  run: ({ host, running }, { input: { from } }) => {
    if (host.name === "darwin") {
      const app = dirname(dirname(dirname(running.exe)));
      if (!app.endsWith(".app")) throw new Error("Mail is not running from its app");
      return [{ from: join(from, "Mail.app"), to: app }];
    }

    const here = dirname(running.exe);
    return ["omarchy-mail", "omarchy-mail-native"].map((name) => ({
      from: join(from, name + host.exe),
      to: join(here, name + host.exe),
    }));
  },
});

const pairs = z.array(z.object({ from: z.string(), to: z.string() }));

const layBeside = operation({
  label: "update.layBeside",
  input: z.object({ pairs }),
  depends: { host },
  run: async ({ host }, { input }) => {
    for (const { from, to } of input.pairs) {
      if (!existsSync(from) || !existsSync(to)) throw new Error(`${basename(to)} is missing`);
      await rm(`${to}.new`, { recursive: true, force: true });
      await rm(`${to}.old`, { recursive: true, force: true });
      await cp(from, `${to}.new`, { recursive: true });
      if (host.name === "linux") await chmod(`${to}.new`, 0o755);
    }
  },
});

export const putBack = operation({
  label: "update.putBack",
  input: z.object({ moved: z.array(z.string()) }),
  run: async (_, { input }) => {
    for (const to of input.moved) {
      await rm(to, { recursive: true, force: true });
      await rename(`${to}.old`, to);
    }
  },
});

export const swapIn = operation({
  label: "update.swap",
  input: z.object({ from: z.string() }),
  depends: { pairsOf, layBeside, putBack },
  run: async ({ pairsOf, layBeside, putBack }, { input }) => {
    const pairs = pairsOf.run({ input });
    await layBeside.run({ input: { pairs } });
    const moved: string[] = [];
    try {
      for (const { to } of pairs) {
        renameSync(to, `${to}.old`);
        moved.push(to);
        renameSync(`${to}.new`, to);
      }
    } catch (error) {
      await putBack.run({ input: { moved } });
      throw error;
    }

    for (const { to } of pairs) {
      await rm(`${to}.old`, { recursive: true, force: true }).catch(() => undefined);
    }
    return pairs.length;
  },
});

const install = operation({
  label: "update.install",
  input: z.extend(file, { version: z.string() }),
  depends: { host, update: update.atScope.controller, fetchFiles, swapIn },
  run: async ({ host, update, fetchFiles, swapIn }, { input }) => {
    const { version, name, sha256 } = input;
    const folder = join(host.cache, "update");
    update.set({ ...update.get(), state: "getting", version });
    const from = await fetchFiles.run({ input: { name, sha256, folder } });
    await swapIn.run({ input: { from } });

    await rm(folder, { recursive: true, force: true });
    update.set({ ...update.get(), state: "ready", version });
  },
});

const lookAndInstall = operation({
  label: "update.look",
  depends: { running, system, update: update.atScope.controller, readRelease, install },
  run: async ({ running, system, update, readRelease, install }) => {
    const next = await readRelease.run();
    const mine = next.files[system];
    if (!mine || Bun.semver.order(next.version, running.version) <= 0) {
      update.set({ ...update.get(), state: "current" });
      return;
    }

    await install.run({ input: { ...mine, version: next.version } });
  },
});

export const checkUpdate = operation({
  label: "update.check",
  depends: { running, update: update.atScope.controller, lookAndInstall },
  run: async ({ running, update, lookAndInstall }) => {
    const { state } = update.get();
    if (!running.on || ["checking", "getting", "ready"].includes(state)) return update.get();

    update.set({ ...update.get(), state: "checking", version: "", why: "" });
    await lookAndInstall.run().catch((error: unknown) => {
      update.set({ ...update.get(), state: "failed", why: String(error).slice(0, 300) });
    });
    return update.get();
  },
});

export const restartMail = operation({
  label: "update.restart",
  depends: { running, host, launch, life: life.optional },
  run: ({ running, host, launch, life }) => {
    const app = dirname(dirname(dirname(running.exe)));
    launch(host.name === "darwin" ? ["open", "-n", app] : [running.exe]);
    if (life.present) life.value.abort();
    return "restarting" as const;
  },
});

const keepCurrent = operation({
  label: "update.keepCurrent",
  depends: { rhythm, checkUpdate },
  run: async ({ rhythm, checkUpdate }, { clock, signal }) => {
    await clock.sleep(rhythm.first, signal);
    for (;;) {
      await checkUpdate.run();
      await clock.sleep(rhythm.every, signal);
    }
  },
});

export const updates = capsule({
  label: "updates",
  config: { running, rhythm },
  hooks: {
    async start({ config, next, load, run, closing }) {
      await next();
      const { version: mine, on } = config.running;
      const now = load(update, { role: "state", explain: "What Settings says about updates" });
      now.set({ ...now.get(), mine, on });
      if (!config.running.on) return;

      void run(
        keepCurrent,
        { signal: closing },
        { role: "worker", explain: "Looks for a newer Mail now and then" },
      ).catch(() => undefined);
    },
  },
});
