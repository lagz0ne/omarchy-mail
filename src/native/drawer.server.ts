import { tag } from "@tinkered/core";

import { origin } from "./origin";

export type Link = {
  readonly href: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

export type Code = Omit<Link, "href"> & { readonly before: string };

export type Tab = {
  readonly show: (html: string) => Promise<void>;
  readonly loaded: (ms: number) => Promise<void>;
  readonly resize: (width: number, height: number, scale: number) => Promise<void>;
  readonly measure: () => Promise<{
    readonly images: number;
    readonly width: number;
    readonly height: number;
    readonly links: readonly Link[];
    readonly codes: readonly Code[];
  }>;
  readonly shoot: (y: number, width: number, height: number) => Promise<string>;
};

export type Drawer = {
  readonly tab: () => Promise<Tab>;
  readonly onGone: (then: () => void) => void;
  readonly close: () => Promise<void>;
};

export const openDrawer = tag<(names: readonly string[]) => Promise<Drawer>>({
  label: "pages.openDrawer",
  default: async (names) => {
    const path = names.map((name) => Bun.which(name)).find(Boolean);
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

    return {
      onGone: (then) => void browser.on("disconnected", then),
      close: () => browser.close(),
      tab: async () => {
        const page = await context.newPage();
        const wire = await context.newCDPSession(page);
        return {
          show: (html) => page.setContent(html, { waitUntil: "commit" }),
          loaded: (ms) => page.waitForLoadState("load", { timeout: ms }).catch(() => undefined),
          resize: async (width, height, scale) => {
            const size = { width, height, deviceScaleFactor: scale, mobile: false };
            await wire.send("Emulation.setDeviceMetricsOverride", size);
          },
          measure: () =>
            page.evaluate(() => {
              const root = document.documentElement;
              const links = [...document.querySelectorAll<HTMLAnchorElement>("a[href]")];
              const tall = Math.max(
                root.getBoundingClientRect().height,
                document.body.scrollHeight,
              );

              const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
              const codes = [];
              let before = "";
              while (walk.nextNode() && codes.length < 80) {
                const node = walk.currentNode;
                const text = node.textContent ?? "";
                for (const m of text.matchAll(/(?=[\w-]*\d)[A-Za-z0-9][\w-]{3,11}/g)) {
                  const range = document.createRange();
                  range.setStart(node, m.index);
                  range.setEnd(node, m.index + m[0].length);

                  const r = range.getBoundingClientRect();
                  const lead = (before + text.slice(0, m.index)).slice(-160);

                  if (r.width > 2) {
                    codes.push({
                      text: m[0],
                      before: lead,
                      x: r.x,
                      y: r.y,
                      w: r.width,
                      h: r.height,
                    });
                  }
                }
                before = `${before}${text} `.slice(-160);
              }
              return {
                codes,
                images: document.images.length,
                width: Math.max(root.scrollWidth, innerWidth),
                height: Math.ceil(tall),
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
          shoot: async (y, width, height) => {
            const { data } = await wire.send("Page.captureScreenshot", {
              format: "png",
              optimizeForSpeed: true,
              clip: { x: 0, y, width, height, scale: 1 },
            });
            return data;
          },
        };
      },
    };
  },
});
