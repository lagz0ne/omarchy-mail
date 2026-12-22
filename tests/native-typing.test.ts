import { afterEach, expect, test } from "vite-plus/test";

import { enterField, leaveField, showScreen } from "@/native/place";
import { syncIcon, syncMail } from "@/native/sync";
import { ui } from "@/ui";

import { until } from "./support/mail-world";
import { closeAll, open } from "./support/native-world";

afterEach(closeAll);

test("letters typed in a field never run a shortcut", async () => {
  const w = await open();
  w.app.run(showScreen, { input: { screen: "settings", tab: "routing" } });
  w.app.run(enterField, { input: { id: "rule-host" } });
  for (const char of "ce/j#") expect(await w.key(char)).toBe("typing");
  expect(w.app.resolve(ui.draft).get().phase).toBe("closed");

  w.app.run(leaveField, { input: { id: "another" } });
  expect(await w.key("c")).toBe("typing");
  w.app.run(leaveField, { input: { id: "rule-host" } });
  expect(await w.key("c")).toBe("done");
});

test("leaving the screen forgets the field", async () => {
  const w = await open();
  w.app.run(enterField, { input: { id: "rule-host" } });
  w.app.run(showScreen, { input: { screen: "calendar" } });
  expect(await w.key("c")).toBe("done");
});

test("a click syncs and turns the icon at least once", async () => {
  const w = await open();
  const seen = new Set<string>();
  const cell = w.app.controller(syncIcon);
  await until(() => !cell.get().on);
  const drop = cell.watch(() => void seen.add(cell.get().source));
  expect(await w.app.run(syncMail)).toEqual({ accounts: 1 });
  drop();

  expect(seen.size).toBeGreaterThanOrEqual(24);
  expect(cell.get().on).toBe(false);
});
