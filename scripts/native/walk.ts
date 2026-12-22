import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { start } from "./drive";

const home = mkdtempSync(join(tmpdir(), "mail-walk-"));

const port = String(20_000 + (process.pid % 20_000));

const mailUrl = `http://127.0.0.1:${port}`;

const demo = Bun.spawn(["bun", "demo/serve.ts"], {
  cwd: new URL("../..", import.meta.url).pathname,
  env: { ...process.env, DEMO_PORT: port, DEMO_HOME: join(home, "data") },
  stdout: "ignore",
  stderr: "ignore",
});

for (let i = 0; i < 100; i++) {
  const up = await fetch(`${mailUrl}/api/theme.css`).then(
    (r) => r.ok,
    () => false,
  );
  if (up) break;
  await Bun.sleep(100);
}

const driven = await start("/box/all", { MAIL_NATIVE_STATE: home, MAIL_URL: mailUrl }).catch(
  (error: unknown) => {
    demo.kill();
    throw error;
  },
);

const { app, cells } = driven;

const id = (name: string) => app.getByTestId(name);

const until = async (what: string, ok: () => Promise<boolean> | boolean) => {
  for (let i = 0; i < 60; i++) {
    if (await ok()) return;
    await Bun.sleep(50);
  }
  throw new Error(`never: ${what}`);
};

const holds = (cell: string, part: string) => JSON.stringify(cells[cell])?.includes(part) ?? false;

const there = (name: string) => async () => (await id(name).count()) > 0;

const gone = (name: string) => async () => (await id(name).count()) === 0;

const top = async (name: string) => (await id(name).bounds()).y;

const key = (keys: string) => app.call("keystrokes", { keys });

const open = async (subject: string) => {
  await app.getByText(subject).click();
  await until(
    `${subject} ready`,
    () => holds("shown", '"state":"ready"') && holds("shown", subject),
  );
};

const steps: Record<string, () => Promise<void>> = {
  "opening a visible row does not move the list": async () => {
    const was = await top("group-Today");
    await open("Photos from the weekend");
    await Bun.sleep(150);
    if ((await top("group-Today")) !== was) throw new Error("the list moved");
  },
  "the message is drawn": () => until("drawn", there("drawn")),
  "j opens the next mail and keeps it in view": async () => {
    for (let i = 0; i < 6; i++) {
      const was = JSON.stringify(cells.place);
      await key("j");
      await until("moved", () => JSON.stringify(cells.place) !== was);
    }
    await until("ready", () => holds("shown", '"state":"ready"'));
    await Bun.sleep(150);
    const place = JSON.stringify(cells.place);
    const openId = /"id":"([^"]+)"/.exec(place)?.[1] ?? "";
    const row = await id(`row-${openId}`).bounds();
    const frame = await id("app").bounds();

    if (row.y < 60 || row.y + row.height > frame.height) throw new Error(`row at ${row.y}`);
  },
  "e archives the open mail": async () => {
    await key("e");
    await until("reader is empty", () => holds("place", '"id":""'));
  },
  "r replies, and sending closes the draft": async () => {
    await app.mouse.wheel({ x: 380, y: 400 }, 0, 4000);
    await until("back at the top", async () => (await top("group-Today").catch(() => 0)) > 0);

    await open("Lunch Monday?");
    await key("r");
    await until("composer", there("draft-text"));
    await id("draft-text").fill("jeju jokes");
    await until("typed", () => holds("draft", "jeju jokes"));
    await id("send").click();
    await until("sent", () => holds("draft", '"phase":"closed"'));
  },
  "search finds a mail": async () => {
    await key("/");
    await until("palette", there("palette-input"));

    await id("palette-input").fill("flight");
    await id("palette-input").press("enter");
    await until("search box", () => holds("place", "search:"));
    await id("all-inboxes").click();
    await until("back", () => holds("place", '"box":"all"'));
  },
  "group trash asks first, also after a hover": async () => {
    await id("group-Yesterday").hover();
    await id("trash-all-Yesterday").click();
    await until("asks", there("trash-sure-Yesterday"));

    if (await gone("group-Yesterday")()) throw new Error("trashed without asking");
    await id("trash-sure-Yesterday").click();
    await until("group is gone", gone("group-Yesterday"));
  },
  "calendar, settings and the fold open": async () => {
    await id("calendar").click();
    await until("calendar", there("calendar-page"));
    await id("settings").click();
    for (const tab of ["folders", "routing", "privacy", "appearance", "accounts"]) {
      await id(`tab-${tab}`).click();
      await until(tab, () => holds("place", `"tab":"${tab}"`));
    }

    await id("fold").click();
    await until("folded", async () => (await id("rail").bounds()).width < 60);
    await id("fold").click();
    await id("all-inboxes").click();
  },
};

const report = { failed: 0 };

await until("rows", () =>
  app
    .getByText("Photos from the weekend")
    .count()
    .then((n) => n > 0),
);

for (const [name, step] of Object.entries(steps)) {
  const at = Date.now();
  const error = await step().then(
    () => "",
    (e: unknown) => String(e),
  );
  console.log(`${error ? "FAIL" : "ok  "} ${name} ${Date.now() - at}ms ${error}`);
  if (error) report.failed += 1;
}

const broken = driven.spans.filter((s) => s.status === "failed");

console.log(`${driven.spans.length} operations, ${broken.length} failed`);
for (const span of broken) console.log(`  ${span.name}: ${JSON.stringify(span.error)}`);

await driven.stop();
demo.kill();
await demo.exited;
rmSync(home, { recursive: true, force: true });
process.exit(report.failed);
