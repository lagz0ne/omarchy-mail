/** @jsxImportSource @gpuix/react */
import { createRenderer, GpuixRenderer, render, startFrameLoop } from "@gpuix/react";
import { createScope, data } from "@tinkered/core";
import { ScopeProvider, useData } from "@tinkered/react";
import type { ReactNode } from "react";

// Which kind of change makes a slow frame? Each case changes one thing at a time.
const turn = data<{ readonly name: string; readonly n: number }>({
  label: "probe.turn",
  initial: { name: "", n: 0 },
});

const shade = (n: number) => `#ffffff${(200 + n).toString(16)}`;

const fall = (offsetY: number, blurRadius: number) => ({
  offsetX: 0,
  offsetY,
  blurRadius,
  spreadRadius: 0,
  color: "#00000022",
});

const pane = (n: number, style: object, many = 1) =>
  Array.from({ length: many }, (_, i) => (
    <div
      key={i}
      style={{
        position: "absolute",
        left: 40 + i,
        top: 40 + i,
        width: 1000,
        height: 700,
        backgroundColor: shade(n),
        ...style,
      }}
    />
  ));

const soft = { borderRadius: 14, boxShadow: [fall(1, 2), fall(8, 24), fall(20, 48)] };

const cases: Record<string, (n: number) => ReactNode> = {
  words: (n) =>
    Array.from({ length: 36 }, (_, i) => (
      <text key={i} style={{ fontSize: 13, lineHeight: 19, color: "#222222" }}>
        {`line ${i * n} of the mail reads ${n * 7 + i} words`}
      </text>
    )),
  "1 large pane": (n) => pane(n, {}),
  "1 large pane, round": (n) => pane(n, { borderRadius: 14 }),
  "1 large pane, 1 shadow": (n) => pane(n, { borderRadius: 14, boxShadow: [fall(8, 24)] }),
  "1 large pane, 3 shadows": (n) => pane(n, soft),
  "4 large panes, 3 shadows each": (n) => pane(n, soft, 4),
  "4 large still panes with shadows, 1 small box changes": (n) => (
    <>
      {pane(0, soft, 4)}
      <div
        style={{
          position: "absolute",
          left: 2,
          top: 2,
          width: 14,
          height: 14,
          backgroundColor: `#3366${(100 + n).toString(16)}`,
        }}
      />
    </>
  ),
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
  await Bun.sleep(1200);

  const worst: number[] = [];
  let before = renderer.getDebugFrameOverlayStats().frames;
  let drawn = 0;

  for (let round = 0; round < 5; round++) {
    renderer.resetDebugFrameOverlayStats();
    for (let n = 1; n <= 20; n++) {
      at.set({ name, n });
      await Bun.sleep(16);
    }
    await Bun.sleep(400);

    const { frames, maxMs } = renderer.getDebugFrameOverlayStats();
    drawn += frames - before;
    before = frames;
    worst.push(maxMs ?? 0);
  }

  console.log(
    `probe ${name}: 20 changes in a row, slowest frame of each row, ms: ${worst.map((ms) => ms.toFixed(1)).join(" ")} (${drawn} frames)`,
  );
}

process.exit(0);
