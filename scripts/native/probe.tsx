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

const rounds = 12;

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
