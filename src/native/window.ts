import { readFileSync } from "node:fs";

import { createRenderer, GpuixRenderer, startFrameLoop } from "@gpuix/react";
import { data, operation, tag } from "@tinkered/core";

import geistBold from "./fonts/Geist-Bold.ttf" with { type: "file" };
import geistRegular from "./fonts/Geist-Regular.ttf" with { type: "file" };
import geistSemiBold from "./fonts/Geist-SemiBold.ttf" with { type: "file" };
import { seer } from "./rows";

export const screen = data<GpuixRenderer | null>({ label: "window.screen", initial: null });

const fonts = tag<readonly string[]>({
  label: "window.fonts",
  default: [geistRegular, geistSemiBold, geistBold],
});

const shape = tag<Parameters<GpuixRenderer["init"]>[0]>({
  label: "window.shape",
  default: { title: "Mail", appId: "omarchy-mail-native", width: 1180, height: 780 },
});

export const openWindow = operation({
  label: "window.open",
  depends: { fonts, shape, screen: screen.atScope.controller, seer: seer.atScope.controller },
  run: ({ fonts, shape, screen, seer }) => {
    const renderer = createRenderer();
    renderer.init(shape);
    if (!(renderer instanceof GpuixRenderer)) throw new Error("No native window here");

    for (const file of fonts) renderer.registerFont(readFileSync(file));
    startFrameLoop(renderer, { onTerminated: () => process.kill(process.pid, "SIGTERM") });
    screen.set(renderer);
    seer.set(renderer);
    return renderer;
  },
});
