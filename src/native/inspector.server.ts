import {
  createSseDecoder,
  handleAutomationRequest,
  InProcessBackend,
  liveRendererAsTest,
} from "@gpuix/react/automation";
import { capsule, data, tag } from "@tinkered/core";

import { hopes } from "@/mail/hope";
import { ui } from "@/ui";

import { failed } from "./pages";
import { field, order, place, shown } from "./place";
import { top } from "./rows";
import { syncIcon } from "./sync";
import { update } from "./update.server";
import { screen } from "./window";

export const commits = data<number>({ label: "inspector.commits", initial: 0 });

const url = tag<string>({ label: "inspector.url", default: "" });

const retry = tag<number>({ label: "inspector.retry", default: 1000 });

const longest = tag<number>({ label: "inspector.longest", default: 300 });

const local = /^ws:\/\/127\.0\.0\.1:\d+\//;

type Seen = { readonly get: () => unknown; readonly watch: (notify: () => void) => () => void };

export const inspector = capsule({
  label: "inspector",
  config: { url, retry, longest },
  exports: { commits },
  hooks: {
    async start({ config, next, load, tap, closing }) {
      const on = local.test(config.url);
      const line: { socket: WebSocket | null } = { socket: null };
      const short = (_: string, value: unknown) => {
        if (value instanceof Error) return value.stack ?? value.message;
        const long = typeof value === "string" && value.length > config.longest;
        return long ? `${value.slice(0, config.longest)}… (${value.length})` : value;
      };
      const send = (kind: string, body: unknown) => {
        if (line.socket?.readyState !== WebSocket.OPEN) return;
        line.socket.send(JSON.stringify({ kind, body }, short));
      };

      if (on) {
        tap({
          export: (span) =>
            send("span", {
              id: span.id,
              parent: span.parentId,
              name: span.name,
              type: span.kind,
              at: span.start,
              ms: (span.end ?? span.start) - span.start,
              status: span.status,
              exit: span.attributes["tinker.exit"],
              error: span.error,
            }),
          log: (entry) =>
            send("log", { at: entry.time, text: entry.message, more: entry.attributes }),
        });
      }

      await next();
      if (!on) return;

      const why = { role: "state", explain: "Shown to the debugger" } as const;
      const seat = load(screen, why);
      const cells: Record<string, Seen> = {
        failed: load(failed, why),
        top: load(top, why),
        place: load(place, why),
        field: load(field, why),
        "sync.icon": load(syncIcon, why),
        update: load(update, why),
        shown: load(shown, why),
        order: load(order, why),
        hopes: load(hopes, why),
        armed: load(ui.armed, why),
        draft: load(ui.draft, why),
        palette: load(ui.paletteOpen, why),
        wide: load(ui.wide, why),
        rail: load(ui.railOpen, why),
        layout: load(ui.layout, why),
        grouping: load(ui.grouping, why),
        commits: load(commits, why),
      };
      for (const [name, cell] of Object.entries(cells)) {
        const tell = () => send("cell", { name, value: cell.get() });
        closing.addEventListener("abort", cell.watch(tell));
      }

      const asked = createSseDecoder((message) => {
        const renderer = seat.get();
        if (!("method" in message) || !renderer) return;
        const backend = new InProcessBackend(liveRendererAsTest(renderer));
        void handleAutomationRequest(message, backend).then((answer) =>
          line.socket?.send(JSON.stringify({ kind: "ui", body: answer })),
        );
      });
      const greet = () => {
        if (seat.get()) send("hello", { pid: process.pid });
      };
      closing.addEventListener("abort", seat.watch(greet));

      const dial = () => {
        if (closing.aborted) return;
        const socket = new WebSocket(config.url);
        line.socket = socket;

        socket.addEventListener("open", () => {
          greet();
          for (const [name, cell] of Object.entries(cells)) {
            send("cell", { name, value: cell.get() });
          }
        });
        socket.addEventListener("message", (event) => {
          if (event.data !== "frames") return asked.feed(String(event.data));

          const renderer = seat.get();
          send("frames", renderer?.getDebugFrameOverlayStats());
          renderer?.resetDebugFrameOverlayStats();
        });
        socket.addEventListener("close", () => setTimeout(dial, config.retry));
      };
      closing.addEventListener("abort", () => line.socket?.close());

      dial();
    },
  },
});
