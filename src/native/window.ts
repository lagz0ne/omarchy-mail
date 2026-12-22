import { readFileSync } from "node:fs";

import { createRenderer, GpuixRenderer, startFrameLoop } from "@gpuix/react";
import { data, operation, tag } from "@tinkered/core";

import geistBold from "./fonts/Geist-Bold.ttf" with { type: "file" };
import geistRegular from "./fonts/Geist-Regular.ttf" with { type: "file" };
import geistSemiBold from "./fonts/Geist-SemiBold.ttf" with { type: "file" };
import { type Seer, seer } from "./rows";
import { register } from "./typefaces.server";

export const screen = data<GpuixRenderer | null>({ label: "window.screen", initial: null });

export const fonts = tag<readonly string[]>({
  label: "window.fonts",
  default: [geistRegular, geistSemiBold, geistBold],
});

type Shape = Parameters<GpuixRenderer["init"]>[0];

const shape = tag<Shape>({
  label: "window.shape",
  default: { title: "Mail", appId: "omarchy-mail-native", width: 1180, height: 780 },
});

type Window = {
  readonly renderer: GpuixRenderer | null;
  readonly see: Seer;
  readonly font: (bytes: Uint8Array) => void;
};

export const makeWindow = tag<(shape: Shape, onClosed: () => void) => Window>({
  label: "window.make",
  default: (shape, onTerminated) => {
    const renderer = createRenderer();
    renderer.init(shape);
    if (!(renderer instanceof GpuixRenderer)) throw new Error("No native window here");

    startFrameLoop(renderer, { onTerminated });
    return { renderer, see: renderer, font: (bytes) => renderer.registerFont(Buffer.from(bytes)) };
  },
});

export const life = tag<AbortController>({ label: "window.life" });

export const openWindow = operation({
  label: "window.open",
  depends: {
    makeWindow,
    life: life.optional,
    fonts,
    shape,
    screen: screen.atScope.controller,
    seer: seer.atScope.controller,
    register: register.atScope.controller,
  },
  run: ({ makeWindow, life, fonts, shape, screen, seer, register }) => {
    const { renderer, see, font } = makeWindow(shape, () => life.present && life.value.abort());
    for (const file of fonts) font(readFileSync(file));

    screen.set(renderer);
    seer.set(see);
    register.set(font);
    return renderer;
  },
});
