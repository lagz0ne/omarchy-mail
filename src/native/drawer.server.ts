import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { operation, tag } from "@tinkered/core";
import { z } from "zod/mini";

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
  readonly drop: () => void;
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
  readonly close: () => Promise<void>;
};

type Seen = Awaited<ReturnType<Tab["measure"]>>;

type Spot = {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly y: number;
};

const framed = tag<(at: { html: string; csp: string }) => void>({
  label: "drawer.framed",
  default: ({ html, csp }) => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
    document.body.style.margin = "0";
    document.body.style.overflow = "hidden";

    const rule = document.createElement("meta");
    rule.httpEquiv = "Content-Security-Policy";
    rule.content = csp;
    document.head.append(rule);

    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-same-origin");
    frame.style.cssText = "border:0;position:absolute;left:0;top:0;transform-origin:0 0";
    frame.srcdoc = html;
    document.body.append(frame);
  },
});

const placed = tag<(at: Spot) => void>({
  label: "drawer.placed",
  default: (at) => {
    const frame = document.querySelector("iframe");
    if (!frame) return;

    const zoom = at.scale / devicePixelRatio;
    frame.style.width = `${at.width}px`;
    frame.style.height = `${at.height}px`;
    frame.style.transform = `scale(${zoom})`;
    frame.style.top = `${-at.y * zoom}px`;
  },
});

const stage = tag<() => "parsing" | "parsed" | "loaded">({
  label: "drawer.stage",
  default: () => {
    const page = document.querySelector("iframe")?.contentDocument;
    if (!page || page.URL !== "about:srcdoc" || page.readyState === "loading") return "parsing";

    return [...page.images].every((image) => image.complete) ? "loaded" : "parsed";
  },
});

const codes = tag<() => Seen["codes"]>({
  label: "drawer.codes",
  default: () => {
    const page = document.querySelector("iframe")?.contentDocument;
    if (!page) throw new Error("The mail left its frame");

    const walk = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT);
    const codes = [];
    let before = "";
    while (walk.nextNode() && codes.length < 80) {
      const node = walk.currentNode;
      const text = node.textContent ?? "";
      for (const m of text.matchAll(/(?=[\w-]*\d)[A-Za-z0-9][\w-]{3,11}/g)) {
        const range = page.createRange();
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
    return codes;
  },
});

const measure = tag<() => Omit<Seen, "codes">>({
  label: "drawer.measure",
  default: () => {
    const frame = document.querySelector("iframe");
    const page = frame?.contentDocument;
    const inner = frame?.contentWindow;
    if (!page || !inner) throw new Error("The mail left its frame");

    const root = page.documentElement;
    const links = [...page.querySelectorAll<HTMLAnchorElement>("a[href]")];
    const tall = Math.max(root.getBoundingClientRect().height, page.body.scrollHeight);

    return {
      images: page.images.length,
      width: Math.max(root.scrollWidth, inner.innerWidth),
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
  },
});

const chromeFlags = tag<readonly string[]>({
  label: "drawer.chromeFlags",
  default: [
    "--hide-scrollbars",
    "--mute-audio",
    "--no-proxy-server",
    "--disable-features=LocalNetworkAccessChecks",
    "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
  ],
});

const tryChrome = operation({
  label: "drawer.tryChrome",
  input: z.object({ path: z.string(), profile: z.string() }),
  depends: { chromeFlags },
  run: async ({ chromeFlags }, { input: { path, profile } }) => {
    const argv = [...chromeFlags];
    const view = new Bun.WebView({
      width: 800,
      height: 800,
      backend: { type: "chrome", path, argv },
      dataStore: { directory: profile },
    });
    await view.navigate("about:blank");
    await view.cdp("Emulation.setScriptExecutionDisabled", { value: true });
    return view;
  },
});

const pause = tag<number>({ label: "drawer.pause", default: 400 });

const openView = operation({
  label: "drawer.view",
  input: z.object({
    browsers: z.array(z.string()),
    engine: z.enum(["chrome", "webkit"]),
    profile: z.string(),
  }),
  depends: { tryChrome, pause },
  run: async ({ tryChrome, pause }, { input: { browsers, engine, profile }, clock }) => {
    if (engine === "webkit") {
      const view = new Bun.WebView({ width: 800, height: 800, backend: "webkit" });
      await view.navigate("about:blank");
      return view;
    }

    const faults: string[] = [];
    const paths = new Set(browsers.flatMap((name) => Bun.which(name) ?? []));
    for (const path of paths) {
      const view = await tryChrome.run({ input: { path, profile } }).catch((error: unknown) => {
        faults.push(`${path}: ${String(error)}`);
        return null;
      });
      if (view) return view;

      await clock.sleep(pause);
    }
    throw new Error(faults.join("; ") || "No Chromium-family browser to draw this message");
  },
});

const box = { x: z.number(), y: z.number(), w: z.number(), h: z.number(), text: z.string() };

const found = z.array(z.object({ ...box, before: z.string() }));

const sizes = z.object({
  images: z.number(),
  width: z.number(),
  height: z.number(),
  links: z.array(z.object({ ...box, href: z.string() })),
});

const viewed = z.instanceof(Bun.WebView);

const within = operation({
  label: "drawer.within",
  input: z.object({
    view: viewed,
    fn: z.custom<(at: never) => unknown>(),
    at: z.optional(z.unknown()),
  }),
  run: (_, { input: { view, fn, at } }) =>
    view.evaluate(`(${fn.toString()})(${JSON.stringify(at) ?? ""})`),
});

const reach = operation({
  label: "drawer.reach",
  input: z.object({ view: viewed, ready: z.instanceof(RegExp), ms: z.number() }),
  depends: { stage },
  run: async ({ stage }, { input: { view, ready, ms }, clock }) => {
    const until = clock.currentTimeMillis() + ms;
    while (clock.currentTimeMillis() < until) {
      const now = z.string().parse(await view.evaluate(`(${stage.toString()})()`));
      if (now !== "parsing" && ready.test(now)) return true;
      await clock.sleep(8);
    }
    return false;
  },
});

const shoot = operation({
  label: "drawer.shoot",
  input: z.object({
    view: viewed,
    engine: z.enum(["chrome", "webkit"]),
    width: z.number(),
    height: z.number(),
    spot: z.custom<Spot>(),
  }),
  depends: { placed, within },
  run: async ({ placed, within }, { input: { view, engine, width, height, spot } }) => {
    const place = { input: { view, fn: placed, at: spot } };
    if (engine === "chrome") {
      const metrics = { width, height, deviceScaleFactor: spot.scale, mobile: false };

      await view.cdp("Emulation.setDeviceMetricsOverride", metrics);
      await within.run(place);

      const as = { format: "png", optimizeForSpeed: true };
      const shot = await view.cdp<{ data: string }>("Page.captureScreenshot", as);
      return shot.data;
    }

    const zoom = spot.scale / z.number().parse(await view.evaluate("devicePixelRatio"));
    await view.resize(Math.round(width * zoom), Math.round(height * zoom));
    await within.run(place);
    return view.screenshot({ encoding: "base64" });
  },
});

export const openDrawer = tag<(() => Promise<Drawer>) | null>({
  label: "pages.openDrawer",
  default: null,
});

export const startDrawer = operation({
  label: "drawer.open",
  input: z.object({
    browsers: z.array(z.string()),
    engine: z.enum(["chrome", "webkit"]),
    origin: z.string(),
  }),
  depends: { openView, framed, placed, codes, measure, within, reach, shoot },
  run: async (
    { openView, framed, placed, codes, measure, within, reach, shoot },
    { input: plan },
  ): Promise<Drawer> => {
    const { origin, engine } = plan;
    const profile = await mkdtemp(join(tmpdir(), "omarchy-mail-drawer-"));
    const input = { ...plan, profile };
    const allowed = ["img", "att"].flatMap((at) => [`${origin}/api/${at}`, `${origin}/api/${at}/`]);
    const csp = `default-src 'none'; img-src data: ${allowed.join(" ")}; style-src 'unsafe-inline'; font-src data:`;
    const spare = [await openView.run({ input })];

    return {
      close: async () => {
        Bun.WebView.closeAll();
        for (let n = 0; n < 20 && existsSync(profile); n++) {
          await rm(profile, { recursive: true, force: true }).catch(() => undefined);
          await Bun.sleep(100);
        }
      },
      tab: async () => {
        const view = spare.pop() ?? (await openView.run({ input }));
        const at = { width: 800, height: 800, scale: 1 };

        return {
          drop: () => view.close(),
          show: async (html) => {
            await within.run({ input: { view, fn: framed, at: { html, csp } } });
            const parsed = await reach.run({ input: { view, ready: /./, ms: 10_000 } });
            if (!parsed) throw new Error("The mail never parsed");
          },
          loaded: async (ms) => void (await reach.run({ input: { view, ready: /loaded/, ms } })),
          resize: async (width, height, scale) => {
            Object.assign(at, { width, height, scale });
            await within.run({ input: { view, fn: placed, at: { ...at, y: 0 } } });
          },
          measure: async () => ({
            ...sizes.parse(await within.run({ input: { view, fn: measure } })),
            codes: found.parse(await within.run({ input: { view, fn: codes } })),
          }),
          shoot: (y, width, height) =>
            shoot.run({ input: { view, engine, width, height, spot: { ...at, y } } }),
        };
      },
    };
  },
});
