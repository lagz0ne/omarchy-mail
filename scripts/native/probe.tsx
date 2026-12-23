/** @jsxImportSource @gpuix/react */
import { deflateSync } from "node:zlib";

import { createRenderer, GpuixRenderer, render, startFrameLoop } from "@gpuix/react";
import { createScope, data } from "@tinkered/core";
import { ScopeProvider, useData } from "@tinkered/react";
import type { ReactNode } from "react";

import icons from "@/native/icons.json";

// Which kind of change makes a slow frame? Each case changes one thing at a time.
const turn = data<{ readonly name: string; readonly n: number }>({
  label: "probe.turn",
  initial: { name: "colour", n: 0 },
});

const crcs = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

const chunk = (kind: string, body: Uint8Array) => {
  const bytes = Buffer.concat([Buffer.from(kind), body]);

  let crc = 0xffffffff;
  for (const b of bytes) crc = (crcs[(crc ^ b) & 255] ?? 0) ^ (crc >>> 8);

  const size = Buffer.alloc(4);
  size.writeUInt32BE(body.length);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([size, bytes, sum]);
};

/** A white picture with dark blocks, like a drawn mail; each seed gives another one. */
const picture = (w: number, h: number, seed: number) => {
  const raw = Buffer.alloc((w * 3 + 1) * h, 255);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    if (y % 20 > 11) continue;
    for (let x = 0; x < w; x++) {
      if (((x >> 2) * 7 + (y >> 1) * 13 + seed * 31) % 5 < 2) {
        raw.fill(40, y * (w * 3 + 1) + 1 + x * 3, y * (w * 3 + 1) + 4 + x * 3);
      }
    }
  }

  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const sign = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = [
    sign,
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ];
  return `data:image/png;base64,${Buffer.concat(png).toString("base64")}`;
};

const rounds = 12;

const large = Array.from({ length: rounds + 1 }, (_, n) => picture(700, 800, n));

const small = Array.from({ length: rounds + 1 }, (_, n) =>
  Array.from({ length: 12 }, (_, i) => picture(64, 64, n * 100 + i)),
);

const words =
  "mail reads the next line and then a list of small words from the same few letters".split(" ");

const line = (n: number, i: number) =>
  Array.from({ length: 9 }, (_, k) => words[(i * 5 + k * 3 + n * 7) % words.length]).join(" ");

const lines = (n: number, size: number, color: string) =>
  Array.from({ length: 36 }, (_, i) => (
    <text key={i} style={{ fontSize: size, lineHeight: 19, color }}>
      {line(n, i)}
    </text>
  ));

const names = Object.values(icons);

const cases: Record<string, (n: number) => ReactNode> = {
  colour: (n) => lines(0, 13, n % 2 ? "#222222" : "#224488"),
  words: (n) => lines(n, 13, "#222222"),
  "new letter size": (n) => lines(0, 10 + n * 0.5, "#222222"),
  "new icon size": (n) =>
    names
      .slice(0, 20)
      .map((source, i) => (
        <svg key={i} source={source} style={{ width: 12 + n, height: 12 + n, color: "#222222" }} />
      )),
  "12 new small pictures": (n) =>
    small[n]?.map((src, i) => <img key={i} src={src} style={{ width: 32, height: 32 }} />),
  "new 700x800 picture": (n) => <img src={large[n] ?? ""} style={{ width: 700, height: 800 }} />,
  "same pictures again": (n) => <img src={large[n] ?? ""} style={{ width: 700, height: 800 }} />,
};

const renderer = createRenderer();

renderer.init({ title: "Probe", appId: "mail-probe", width: 1180, height: 860 });

if (!(renderer instanceof GpuixRenderer)) throw new Error("No native window here");

startFrameLoop(renderer, { onTerminated: () => process.exit(1) });

const app = createScope({});

function Probe() {
  const { name, n } = useData(turn);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        backgroundColor: "#ffffff",
      }}
    >
      {cases[name]?.(n)}
    </div>
  );
}

render(
  <ScopeProvider scope={app}>
    <Probe />
  </ScopeProvider>,
  { renderer },
);

await Bun.sleep(1500);

const at = app.controller(turn);

for (const name of Object.keys(cases)) {
  at.set({ name, n: 0 });
  await Bun.sleep(600);

  const slowest: number[] = [];
  let before = renderer.getDebugFrameOverlayStats().frames;
  let drawn = 0;

  for (let n = 1; n <= rounds; n++) {
    renderer.resetDebugFrameOverlayStats();
    at.set({ name, n });
    await Bun.sleep(250);

    const { frames, maxMs } = renderer.getDebugFrameOverlayStats();
    drawn += frames - before;
    before = frames;
    slowest.push(maxMs ?? 0);
  }

  slowest.sort((a, b) => a - b);
  const [low, mid, high] = [0, rounds / 2, rounds - 1].map((i) => (slowest[i] ?? 0).toFixed(1));
  console.log(
    `probe ${name}: slowest frame per change, ms: low ${low} middle ${mid} high ${high} (${drawn} frames)`,
  );
}

process.exit(0);
