import { dirname, join } from "node:path";

import { operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { mailApi } from "@/mail/contract";

import { ask, finds, host } from "./host";
import { running } from "./update.server";

export const answers = tag<(url: string) => Promise<boolean>>({
  label: "backend.answers",
  default: (url) =>
    fetch(url).then(
      (res) => res.ok,
      () => false,
    ),
});

export const beside = tag<string>({
  label: "backend.beside",
  default: dirname(process.execPath),
});

export const detach = tag<(argv: readonly string[], clients: string) => Promise<void>>({
  label: "backend.detach",
  default: async (argv, clients) => {
    const file = Bun.file(clients);
    const keys = (await file.exists())
      ? z.record(z.string(), z.string()).parse(await file.json())
      : {};
    Bun.spawn([...argv], {
      stdio: ["ignore", "ignore", "ignore"],
      env: { ...keys, ...process.env },
      detached: true,
      windowsHide: true,
    }).unref();
  },
});

export const patience = tag<{ readonly tries: number; readonly every: number }>({
  label: "backend.patience",
  default: { tries: 80, every: 150 },
});

const comesUp = operation({
  label: "backend.comesUp",
  input: z.object({ url: z.string() }),
  depends: { answers, patience },
  run: async ({ answers, patience }, { input, clock }) => {
    for (let n = 0; n < patience.tries; n++) {
      if (await answers(input.url)) return true;
      await clock.sleep(patience.every);
    }
    return false;
  },
});

export const wakeServer = operation({
  label: "backend.wake",
  input: z.object({ origin: z.string(), shared: z.boolean() }),
  depends: { answers, ask, beside, comesUp, detach, finds, host },
  run: async ({ answers, ask, beside, comesUp, detach, finds, host }, { input }) => {
    const url = `${input.origin}/api/health`;
    if (await answers(url)) return "running" as const;

    const unit = input.shared && host.service ? await ask(host.service) : { code: 1 };
    if (unit.code === 0 && (await comesUp.run({ input: { url } }))) return "service" as const;

    const server = join(beside, `omarchy-mail${host.exe}`);
    if (!finds(server)) return "absent" as const;

    await detach([server, "serve"], join(beside, host.clients));
    return (await comesUp.run({ input: { url } })) ? ("started" as const) : ("silent" as const);
  },
});

export const freshen = operation({
  label: "backend.freshen",
  input: z.object({ origin: z.string(), shared: z.boolean() }),
  depends: {
    running,
    host,
    ask,
    told: mailApi["app.version"],
    quit: mailApi["app.quit"],
    wakeServer,
  },
  run: async ({ running, host, ask, told, quit, wakeServer }, { input, clock }) => {
    const theirs = await told.run({ input: {} }).catch(() => ({ version: "0.0.0" }));
    if (Bun.semver.order(theirs.version, running.version) >= 0) return "current" as const;

    const unit = input.shared && host.renew ? await ask(host.renew) : { code: 1 };
    if (unit.code === 0) return "restarted" as const;

    const gone = await quit.run({ input: {} }).catch(() => null);
    if (!gone) return "kept" as const;

    await clock.sleep(1_000);
    return wakeServer.run({ input });
  },
});

export const handOver = operation({
  label: "backend.handOver",
  input: z.object({ link: z.string() }),
  depends: { show: mailApi["app.show"] },
  run: async ({ show }, { input, clock }) => {
    const to = `/compose?mailto=${encodeURIComponent(input.link)}`;
    const sent = show.run({ input: { to } }).then(
      () => "handed" as const,
      () => "lost" as const,
    );
    return Promise.race([sent, clock.sleep(10_000).then(() => "lost" as const)]);
  },
});
