import { capsule, data, operation, resource, tag } from "@tinkered/core";
import type { BrowserContext, CDPSession, Page as Tabbed } from "playwright";
import { z } from "zod";

import { mailApi } from "@/mail/contract";

import { origin } from "./origin";
import { order, shown } from "./place";
import { scale } from "./scale";

export type Link = {
  readonly href: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

export type Page = {
  readonly width: number;
  readonly height: number;
  readonly cut: boolean;
  readonly tiles: readonly { readonly src: string; readonly y: number; readonly h: number }[];
  readonly links: readonly Link[];
};

const browsers = tag<readonly string[]>({
  label: "pages.browsers",
  default: [
    "chromium",
    "google-chrome-stable",
    "microsoft-edge-stable",
    "brave",
    "google-chrome",
    "chromium-browser",
  ],
});

const tile = tag<number>({ label: "pages.tile", default: 800 });

const tallest = tag<number>({ label: "pages.tallest", default: 12_000 });

const keep = tag<number>({ label: "pages.keep", default: 30 });

const slowest = tag<number>({ label: "pages.slowest", default: 6000 });

export const drawn = data<Readonly<Record<string, Page>>>({ label: "pages.drawn", initial: {} });

export const room = data<number>({ label: "pages.room", initial: 0 });

type Tab = { readonly page: Tabbed; readonly wire: CDPSession };

const launch = operation({
  label: "pages.launch",
  depends: { browsers },
  run: async ({ browsers }) => {
    const path = browsers.map((name) => Bun.which(name)).find(Boolean);
    if (!path) throw new Error("No Chromium-family browser to draw this message");

    const { chromium } = await import("playwright");
    const browser = await chromium.launch({
      executablePath: path,
      handleSIGINT: false,
      handleSIGTERM: false,
    });
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: null });
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      const ours = url.origin === origin && /^\/api\/(img|att)(\/|$)/.test(url.pathname);
      return ours || url.protocol === "data:" ? route.continue() : route.abort();
    });
    return context;
  },
});

const engine = resource({
  label: "pages.engine",
  depends: { launch },
  factory: ({ launch }, { defer }) => {
    const free: Tab[] = [];
    const held: { running: Promise<BrowserContext> | null } = { running: null };
    defer(async () => {
      await (await held.running?.catch(() => null))?.browser()?.close();
    });

    return {
      busy: new Map<string, Promise<void>>(),
      take: async (): Promise<Tab> => {
        const ready = free.pop();
        if (ready) return ready;

        held.running ??= launch.run().then((context) => {
          context.browser()?.on("disconnected", () => {
            held.running = null;
            free.length = 0;
          });
          return context;
        });
        held.running.catch(() => (held.running = null));
        const page = await (await held.running).newPage();
        return { page, wire: await page.context().newCDPSession(page) };
      },
      give: (tab: Tab) => void free.push(tab),
    };
  },
});

const resize = operation({
  label: "pages.resize",
  input: z.object({
    tab: z.custom<Tab>(),
    width: z.number(),
    height: z.number(),
    scale: z.number(),
  }),
  run: async (_, { input }) => {
    const { tab, width, height, scale } = input;
    await tab.wire.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: scale,
      mobile: false,
    });
  },
});

const measure = operation({
  label: "pages.measure",
  input: z.custom<Tab>(),
  run: (_, { input }) =>
    input.page.evaluate(() => {
      const root = document.documentElement;
      const links = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")];
      return {
        images: document.images.length,
        width: Math.max(root.scrollWidth, innerWidth),
        height: Math.ceil(
          Math.max(root.getBoundingClientRect().height, document.body.scrollHeight),
        ),
        links: links.flatMap((a) =>
          [a, ...a.querySelectorAll("img")]
            .flatMap((one) => [...one.getClientRects()])
            .filter((r) => r.width > 2 && r.height > 2)
            .map((r) => ({
              href: a.href,
              text: (a.textContent ?? "").trim().slice(0, 200),
              x: r.x,
              y: r.y,
              w: r.width,
              h: r.height,
            })),
        ),
      };
    }),
});

const drawInput = z.object({
  key: z.string(),
  srcdoc: z.string(),
  width: z.number(),
  scale: z.number(),
});

const put = operation({
  label: "pages.put",
  input: z.object({ key: z.string(), page: z.custom<Page>() }),
  depends: { drawn: drawn.atScope.controller, keep },
  run: ({ drawn, keep }, { input }) => {
    const { [input.key]: _, ...rest } = drawn.get();
    drawn.set(
      Object.fromEntries([...Object.entries(rest).slice(1 - keep), [input.key, input.page]]),
    );
  },
});

const capture = operation({
  label: "pages.capture",
  input: z.object({ key: z.string(), scale: z.number(), width: z.number(), tab: z.custom<Tab>() }),
  depends: { put, tile, tallest, resize, measure },
  run: async ({ put, tile, tallest, resize, measure }, { input }) => {
    const { key, scale, tab } = input;
    await resize.run({ input: { tab, scale, width: input.width, height: tile } });
    const seen = await measure.run({ input: tab });
    const { width } = seen;
    const height = Math.min(tallest, Math.max(40, seen.height));
    await resize.run({ input: { tab, scale, width, height } });

    const page = {
      width,
      height,
      cut: seen.height > tallest,
      links: seen.links.filter((l) => l.y < height),
    };
    const tiles: Page["tiles"][number][] = [];
    for (let y = 0; y < height; y += tile) {
      const h = Math.min(tile, height - y);
      const { data } = await tab.wire.send("Page.captureScreenshot", {
        format: "png",
        optimizeForSpeed: true,
        clip: { x: 0, y, width, height: h, scale: 1 },
      });
      tiles.push({ y, h, src: `data:image/png;base64,${data}` });
      if (y === 0) put.run({ input: { key, page: { ...page, tiles: [...tiles] } } });
    }
    if (tiles.length > 1) put.run({ input: { key, page: { ...page, tiles } } });

    return seen.images;
  },
});

const paint = operation({
  label: "pages.paint",
  input: drawInput,
  depends: { engine, capture, slowest },
  run: async ({ engine, capture, slowest }, { input }) => {
    const { key, srcdoc, width, scale } = input;
    const tab = await engine.take();
    try {
      await tab.page.setContent(srcdoc, { waitUntil: "commit" });
      const images = await capture.run({ input: { key, scale, width, tab } });
      if (images === 0) return "plain" as const;

      await tab.page
        .waitForLoadState("load", { timeout: slowest })
        .catch((error: Error) => void error);
      await capture.run({ input: { key, scale, width, tab } });
      return "pictures" as const;
    } finally {
      engine.give(tab);
    }
  },
});

const pageKey = operation({
  label: "pages.key",
  input: z.object({ id: z.string(), srcdoc: z.string(), width: z.number(), scale: z.number() }),
  run: (_, { input }) =>
    `${input.id} ${input.width} ${input.scale} ${Bun.hash(input.srcdoc).toString(36)}`,
});

const drawPage = operation({
  label: "pages.draw",
  input: drawInput,
  depends: { engine, paint, drawn: drawn.atScope.controller },
  run: async ({ engine, paint, drawn }, { input }) => {
    const { key } = input;
    const busy = engine.busy.get(key);
    if (busy) {
      await busy;
      return "joined" as const;
    }
    if (drawn.get()[key]) return "kept" as const;

    const work = paint.run({ input }).then(() => undefined);
    engine.busy.set(key, work);
    await work.finally(() => engine.busy.delete(key));
    return "drawn" as const;
  },
});

const failed = data<string>({ label: "pages.failed", initial: "" });

const drawAhead = operation({
  label: "pages.ahead",
  input: z.object({ id: z.string() }),
  depends: { order, room, scale, brief: mailApi["mail.brief"], pageKey, drawPage },
  run: async ({ order, room, scale, brief, pageKey, drawPage }, { input }) => {
    const at = order.indexOf(input.id);
    const near = at < 0 ? [] : [order[at + 1], order[at - 1]];
    for (const id of near) {
      const out = id ? await brief.run({ input: { id } }).catch(() => null) : null;
      if (out?.kind !== "brief") continue;

      const { srcdoc } = out;
      const key = pageKey.run({ input: { id: out.id, srcdoc, width: room, scale } });
      await drawPage.run({ input: { key, srcdoc, width: room, scale } });
    }
  },
});

const drawShown = operation({
  label: "pages.drawShown",
  input: z.object({ id: z.string(), srcdoc: z.string(), width: z.number(), scale: z.number() }),
  depends: {
    failed: failed.atScope.controller,
    shown: shown.atScope.controller,
    pageKey,
    drawPage,
    drawAhead,
  },
  run: async ({ failed, shown, pageKey, drawPage, drawAhead }, { input }) => {
    const { id, srcdoc, width, scale } = input;
    const key = pageKey.run({ input });
    failed.set("");
    const done = await drawPage.run({ input: { key, srcdoc, width, scale } }).catch(() => null);
    if (shown.get().id !== id) return "moved" as const;
    if (!done) failed.set(key);

    await drawAhead.run({ input: { id } });
    return done ?? ("failed" as const);
  },
});

export const shownPage = resource({
  label: "pages.shown",
  config: {},
  depends: () => ({ shown, room, scale, drawn, failed, pageKey }),
  factory: ({ shown, room, scale, drawn, failed, pageKey }) => {
    const { message } = shown;
    if (!message) return { page: undefined, fault: "" };

    const { id, srcdoc } = message;
    const key = pageKey.run({ input: { id, srcdoc, width: room, scale } });
    return {
      page: drawn[key],
      fault: failed === key ? "This mail could not be drawn" : "",
    };
  },
});

const ready = operation({
  label: "pages.ready",
  depends: { engine },
  run: async ({ engine }) => engine.give(await engine.take()),
});

export const pages = capsule({
  label: "pages",
  config: { browsers, tile, tallest, keep, slowest },
  exports: { drawn, room },
  hooks: {
    async start({ next, run, load, closing }) {
      await next();
      void run(
        ready,
        {},
        { role: "worker", explain: "Opens the drawing browser before the first mail" },
      ).catch(() => undefined);

      const why = { role: "state", explain: "The mail on screen, to draw it" } as const;
      const now = { shown: load(shown, why), room: load(room, why), scale: load(scale, why) };
      let last = "";
      const draw = () => {
        const { message } = now.shown.get();
        const width = now.room.get();
        if (!message || !width) return;

        const { id, srcdoc } = message;
        const input = { id, srcdoc, width, scale: now.scale.get() };
        const mark = `${id} ${width} ${input.scale} ${message.srcdoc.length}`;
        if (mark === last) return;

        last = mark;
        void run(drawShown, { input }, { role: "worker", explain: "Draws the open mail" }).catch(
          () => undefined,
        );
      };
      for (const cell of [now.shown, now.room, now.scale]) {
        closing.addEventListener("abort", cell.watch(draw));
      }

      draw();
    },
  },
});
