import { createRootRouteWithContext, createRoute, Outlet, redirect } from "@tanstack/react-router";
import type { Scope } from "@tinkered/core";
import { useData, useResource } from "@tinkered/react";
import { z } from "zod/mini";

import { mail } from "@/mail";
import { Box, Idle, Rail } from "@/mail/inbox";
import { calendarModule, settingsModule } from "@/mail/pages";
import { Palette } from "@/mail/palette";
import { NewMail, OpenFailed, Reader } from "@/mail/reader";
import { LinkMenu, RecipeEditor } from "@/mail/route";
import { parts, tabs } from "@/mail/tabs";
import { ThemeStyle } from "@/theme/theme-style";
import { ui } from "@/ui";
import { PaneSizes } from "@/ui/panes";

function App() {
  const wide = useData(ui.wide);
  return (
    <div className={wide ? "app wide" : "app"} data-ui="app">
      <ThemeStyle />
      <PaneSizes />
      <Palette />
      <Rail />
      <Outlet />
      <NewMail />
      <LinkMenu />
      <RecipeEditor />
    </div>
  );
}

const root = createRootRouteWithContext<{ scope: Scope.Starting }>()({
  component: App,
});

const index = createRoute({
  getParentRoute: () => root,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/box/$box", params: { box: "all" } });
  },
});

const box = createRoute({
  getParentRoute: () => root,
  path: "/box/$box",
  gcTime: 0,
  loader: ({ context, params }) => {
    void context.scope.settle(mail.api["mail.pull"], { input: { box: params.box } });
  },
  component: () => <Box box={box.useParams().box} />,
});

const idle = createRoute({ getParentRoute: () => box, path: "/", component: Idle });

const message = createRoute({
  getParentRoute: () => box,
  path: "$id",
  validateSearch: z.object({ images: z.optional(z.boolean()) }),
  loaderDeps: ({ search }) => ({ images: search.images === true }),
  loader: ({ context, params, deps, abortController }) =>
    context.scope.run(mail.api["mail.open"], {
      input: { id: params.id, images: deps.images },
      signal: abortController.signal,
    }),
  errorComponent: ({ error }) => <OpenFailed error={error} />,
  component: () => (
    <Reader
      out={message.useLoaderData()}
      box={message.useParams().box}
      images={message.useLoaderDeps().images}
    />
  ),
});

const calendar = createRoute({
  getParentRoute: () => root,
  path: "/calendar",
  loader: ({ context }) => context.scope.resolve(calendarModule),
  component: function CalendarRoute() {
    const { CalendarPage } = useResource(calendarModule);
    return <CalendarPage />;
  },
});

const accounts = createRoute({
  getParentRoute: () => root,
  path: "/accounts",
  beforeLoad: () => {
    throw redirect({ to: "/settings/$tab", params: { tab: "accounts" } });
  },
});

const settingsIndex = createRoute({
  getParentRoute: () => root,
  path: "/settings",
  beforeLoad: () => {
    throw redirect({ to: "/settings/$tab", params: { tab: "accounts" } });
  },
});

const settings = createRoute({
  getParentRoute: () => root,
  path: "/settings/$tab",
  beforeLoad: ({ params }) => {
    if (params.tab === "inbox") {
      throw redirect({
        to: "/settings/$tab/$part",
        params: { tab: "appearance", part: "grouping" },
      });
    }
    if (params.tab === "appearance") {
      throw redirect({ to: "/settings/$tab/$part", params: { tab: "appearance", part: "theme" } });
    }
  },
  loader: ({ context }) => context.scope.resolve(settingsModule),
  component: function SettingsRoute() {
    const { Settings } = useResource(settingsModule);
    const { tab } = settings.useParams();
    return <Settings tab={z.catch(z.enum(tabs), "accounts").parse(tab)} part="theme" />;
  },
});

const settingsPart = createRoute({
  getParentRoute: () => root,
  path: "/settings/$tab/$part",
  loader: ({ context }) => context.scope.resolve(settingsModule),
  component: function SettingsPartRoute() {
    const { Settings } = useResource(settingsModule);
    const { tab, part } = settingsPart.useParams();
    return (
      <Settings
        tab={z.catch(z.enum(tabs), "accounts").parse(tab)}
        part={z.catch(z.enum(parts), "theme").parse(part)}
      />
    );
  },
});

export const routeTree = root.addChildren([
  index,
  box.addChildren([idle, message]),
  calendar,
  accounts,
  settingsIndex,
  settings,
  settingsPart,
]);
