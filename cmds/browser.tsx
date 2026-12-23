import { createRouter, RouterProvider } from "@tanstack/react-router";
import { ws } from "@tinkered/bun/client";
import { createScope } from "@tinkered/core";
import { ScopeProvider } from "@tinkered/react";
import { Suspense } from "react";
import { createRoot } from "react-dom/client";

import { TinkerError, TinkerNotFound } from "~/base/fallbacks";
import { abortReasons } from "~/components/errors";
import { spanConsole, telemetry } from "~/components/telemetry";

import { mail } from "@/mail";
import { follower } from "@/mail/follow";
import { links } from "@/mail/links";
import { paging } from "@/mail/paging";
import { peeker } from "@/mail/peek";
import { warm } from "@/mail/warm";
import { routeTree } from "@/routes";
import { theme } from "@/theme";
import { ui } from "@/ui";
import { drag } from "@/ui/drag";
import { inspector } from "@/ui/inspect";
import { keys } from "@/ui/keys";
import { pager } from "@/ui/pager";
import { reorder } from "@/ui/reorder";
import { reveal } from "@/ui/reveal";
import { strips } from "@/ui/strips";

const stop = new AbortController();

const app = createScope({
  signal: stop.signal,
  tags: [spanConsole(import.meta.env.MODE === "development")],
  capsules: [
    telemetry.browser({ service: "mail-browser", console }),
    ws.client({ url: `${location.origin.replace(/^http/, "ws")}/rpc` }),
    mail.board({ read: ws.client, refetchInterval: { messages: 60_000 } }),
    mail.api({ remote: ws.client }),
    warm(),
    theme.board({ read: ws.client }),
    theme.api({ remote: ws.client }),
    ui({ memory: localStorage, window }),
    keys({ window }),
    drag({ window }),
    reorder({ window }),
    strips({ window }),
    peeker({ window }),
    inspector({ window }),
    follower({ window }),
    paging({ window }),
    links({ window }),
    reveal({ window }),
    pager({ window }),
  ],
});

window.addEventListener("pagehide", (event) => {
  if (!event.persisted) stop.abort(abortReasons.closed);
});

import.meta.hot?.dispose(async () => {
  stop.abort(abortReasons.closed);
  await app.closed;
});

const router = createRouter({
  routeTree,
  context: { scope: app },
  scrollRestoration: false,
  defaultErrorComponent: TinkerError,
  defaultNotFoundComponent: TinkerNotFound,
  // The provider waits for the scope's start, and Preact needs a boundary above a wait.
  Wrap: ({ children }) => (
    <Suspense fallback={null}>
      <ScopeProvider scope={app}>{children}</ScopeProvider>
    </Suspense>
  ),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const booted = router.subscribe("onRendered", () => {
  booted();
  requestAnimationFrame(() => document.documentElement.setAttribute("data-ready", ""));
});

createRoot(document.getElementById("app")!).render(<RouterProvider router={router} />);
