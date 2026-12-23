/** @jsxImportSource @gpuix/react */
import { createRenderer, GpuixRenderer, render, startFrameLoop } from "@gpuix/react";
import { createScope, data } from "@tinkered/core";
import { ScopeProvider, useData } from "@tinkered/react";
import type { ReactNode } from "react";

import geist from "@/native/fonts/Geist-Regular.ttf" with { type: "file" };

// Which kind of change makes a slow frame? Each case changes one thing at a time.
const turn = data<{ readonly name: string; readonly n: number }>({
  label: "probe.turn",
  initial: { name: "colour", n: 0 },
});

const rounds = 12;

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

const styled = (n: number, style: object, mark = "") =>
  Array.from({ length: 36 }, (_, i) => (
    <text key={i} style={{ fontSize: 13, lineHeight: 19, color: "#222222", ...style }}>
      {`${line(n, i)}${mark}`}
    </text>
  ));

const cases: Record<string, (n: number) => ReactNode> = {
  words: (n) => lines(n, 13, "#222222"),
  "words, Geist": (n) => styled(n, { fontFamily: "Geist" }),
  "words, a font that is not there": (n) => styled(n, { fontFamily: "Nimbus Sans" }),
  "words, Geist, 600": (n) => styled(n, { fontFamily: "Geist", fontWeight: 600 }),
  "words with an arrow": (n) => styled(n, { fontFamily: "Geist" }, " \u2192"),
  "words with a dot": (n) => styled(n, { fontFamily: "Geist" }, " \u00b7 \u2026"),
  "words with an emoji": (n) => styled(n, { fontFamily: "Geist" }, " \u{1f9d7}"),
  "words, cut": (n) =>
    styled(n, { width: 90, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }),
  "words again, computer busy": (n) => lines(n, 13, "#222222"),
};

const renderer = createRenderer();

renderer.init({ title: "Probe", appId: "mail-probe", width: 1180, height: 860 });

if (!(renderer instanceof GpuixRenderer)) throw new Error("No native window here");

renderer.registerFont(Buffer.from(await Bun.file(geist).arrayBuffer()));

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
  const busy = name.endsWith("busy")
    ? Array.from({ length: navigator.hardwareConcurrency }, () =>
        Bun.spawn([process.execPath, "-e", "for (;;) {}"]),
      )
    : [];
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

  for (const child of busy) child.kill();

  slowest.sort((a, b) => a - b);
  const [low, mid, high] = [0, rounds / 2, rounds - 1].map((i) => (slowest[i] ?? 0).toFixed(1));
  console.log(
    `probe ${name}: slowest frame per change, ms: low ${low} middle ${mid} high ${high} (${drawn} frames)`,
  );
}

process.exit(0);
