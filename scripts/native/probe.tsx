/** @jsxImportSource @gpuix/react */
import { createRenderer, GpuixRenderer, render, startFrameLoop } from "@gpuix/react";
import { createScope, data } from "@tinkered/core";
import { ScopeProvider, useData } from "@tinkered/react";
import type { ReactNode } from "react";

import geist from "@/native/fonts/Geist-Regular.ttf" with { type: "file" };

// Which kind of change makes a slow frame? Each case changes one thing at a time.
const turn = data<{ readonly name: string; readonly n: number }>({
  label: "probe.turn",
  initial: { name: "", n: 0 },
});

const rounds = 12;

const picture = (n: number, i: number, letter: string) => {
  const ground = `hsl(${(n * 29 + i * 90) % 360} 40% 80%)`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${ground}"/><circle cx="64" cy="64" r="${20 + n}" fill="#888888"/>${letter}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
};

const letter = (n: number, family: string) =>
  `<text x="32" y="32" dy=".35em" text-anchor="middle" font-family="${family}" font-weight="700" font-size="28" fill="#333333">${String.fromCharCode(65 + n)}</text>`;

const faces = (n: number, many: number, text: string) =>
  Array.from({ length: many }, (_, i) => (
    <img
      key={i}
      src={picture(n, i, text)}
      objectFit="cover"
      style={{ width: 34, height: 34, borderRadius: 8 }}
    />
  ));

const cases: Record<string, (n: number) => ReactNode> = {
  "1 face, no letter": (n) => faces(n, 1, ""),
  "4 faces, no letter": (n) => faces(n, 4, ""),
  "1 face, a path": (n) => faces(n, 1, '<path d="M20 44 32 20l12 24z" fill="#333333"/>'),
  "1 face, a letter as today": (n) =>
    faces(n, 1, letter(n, "Nimbus Sans,Helvetica,Arial,sans-serif")),
  "4 faces, a letter as today": (n) =>
    faces(n, 4, letter(n, "Nimbus Sans,Helvetica,Arial,sans-serif")),
  "1 face, a letter in Arial": (n) => faces(n, 1, letter(n, "Arial")),
  "1 face, a letter in Geist": (n) => faces(n, 1, letter(n, "Geist")),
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
  at.set({ name, n: 0 });
  await Bun.sleep(600);

  const slowest: number[] = [];
  let before = renderer.getDebugFrameOverlayStats().frames;
  let drawn = 0;

  for (let n = 1; n <= rounds; n++) {
    renderer.resetDebugFrameOverlayStats();
    at.set({ name, n });
    await Bun.sleep(400);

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
