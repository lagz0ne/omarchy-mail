import "./shim";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import "./unshim";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { render, useGpuixRequired } from "@gpuix/react";
import { ws } from "@tinkered/bun/client";
import { createScope } from "@tinkered/core";
import { ScopeProvider, useData } from "@tinkered/react";
import { useEffect, useState } from "react";

import { mail } from "@/mail";
import { warm } from "@/mail/warm";
import { theme } from "@/theme";
import { ui } from "@/ui";

import { NewMail } from "./compose";
import geistBold from "./fonts/Geist-Bold.ttf" with { type: "file" };
import geistRegular from "./fonts/Geist-Regular.ttf" with { type: "file" };
import geistSemiBold from "./fonts/Geist-SemiBold.ttf" with { type: "file" };
import { press } from "./keys";
import { Box, Notice } from "./list";
import { useLook } from "./look";
import { origin } from "./origin";
import { pages } from "./pages";
import { Palette } from "./palette";
import { goTo, place, places } from "./place";
import { Rail } from "./rail";
import { LinkMenu, Reader } from "./reader";
import { scale } from "./scale";

const stateFile = join(
  process.env.MAIL_NATIVE_STATE ??
    join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local/state"), "omarchy-mail"),
  "native.json",
);

const kept: Record<string, string> = (() => {
  try {
    return JSON.parse(readFileSync(stateFile, "utf8"));
  } catch {
    return {};
  }
})();

const memory = {
  getItem: (key: string) => kept[key] ?? null,
  setItem: (key: string, value: string) => {
    kept[key] = value;
    mkdirSync(dirname(stateFile), { recursive: true });
    writeFileSync(stateFile, JSON.stringify(kept, null, 1));
  },
};

const stop = new AbortController();

const app = createScope({
  signal: stop.signal,
  capsules: [
    ws.client({ url: `${origin.replace(/^http/, "ws")}/rpc` }),
    mail.board({ read: ws.client, refetchInterval: { messages: 60_000 } }),
    mail.api({ remote: ws.client }),
    warm(),
    theme.board({ read: ws.client }),
    theme.api({ remote: ws.client }),
    ui({ memory }),
    pages(),
    places(),
  ],
});

const live = await app.ready;

const screenScale = async () => {
  const out = await Bun.$`hyprctl monitors -j`.quiet().nothrow().text();
  try {
    const list: { focused: boolean; scale: number }[] = JSON.parse(out);
    return list.find((m) => m.focused)?.scale ?? 2;
  } catch {
    return 2;
  }
};

live.controller(scale).set(Number(process.env.MAIL_SCALE ?? 0) || (await screenScale()));

function Soon({ name }: { name: string }) {
  const look = useLook();
  return (
    <div
      style={{
        display: "flex",
        flexGrow: 1,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: look.r.xl,
        backgroundColor: look.surface,
        boxShadow: look.card,
      }}
    >
      <text
        style={{ color: look.text3, fontSize: 13 }}
      >{`${name} is not in the native app yet.`}</text>
    </div>
  );
}

function Shell() {
  const look = useLook();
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
      {screen === "calendar" ? <Soon name="Calendar" /> : null}
      {screen === "settings" ? <Soon name="Settings" /> : null}
      <NewMail />
      <Notice />
      <LinkMenu />
      <Palette />
    </div>
  );
}

function App() {
  const renderer = useGpuixRequired();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    for (const file of [geistRegular, geistSemiBold, geistBold]) {
      renderer.registerFont?.(readFileSync(file));
    }
    setReady(true);
  }, []);
  return ready ? <Shell /> : null;
}

render(
  <ScopeProvider scope={live}>
    <App />
  </ScopeProvider>,
  {
    title: "Mail",
    appId: "omarchy-mail-native",
    width: 1180,
    height: 780,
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
