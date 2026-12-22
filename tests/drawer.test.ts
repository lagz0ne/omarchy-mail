import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";

import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { afterAll, afterEach, expect, test } from "vite-plus/test";

import { type Drawer, startDrawer } from "@/native/drawer.server";
import { host } from "@/native/host";

const closers: Array<() => unknown> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

const held: { drawer: Promise<Drawer> | null } = { drawer: null };

const profiles = () =>
  readdirSync(tmpdir()).filter((name) => /^omarchy-mail-drawer-|\.bun-chrome$/.test(name));

const before = profiles();

afterAll(async () => {
  await (await held.drawer)?.close();
  await scope.close();
  expect(profiles().filter((name) => !before.includes(name))).toEqual([]);
});

const scope = await createScope({
  capsules: [exits({ file: process.env.TINKER_EXITS })],
}).ready;

const { browsers, engine } = scope.resolve(host);

const can = engine === "webkit" || browsers.some((name) => Bun.which(name));

const dot =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const sizeOf = (shot: string) => {
  const bytes = Buffer.from(shot, "base64");
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
};

const broken = Bun.which("false") ?? "no-such-browser";

const setup = async () => {
  const hits: string[] = [];
  const port = 20_000 + (process.pid % 20_000);

  const server = Bun.serve({
    port,
    hostname: "127.0.0.1",
    fetch: (request) => {
      hits.push(new URL(request.url).pathname);
      return new Response(Buffer.from(dot, "base64"), { headers: { "content-type": "image/png" } });
    },
  });
  closers.push(() => server.stop(true));

  const origin = `http://127.0.0.1:${port}`;
  held.drawer ??= scope.run(startDrawer, {
    input: { browsers: [broken, ...browsers], engine, origin },
  });
  return { hits, origin, tab: await (await held.drawer).tab() };
};

test.skipIf(!can)(
  "hostile mail runs nothing, reaches nothing, and stays put",
  async () => {
    const { hits, origin, tab } = await setup();
    await tab.show(`<!doctype html><head>
    <meta http-equiv="refresh" content="0;url=${origin}/refresh">
    <link rel="stylesheet" href="${origin}/sheet"><link rel="preload" as="image" href="${origin}/preload">
    <style>@import "${origin}/import"; body{background:url(${origin}/background)} @font-face{font-family:x;src:url(${origin}/font)} p{font-family:x}</style>
    </head><body><p id="t">Safe</p>
    <script>document.getElementById("t").textContent="RAN 12345"; fetch("${origin}/fetch")</script>
    <img src="${origin}/tracker"><img src="${origin}/api/other"><img src="x" onerror="document.body.append('RAN 67890')">
    <svg onload="document.body.append('RAN 24680')"><image href="${origin}/svg"/></svg>
    <video src="${origin}/video" poster="${origin}/poster"></video><iframe src="${origin}/frame"></iframe>
    <object data="${origin}/object"></object><embed src="${origin}/embed">
    <form action="${origin}/form"><input autofocus></form>
    ${`<img src="${origin}/api/img?u=1">`.repeat(12)}<img src="${origin}/api/img?u=2"><img src="${origin}/api/img?u=3"><a href="https://a.dev/">Your code 482913</a></body>`);
    await tab.resize(600, 400, 1);
    await tab.loaded(3_000);
    await Bun.sleep(600);

    const seen = await tab.measure();
    expect([...new Set(hits)]).toEqual(["/api/img"]);
    expect(hits.length).toBeGreaterThanOrEqual(3);
    expect(seen.codes.map((code) => code.text)).toEqual(["482913"]);
    expect(seen.links[0]).toMatchObject({ href: "https://a.dev/" });
  },
  60_000,
);

test.skipIf(!can)(
  "a tall mail is measured, and each piece shows its own part",
  async () => {
    const { tab } = await setup();
    await tab.show(
      `<!doctype html><body style="margin:0"><div style="height:500px;background:#f00"></div><div style="height:700px;background:#00f"><a href="https://b.dev/">b</a></div></body>`,
    );
    await tab.resize(400, 300, 2);
    const seen = await tab.measure();
    expect(seen).toMatchObject({ width: 400, height: 1_200, images: 0 });
    expect(seen.links[0]?.y).toBeGreaterThanOrEqual(500);

    await tab.resize(400, 1_200, 2);
    const [red, blue, last] = [
      await tab.shoot(0, 400, 500),
      await tab.shoot(600, 400, 500),
      await tab.shoot(1_100, 400, 100),
    ];
    expect(red).not.toBe(blue);
    const [wide = 0, tall = 0] = sizeOf(red);
    expect(tall / wide).toBeCloseTo(500 / 400, 2);
    expect(wide).toBeGreaterThanOrEqual(800);
    expect(sizeOf(last)[1]).toBe(tall / 5);

    await tab.show("<!doctype html><body>Next</body>");
    await tab.resize(300, 100, 1);
    expect(await tab.measure()).toMatchObject({ width: 300, links: [] });
  },
  60_000,
);
