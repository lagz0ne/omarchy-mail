import { capsule, data, operation, resource, tag } from "@tinkered/core";
import type { BrowserContext, CDPSession, Page as Tabbed } from "playwright";
import { z } from "zod";

import { mailApi } from "@/mail/contract";

import { origin } from "./origin";
import { order } from "./place";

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

const engine = resource({
  label: "pages.engine",
  depends: { browsers },
  factory: ({ browsers }, { defer }) => {
    const free: Tab[] = [];
    const held: { running: Promise<BrowserContext> | null } = { running: null };
    const launch = async () => {
      const path = browsers.map((name) => Bun.which(name)).find(Boolean);
      if (!path) throw new Error("No Chromium-family browser to draw this message");

      const { chromium } = await import("playwright");
      const browser = await chromium.launch({
        executablePath: path,
        handleSIGINT: false,
        handleSIGTERM: false,
      });
      browser.on("disconnected", () => {
        held.running = null;
        free.length = 0;
      });
      const context = await browser.newContext({ javaScriptEnabled: false, viewport: null });
      await context.route("**/*", (route) => {
        const url = new URL(route.request().url());
        const ours = url.origin === origin && /^\/api\/(img|att)(\/|$)/.test(url.pathname);
        return ours || url.protocol === "data:" ? route.continue() : route.abort();
      });
      return context;
    };
    const context = () => {
      held.running ??= launch();
      held.running.catch(() => (held.running = null));
      return held.running;
    };
    defer(async () => {
      await (await held.running?.catch(() => null))?.browser()?.close();
    });

    return {
      busy: new Map<string, Promise<void>>(),
      take: async (): Promise<Tab> => {
        const ready = free.pop();
        if (ready) return ready;
        const page = await (await context()).newPage();
        return { page, wire: await page.context().newCDPSession(page) };
      },
      give: (tab: Tab) => void free.push(tab),
    };
  },
});

const measure = () => {
  const root = document.documentElement;
  const boxes = (a: HTMLAnchorElement) => [
    ...a.getClientRects(),
    ...[...a.querySelectorAll("img")].flatMap((i) => [...i.getClientRects()]),
  ];
  return {
    images: document.images.length,
    width: Math.max(root.scrollWidth, innerWidth),
    height: Math.ceil(Math.max(root.getBoundingClientRect().height, document.body.scrollHeight)),
    links: [...document.querySelectorAll<HTMLAnchorElement>("a[href]")].flatMap((a) =>
      boxes(a)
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
};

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
  depends: { put, tile, tallest },
  run: async ({ put, tile, tallest }, { input }) => {
    const { key, scale, tab } = input;
    const size = (width: number, height: number) =>
      tab.wire.send("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: scale,
        mobile: false,
      });
    await size(input.width, tile);
    const seen = await tab.page.evaluate(measure);
    const { width } = seen;
    const height = Math.min(tallest, Math.max(40, seen.height));
    await size(width, height);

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

export const pageKey = (id: string, srcdoc: string, width: number, scale: number) =>
  `${id} ${width} ${scale} ${Bun.hash(srcdoc)}`;

export const drawPage = operation({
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

export const drawAhead = operation({
  label: "pages.ahead",
  input: z.object({ id: z.string(), scale: z.number() }),
  depends: { order, room, brief: mailApi["mail.brief"], drawPage },
  run: async ({ order, room, brief, drawPage }, { input }) => {
    const at = order.indexOf(input.id);
    const near = at < 0 ? [] : [order[at + 1], order[at - 1]];
    for (const id of near) {
      const out = id ? await brief.run({ input: { id } }).catch(() => null) : null;
      if (out?.kind !== "brief") continue;
      const { srcdoc } = out;
      const key = pageKey(out.id, srcdoc, room, input.scale);
      await drawPage.run({ input: { key, srcdoc, width: room, scale: input.scale } });
    }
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
  exports: { drawPage, drawAhead, drawn, room },
  hooks: {
    async start({ next, run }) {
      await next();
      void run(
        ready,
        {},
        { role: "worker", explain: "Opens the drawing browser before the first mail" },
      ).catch(() => undefined);
    },
  },
});
