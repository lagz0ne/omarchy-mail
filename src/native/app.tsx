/** @jsxImportSource @gpuix/react */
import { render } from "@gpuix/react";
import { ws } from "@tinkered/bun/client";
import { createScope } from "@tinkered/core";
import { ScopeProvider, useData, useRun } from "@tinkered/react";
import { Profiler } from "react";

import { mail } from "@/mail";
import { warm } from "@/mail/warm";
import { theme } from "@/theme";
import { ui } from "@/ui";

import { freshen, wakeServer } from "./backend.server";
import { CalendarPage } from "./calendar";
import { NewMail } from "./compose";
import { RecipeEditor } from "./finds";
import { host } from "./host";
import { commits, inspector } from "./inspector.server";
import { press } from "./keys";
import { Box, Notice } from "./list";
import { looks } from "./look";
import { memory } from "./memory";
import { origin, shared } from "./origin";
import { pages } from "./pages";
import { Palette } from "./palette";
import { dragPane, dropPane, grabPane, held } from "./panes";
import { PeekCard } from "./peek-card";
import { goTo, place, places } from "./place";
import { Rail } from "./rail";
import { LinkMenu, Reader } from "./reader";
import { readScale } from "./scale";
import { SettingsPage } from "./settings";
import { spinner } from "./sync";
import { chosenTypeface } from "./typefaces.server";
import { updates } from "./update.server";
import { life, openWindow } from "./window";

const stop = new AbortController();

const early = createScope();

const disk = early.resolve(memory);

const { mainKey } = early.resolve(host);

if (!process.env.MAIL_URL) await early.run(wakeServer, { input: { origin, shared } });

const app = createScope({
  signal: stop.signal,
  tags: [life(stop)],
  capsules: [
    ws.client({ url: `${origin.replace(/^http/, "ws")}/rpc` }),
    mail.board({ read: ws.client, refetchInterval: { messages: 60_000 } }),
    mail.api({ remote: ws.client }),
    warm(),
    theme.board({ read: ws.client }),
    theme.api({ remote: ws.client }),
    ui({ memory: disk }),
    pages(),
    places(),
    updates(),
    spinner(),
    inspector({ url: process.env.MAIL_INSPECT ?? "" }),
  ],
});

const live = await app.ready;

stop.signal.addEventListener("abort", () => {
  void live.closed.finally(() => process.exit(0));
});

await live.settle(readScale, { input: { fixed: Number(process.env.MAIL_SCALE ?? 0) } });

if (!process.env.MAIL_URL) void live.settle(freshen, { input: { origin, shared } });

const renderer = live.run(openWindow);

function Grip({ pane }: { pane: "rail" | "list" }) {
  const look = useData(looks);
  const on = useData(held, (h) => h.pane === pane);
  const grab = useRun(grabPane);
  const drag = useRun(dragPane);
  const drop = useRun(dropPane);

  return (
    <div
      testId={`grip-${pane}`}
      onMouseDown={(e) => grab.run({ input: { pane, x: e.x ?? 0 } })}
      onMouseMove={(e) => (on ? drag.run({ input: { pane, x: e.x ?? 0 } }) : undefined)}
      onMouseUp={() => (on ? drop.run() : undefined)}
      style={{
        flexShrink: 0,
        width: 6,
        marginTop: 12,
        marginBottom: 12,
        borderRadius: 3,
        cursor: "col-resize",
        backgroundColor: on ? look.veil2 : look.shut,
        hover: { backgroundColor: look.veil1 },
      }}
    />
  );
}

function Shell() {
  const look = useData(looks);
  useData(chosenTypeface({}));
  const { screen, box } = useData(place);
  const wide = useData(ui.wide);
  const mailScreen = (
    <>
      {wide ? null : <Box box={box} />}
      {wide ? null : <Grip pane="list" />}
      <Reader />
    </>
  );

  return (
    <div
      testId="app"
      style={{
        display: "flex",
        padding: 6,
        width: "100%",
        height: "100%",
        position: "relative",
        backgroundColor: look.canvas,
        fontFamily: look.font,
      }}
    >
      {wide ? null : <Rail />}
      {wide ? null : <Grip pane="rail" />}
      {screen === "mail" ? mailScreen : null}
      {screen === "calendar" ? <CalendarPage /> : null}
      {screen === "settings" ? <SettingsPage /> : null}
      <PeekCard />
      <NewMail />
      <Notice />
      <LinkMenu />
      <RecipeEditor />
      <Palette />
    </div>
  );
}

render(
  <ScopeProvider scope={live}>
    <Profiler id="app" onRender={() => live.controller(commits).update((n) => n + 1)}>
      <Shell />
    </Profiler>
  </ScopeProvider>,
  {
    renderer: renderer ?? undefined,
    keyboardFocusDim: false,
    onKeyDown: (event) => {
      const { [mainKey]: ctrl = false, alt = false } = event.modifiers ?? {};
      void live.settle(press, {
        input: { key: event.key ?? "", char: event.keyChar ?? "", ctrl, alt },
      });
    },
  },
);

const path = process.argv[2];

if (path?.startsWith("/")) void live.settle(goTo, { input: { path } });

for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop.abort());
