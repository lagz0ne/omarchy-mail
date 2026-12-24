import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { serve, ws } from "@tinkered/bun";
import { pages } from "@tinkered/bun/pages";
import { createScope } from "@tinkered/core";
import { z } from "zod/mini";

import { defineMain } from "~/base/main";
import { observeServerPanics } from "~/base/panics.server";
import { health } from "~/components/health";
import { routes } from "~/components/requests/index.server";
import { telemetry } from "~/components/telemetry/index.server";

import { launcher } from "@/app/launcher.server";
import { mail } from "@/mail";
import { embedder } from "@/mail/embed.server";
import { imapClient } from "@/mail/imap.server";
import { mailServer } from "@/mail/index.server";
import { keyring } from "@/mail/keyring.server";
import { mcpRoutes } from "@/mail/mcp.server";
import { net } from "@/mail/net.server";
import { notifier } from "@/mail/notify.server";
import { mailLoads, mailOps } from "@/mail/ops.server";
import { pusher } from "@/mail/push.server";
import { browsers, clipboard } from "@/mail/route.server";
import { mailRoutes } from "@/mail/routes.server";
import { smtp } from "@/mail/send.server";
import { store } from "@/mail/store.server";
import { runJob } from "@/mail/sync.server";
import { throttle } from "@/mail/throttle.server";
import { theme } from "@/theme";
import bundledThemes from "@/theme/bundled.json" with { type: "json" };
import { fontFileRoute, fontPreviewRoute, fontServer } from "@/theme/font.server";
import { themeLoads, themeOps, themeServer, themeSheetRoute } from "@/theme/theme.server";

const set = z.pipe(
  z.optional(z.string()),
  z.transform((v) => v || undefined),
);

const ms = z.pipe(
  set,
  z.transform((v) => (v === undefined ? undefined : Number(v))),
);

const mailEnv = z.pipe(
  z.pipe(
    z.pipe(
      z.object({
        PORT: set,
        HOME: set,
        USERPROFILE: set,
        PUBLIC_ORIGIN: set,
        XDG_DATA_HOME: set,
        XDG_STATE_HOME: set,
        MAIL_HOME: set,
        THEME_FILE: set,
        GOOGLE_CLIENT_ID: set,
        GOOGLE_CLIENT_SECRET: set,
        MICROSOFT_CLIENT_ID: set,
        MAIL_SYNC_MS: set,
        MAIL_QUICK_MS: ms,
        MAIL_SHELL: z.pipe(
          set,
          z.transform((by) => (by === undefined ? null : { by, pid: process.pid })),
        ),
      }),
      z.transform((e) => ({
        ...e,
        HOME: e.HOME ?? e.USERPROFILE ?? "/tmp",
        PORT: Number(e.PORT ?? "6245"),
      })),
    ),
    z.transform((e) => ({
      ...e,
      XDG_DATA_HOME: e.XDG_DATA_HOME ?? join(e.HOME, ".local/share"),
      XDG_STATE_HOME: e.XDG_STATE_HOME ?? join(e.HOME, ".local/state"),
    })),
  ),
  z.transform((e) => ({
    port: e.PORT,
    home: e.HOME,
    origin: e.PUBLIC_ORIGIN ?? `http://127.0.0.1:${e.PORT}`,
    dataDir: e.MAIL_HOME ?? join(e.XDG_DATA_HOME, "omarchy-mail"),
    colors: e.THEME_FILE ?? join(e.XDG_STATE_HOME, "omarchy/current/theme/colors.toml"),
    themeDirs: [join(e.HOME, ".config/omarchy/themes"), "/usr/share/omarchy/themes"],
    looknfeel: join(e.HOME, ".config/hypr/looknfeel.lua"),
    clients: {
      google:
        e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET
          ? { id: e.GOOGLE_CLIENT_ID, secret: e.GOOGLE_CLIENT_SECRET }
          : undefined,
      microsoft: e.MICROSOFT_CLIENT_ID ? { id: e.MICROSOFT_CLIENT_ID } : undefined,
    },
    syncEvery: e.MAIL_SYNC_MS === undefined ? undefined : Number(e.MAIL_SYNC_MS),
    quickEvery: e.MAIL_QUICK_MS,
    shell: e.MAIL_SHELL,
  })),
);

const url = z.pipe(
  set,
  z.transform((v) => (v === undefined ? undefined : new URL(v))),
);

const count = z.pipe(
  set,
  z.transform((v) => (v === undefined ? undefined : Number(v))),
);

const telemetryEnv = z.pipe(
  z.object({
    OTEL_SERVICE_NAME: set,
    VICTORIA_TRACES_URL: url,
    VICTORIA_LOGS_URL: url,
    LOG_LEVEL: count,
    SPAN_HISTORY: count,
  }),
  z.transform((e) => ({
    service: e.OTEL_SERVICE_NAME ?? "omarchy-mail",
    tracesUrl: e.VICTORIA_TRACES_URL,
    logsUrl: e.VICTORIA_LOGS_URL,
    level: e.LOG_LEVEL,
    history: e.SPAN_HISTORY,
  })),
);

export default defineMain(async ({ env, args, signal, stdout, stderr, exit }) => {
  if (args.some((arg) => arg !== "serve")) {
    stderr.write("Usage: omarchy-mail [serve]\n");
    exit(64);
    return { closed: Promise.resolve() };
  }

  const own = mailEnv.parse(env);
  const origin = own.origin;
  mkdirSync(own.dataDir, { recursive: true });

  const sends = { ...telemetryEnv.parse(env), console: stdout, origin };
  const { tracesUrl, logsUrl } = sends;
  const sink =
    env.NODE_ENV === "production" && tracesUrl && logsUrl
      ? telemetry.thread({
          ...sends,
          tracesUrl,
          logsUrl,
          worker: new URL("./telemetry-worker.js", import.meta.url),
        })
      : telemetry.server(sends);

  const socket = ws.server({
    path: "/rpc",
    services: [mail.board, mail.api, theme.board, theme.api],
    origin,
  });
  const table = routes({
    stop: signal,
    table: {
      "GET /api/health": health,
      "GET /api/theme.css": themeSheetRoute,
      "GET /api/font/file/{file}": fontFileRoute,
      "GET /api/font/preview/{name}": fontPreviewRoute,
      "POST /api/telemetry": sink.route,
      ...mailRoutes,
      ...mcpRoutes,
    },
  });

  const app = createScope({
    signal,
    capsules: [
      serve({
        port: own.port,
        hostname: "127.0.0.1",
        pages,
        paths: ["/", "/oauth/*", "/mcp"],
        websocket: socket,
        handlers: [table],
        development: env.NODE_ENV !== "production",
        stdout,
      }),
      sink,
      store({ file: join(own.dataDir, "mail.db") }),
      throttle({ work: runJob }),
      net(),
      keyring(),
      imapClient(),
      pusher({ on: own.syncEvery !== 0 }),
      embedder({
        worker: new URL(
          env.NODE_ENV === "production" ? "./embed-worker.js" : "./embed-worker.ts",
          import.meta.url,
        ),
        models: join(own.dataDir, "models"),
        ort: join(own.dataDir, "ort", "1.30.0"),
      }),
      smtp(),
      notifier(),
      browsers({ home: own.home, platform: process.platform }),
      clipboard({ platform: process.platform }),
      launcher({ origin, profileDir: join(own.dataDir, "window") }),
      mailServer({
        clients: own.clients,
        origin,
        signer: crypto.randomUUID(),
        syncEvery: own.syncEvery,
        quickEvery: own.quickEvery,
        shell: own.shell,
      }),
      mail.board({ serve: true, load: mailLoads }),
      mail.api({ implement: mailOps }),
      themeServer({
        bundled: bundledThemes,
        file: own.colors,
        dirs: own.themeDirs,
        looknfeel: own.looknfeel,
        choiceFile: join(own.dataDir, "theme"),
      }),
      fontServer({ dir: join(own.dataDir, "fonts"), choiceFile: join(own.dataDir, "font") }),
      theme.board({ serve: true, load: themeLoads }),
      theme.api({ implement: themeOps }),
      socket,
      table,
    ],
  });

  const live = await app.ready;
  live.onClose(observeServerPanics(exit.bind(null, 1), app.closed, stderr));
  return app;
});
