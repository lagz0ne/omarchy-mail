import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join, relative } from "node:path";

import { serve, ws } from "@tinkered/bun";
import { createScope } from "@tinkered/core";

import { routes } from "~/components/requests/index.server";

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

import { demoHttp, demoImap, demoState } from "./world";

const port = Number(process.env.DEMO_PORT ?? "6399");
const origin = `http://127.0.0.1:${port}`;
const home = process.env.HOME ?? "/tmp";
const dataDir = process.env.DEMO_HOME ?? "/tmp/omarchy-mail-demo";

const colors =
  process.env.DEMO_THEME ?? join(home, ".local/state/omarchy/current/theme/colors.toml");

const client = join(import.meta.dir, "..", "dist", "client");

rmSync(dataDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );

const pages: Record<string, Response> = Object.fromEntries(
  files(client).map((f) => [`/${relative(client, f)}`, new Response(Bun.file(f))]),
);

pages["/*"] = new Response(Bun.file(join(client, "index.html")));

const kept = new Map<string, string>();
const state = demoState();
const stop = new AbortController();

const socket = ws.server({
  path: "/rpc",
  services: [mail.board, mail.api, theme.board, theme.api],
  origin,
});

const table = routes({
  stop: stop.signal,
  table: {
    "GET /api/theme.css": themeSheetRoute,
    "GET /api/font/file/{file}": fontFileRoute,
    "GET /api/font/preview/{name}": fontPreviewRoute,
    ...mailRoutes,
    ...mcpRoutes,
  },
});

const app = await createScope({
  capsules: [
    serve({
      port,
      hostname: "127.0.0.1",
      pages,
      paths: ["/", "/oauth/*", "/mcp"],
      websocket: socket,
      handlers: [table],
      development: false,
      stdout: process.stdout,
    }),
    store({ file: join(dataDir, "mail.db") }),
    throttle({ work: runJob }),
    net({ fetch: demoHttp(state) }),
    keyring({
      store: {
        get: async ({ name }) => kept.get(name) ?? null,
        set: async ({ name, value }) => void kept.set(name, value),
        delete: async ({ name }) => kept.delete(name),
      },
    }),
    imapClient({ open: demoImap(state) }),
    pusher({ on: false }),
    embedder(),
    smtp({ send: async () => "250 2.0.0 OK" }),
    notifier({ send: async () => undefined }),
    browsers({
      home: "/nowhere",
      which: () => false,
      read: async () => null,
      spawn: () => undefined,
    }),
    clipboard({ copy: async () => true }),
    launcher({
      origin,
      profileDir: join(dataDir, "window"),
      run: async () => ({ code: 1, out: "" }),
      spawn: () => undefined,
    }),
    mailServer({
      clients: { google: { id: "demo", secret: "demo" }, microsoft: { id: "demo" } },
      origin,
      signer: crypto.randomUUID(),
      syncEvery: 60_000,
    }),
    mail.board({ serve: true, load: mailLoads }),
    mail.api({ implement: mailOps }),
    themeServer({
      bundled: bundledThemes,
      file: colors,
      dirs: [join(home, ".config/omarchy/themes"), "/usr/share/omarchy/themes"],
      looknfeel: join(home, ".config/hypr/looknfeel.lua"),
      choiceFile: join(dataDir, "theme"),
    }),
    fontServer({ dir: join(dataDir, "fonts"), choiceFile: join(dataDir, "font") }),
    theme.board({ serve: true, load: themeLoads }),
    theme.api({ implement: themeOps }),
    socket,
    table,
  ],
}).ready;

const fetchRoute = app.resolve(routes).fetch;

const signIn = async (provider: "google" | "microsoft") => {
  const start = await fetchRoute(new Request(`${origin}/oauth/start/${provider}`), app);
  const at = new URL(start?.headers.get("location") ?? origin).searchParams.get("state");
  const path = provider === "google" ? "/oauth/callback" : "/";
  await fetchRoute(new Request(`${origin}${path}?code=demo&state=${at}`), app);
};

await signIn("google");

await signIn("microsoft");

process.stdout.write(`demo: ${origin}\n`);

const quit = async () => {
  stop.abort();
  await app.close();
  process.exit(0);
};

process.on("SIGINT", () => void quit());

process.on("SIGTERM", () => void quit());
