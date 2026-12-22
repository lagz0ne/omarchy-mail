import { capsule, operation, resource, tag } from "@tinkered/core";
import type { Browser } from "playwright";
import { z } from "zod";

import { origin } from "./origin";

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

const engine = resource({
  label: "pages.engine",
  depends: { browsers },
  factory: ({ browsers }, { defer }) => {
    let running: Promise<Browser> | null = null;
    defer(async () => {
      await (await running?.catch(() => null))?.close();
    });
    return {
      get: () => {
        running ??= (async () => {
          const path = browsers.map((name) => Bun.which(name)).find(Boolean);
          if (!path) throw new Error("No Chromium-family browser to draw this message");
          const { chromium } = await import("playwright");
          const browser = await chromium.launch({
            executablePath: path,
            handleSIGINT: false,
            handleSIGTERM: false,
          });
          browser.on("disconnected", () => (running = null));

          return browser;
        })();
        running.catch(() => (running = null));
        return running;
      },
      kept: new Map<string, Promise<Page>>(),
    };
  },
});

const paint = operation({
  label: "pages.paint",
  input: z.object({ srcdoc: z.string(), width: z.number(), scale: z.number() }),
  depends: { engine, tile, tallest },
  run: async ({ engine, tile, tallest }, { input }): Promise<Page> => {
    const browser = await engine.get();
    const context = await browser.newContext({
      deviceScaleFactor: input.scale,
      javaScriptEnabled: false,
      viewport: { width: input.width, height: tile },
    });
    try {
      await context.route("**/*", (route) => {
        const url = new URL(route.request().url());
        const ours = url.origin === origin && /^\/api\/(img|att)(\/|$)/.test(url.pathname);
        return ours || url.protocol === "data:" ? route.continue() : route.abort();
      });
      const tab = await context.newPage();
      await tab
        .setContent(input.srcdoc, { waitUntil: "load", timeout: 6000 })
        .catch((error: Error) => {
          if (!error.message.includes("Timeout")) throw error;
        });
      const seen = await tab.evaluate(() => {
        const root = document.documentElement;
        const links = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")].flatMap((a) =>
          [
            ...a.getClientRects(),
            ...[...a.querySelectorAll("img")].flatMap((i) => [...i.getClientRects()]),
          ]
            .filter((r) => r.width > 2 && r.height > 2)
            .map((r) => ({
              href: a.href,
              text: (a.textContent ?? "").trim().slice(0, 200),
              x: r.x,
              y: r.y,
              w: r.width,
              h: r.height,
            })),
        );
        return {
          width: Math.max(root.scrollWidth, innerWidth),
          height: Math.ceil(
            Math.max(root.getBoundingClientRect().height, document.body.scrollHeight),
          ),
          links,
        };
      });
      const height = Math.min(tallest, Math.max(40, seen.height));
      await tab.setViewportSize({ width: seen.width, height });
      const tiles = [];
      for (let y = 0; y < height; y += tile) {
        const h = Math.min(tile, height - y);
        const png = await tab.screenshot({ clip: { x: 0, y, width: seen.width, height: h } });
        tiles.push({ y, h, src: `data:image/png;base64,${png.toString("base64")}` });
      }

      return {
        width: seen.width,
        height,
        cut: seen.height > tallest,
        tiles,
        links: seen.links.filter((l) => l.y < height),
      };
    } finally {
      await context.close();
    }
  },
});

export const drawPage = operation({
  label: "pages.draw",
  input: z.object({ id: z.string(), srcdoc: z.string(), width: z.number(), scale: z.number() }),
  depends: { engine, paint, keep },
  run: async ({ engine, paint, keep }, { input }) => {
    const { id, srcdoc, width, scale } = input;
    const key = `${id} ${width} ${scale} ${Bun.hash(srcdoc)}`;
    const known = engine.kept.get(key);
    if (known) return known;

    const page = paint.run({ input: { srcdoc, width, scale } });
    engine.kept.set(key, page);
    page.catch(() => engine.kept.delete(key));
    for (const old of [...engine.kept.keys()].slice(0, -keep)) engine.kept.delete(old);
    return page;
  },
});

export const pages = capsule({
  label: "pages",
  config: { browsers, tile, tallest, keep },
  exports: { drawPage },
});
