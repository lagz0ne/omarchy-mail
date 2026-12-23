import { operation, resource, tag } from "@tinkered/core";
import { z } from "zod/mini";

import { aimPeek, hidePeek, peek, showPeek } from "@/mail/peek";

import { drawn, drawPage, pageKey, room } from "./pages";
import { boundsOf, seats } from "./rows";
import { scale } from "./scale";

const card = tag<{ readonly tall: number; readonly away: number; readonly page: number }>({
  label: "peek.card",
  default: { tall: 372, away: 10, page: 680 },
});

const linger = tag<number>({ label: "peek.linger", default: 140 });

const spot = operation({
  label: "native.peekSpot",
  input: z.object({ id: z.string() }),
  depends: { seats, boundsOf, card },
  run: ({ seats, boundsOf, card }, { input: { id } }) => {
    const row = boundsOf.run({ input: { id: seats.rows.get(id)?.id } });
    const pane = boundsOf.run({ input: { id: seats.pane?.id } });
    if (!row || !pane) return null;

    const low = pane.y + pane.height - card.tall;
    const top = Math.max(8, Math.min(row.y - 8, low));
    return { top, left: (pane.x ?? 0) + (pane.width ?? 0) + card.away };
  },
});

export const drawPeek = operation({
  label: "native.drawPeek",
  input: z.object({ id: z.string() }),
  depends: { seen: peek.atScope.controller, room, scale, card, pageKey, drawPage },
  run: async ({ seen, room, scale, card, pageKey, drawPage }, { input: { id } }) => {
    const srcdoc = seen.get().brief?.srcdoc ?? "";
    if (!srcdoc) return "words" as const;

    const width = room || card.page;
    const key = pageKey.run({ input: { id, srcdoc, width, scale } });
    return drawPage.run({ input: { key, srcdoc, width, scale } }).catch(() => "failed" as const);
  },
});

export const enterRow = operation({
  label: "native.enterRow",
  input: z.object({ id: z.string(), on: z.boolean() }),
  depends: { seen: peek.atScope.controller, aimPeek, showPeek, spot, drawPeek },
  run: async ({ seen, aimPeek, showPeek, spot, drawPeek }, { input, clock }) => {
    const { id } = input;
    const wait = aimPeek.run({ input });
    if (wait < 0) return "still" as const;

    await clock.sleep(wait);
    const at = seen.get().want === id ? spot.run({ input: { id } }) : null;
    if (!at) return "moved" as const;

    const done = await showPeek.run({ input: { id, ...at } });
    if (done === "shown") await drawPeek.run({ input: { id } });
    return done;
  },
});

export const leaveRow = operation({
  label: "native.leaveRow",
  input: z.object({ id: z.string() }),
  depends: { seen: peek.atScope.controller, linger, hidePeek },
  run: async ({ seen, linger, hidePeek }, { input, clock }) => {
    await clock.sleep(linger);
    return seen.get().want === input.id ? hidePeek.run() : ("moved" as const);
  },
});

export const peekPage = resource({
  label: "native.peekPage",
  config: {},
  depends: () => ({ seen: peek, room, scale, card, drawn, pageKey }),
  factory: ({ seen, room, scale, card, drawn, pageKey }) => {
    const srcdoc = seen.brief?.srcdoc ?? "";
    if (!srcdoc) return null;

    const width = room || card.page;
    return drawn[pageKey.run({ input: { id: seen.id, srcdoc, width, scale } })] ?? null;
  },
});
