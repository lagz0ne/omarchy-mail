/** @jsxImportSource @gpuix/react */
import { render } from "@gpuix/react";
import { ws } from "@tinkered/bun/client";
import { createScope } from "@tinkered/core";
import { ScopeProvider, useData } from "@tinkered/react";
import { Profiler } from "react";

import { mail } from "@/mail";
import { warm } from "@/mail/warm";
import { theme } from "@/theme";
import { ui } from "@/ui";

import { CalendarPage } from "./calendar";
import { NewMail } from "./compose";
import { commits, inspector } from "./inspector.server";
import { press } from "./keys";
import { Box, Notice } from "./list";
import { looks } from "./look";
import { memory } from "./memory";
import { origin } from "./origin";
import { pages } from "./pages";
import { Palette } from "./palette";
import { goTo, place, places } from "./place";
import { Rail } from "./rail";
import { LinkMenu, Reader } from "./reader";
import { readScale } from "./scale";
import { SettingsPage } from "./settings";
import { openWindow } from "./window";

const stop = new AbortController();

const disk = createScope().resolve(memory);

const app = createScope({
  signal: stop.signal,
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
    inspector({ url: process.env.MAIL_INSPECT ?? "" }),
  ],
});

const live = await app.ready;

await live.settle(readScale, { input: { fixed: Number(process.env.MAIL_SCALE ?? 0) } });

const renderer = live.run(openWindow);

function Shell() {
  const look = useData(looks);
  const { screen, box } = useData(place);
  const wide = useData(ui.wide);
  const mailScreen = (
    <>
      {wide ? null : <Box box={box} />}
      <Reader />
    </>
  );
  return (
    <div
      testId="app"
      style={{
        display: "flex",
        gap: 6,
        padding: 6,
        width: "100%",
        height: "100%",
        backgroundColor: look.canvas,
        fontFamily: look.font,
      }}
    >
      {wide ? null : <Rail />}
      {screen === "mail" ? mailScreen : null}
      {screen === "calendar" ? <CalendarPage /> : null}
      {screen === "settings" ? <SettingsPage /> : null}
      <NewMail />
      <Notice />
      <LinkMenu />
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
      const { ctrl = false, alt = false } = event.modifiers ?? {};
      void live.settle(press, {
        input: { key: event.key ?? "", char: event.keyChar ?? "", ctrl, alt },
      });
    },
  },
);

const path = process.argv[2];

if (path?.startsWith("/")) void live.settle(goTo, { input: { path } });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    stop.abort();
    void live.closed.finally(() => process.exit(0));
  });
}
