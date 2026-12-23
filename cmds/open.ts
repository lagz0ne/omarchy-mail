import { basename, join } from "node:path";

import { createScope } from "@tinkered/core";
import { z } from "zod/mini";

import { defineMain } from "~/base/main";

import { launcher, openApp } from "@/app/launcher.server";
import { browsers } from "@/mail/route.server";

const set = z.pipe(
  z.optional(z.string()),
  z.transform((v) => v || undefined),
);

const openEnv = z.pipe(
  z.pipe(
    z.pipe(
      z.object({
        HOME: set,
        USERPROFILE: set,
        XDG_DATA_HOME: set,
        MAIL_HOME: set,
        PORT: set,
        PUBLIC_ORIGIN: set,
      }),
      z.transform((e) => ({ ...e, HOME: e.HOME ?? e.USERPROFILE ?? "/tmp" })),
    ),
    z.transform((e) => ({
      ...e,
      XDG_DATA_HOME: e.XDG_DATA_HOME ?? join(e.HOME, ".local/share"),
    })),
  ),
  z.transform((e) => ({
    home: e.HOME,
    origin: e.PUBLIC_ORIGIN ?? `http://127.0.0.1:${e.PORT ?? "6245"}`,
    profileDir: join(e.MAIL_HOME ?? join(e.XDG_DATA_HOME, "omarchy-mail"), "window"),
    service:
      process.platform === "linux" && e.MAIL_HOME === undefined && e.PORT === undefined
        ? "omarchy-mail"
        : null,
  })),
);

const compiled = !/^bun(\.exe)?$/.test(basename(process.execPath));

export default defineMain(async ({ env, signal, stdout, stderr, exit }) => {
  const own = openEnv.parse(env);
  const app = createScope({
    signal,
    capsules: [
      browsers({ home: own.home, platform: process.platform }),
      launcher({
        origin: own.origin,
        profileDir: own.profileDir,
        service: own.service,
        self: compiled ? [process.execPath, "serve"] : [],
      }),
    ],
  });
  const live = await app.ready;
  const done = await live.settle(openApp);

  const failure = Object(Object(done).error).kind ?? done.status;
  const line =
    done.status === "success" ? JSON.stringify(done.value) : `could not open (${failure})`;
  (done.status === "success" ? stdout : stderr).write(`mail: ${line}\n`);
  exit(done.status === "success" ? 0 : 1);
  return app;
});
