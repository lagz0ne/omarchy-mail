import { dlopen } from "bun:ffi";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { start } from "./drive";

const home = mkdtempSync(join(tmpdir(), "mail-walk-"));

const port = String(20_000 + (process.pid % 20_000));

const mailUrl = `http://127.0.0.1:${port}`;

const ahead = 14 - new Date().getUTCHours();

/** The demo mails are "hours ago": in this zone it is always 14:00 to 15:00, so today's mails always fill the list. */
const TZ = `Etc/GMT${ahead < 0 ? "+" : "-"}${Math.abs(ahead)}`;

const demo = Bun.spawn(["bun", "demo/serve.ts"], {
  cwd: Bun.fileURLToPath(new URL("../..", import.meta.url)),
  env: { ...process.env, TZ, DEMO_PORT: port, DEMO_HOME: join(home, "data") },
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

/** When a card shows, Windows tells the app again where the real pointer is, and that ends a hover of the test. So the real one waits in the corner of the screen. */
if (process.platform === "win32") {
  dlopen("user32.dll", {
    SetCursorPos: { args: ["i32", "i32"], returns: "i32" },
  }).symbols.SetCursorPos(32_767, 32_767);
}

const driven = await start("/box/all", { TZ, MAIL_NATIVE_STATE: home, MAIL_URL: mailUrl }).catch(
  (error: unknown) => {
    demo.kill();
    throw error;
  },
);

const { app, cells } = driven;

const id = (name: string) => app.getByTestId(name);

const slow = (error: unknown) => {
  if (/Timed out after .* waiting for the automation/.test(String(error))) return false;
  throw error;
};

const until = async (what: string, ok: () => Promise<boolean> | boolean, tries = 60) => {
  for (let i = 0; i < tries; i++) {
    if (await Promise.resolve().then(ok).catch(slow)) return;
    await Bun.sleep(50);
  }
  throw new Error(`never: ${what}`);
};

const holds = (cell: string, part: string) => JSON.stringify(cells[cell])?.includes(part) ?? false;

const there = (name: string) => async () => (await id(name).count()) > 0;

const gone = (name: string) => async () => (await id(name).count()) === 0;

const top = async (name: string) => (await id(name).bounds()).y;

const key = (keys: string) => app.call("keystrokes", { keys });

const ids = async (prefix: string) =>
  (await app.getByType("div").all()).flatMap(({ testId }) =>
    testId?.startsWith(prefix) ? [testId] : [],
  );

const open = async (subject: string) => {
  await app.getByText(subject).click();
  await until(
    `${subject} ready`,
    () => holds("shown", '"state":"ready"') && holds("shown", subject),
    300,
  );
};

const steps: Record<string, () => Promise<void>> = {
  "opening a visible row does not move the list": async () => {
    await until("painted", () => top("group-Today").then(Boolean, () => false), 200);
    console.log("HOURS", process.platform, new Date().toString(), "zone", TZ, "PM", await app.getByText(" PM").count(), "AM", await app.getByText(" AM").count());
    const was = await top("group-Today");
    await open("Your flight to Lisbon is confirmed");
    await Bun.sleep(150);
    if ((await top("group-Today")) !== was) throw new Error("the list moved");
  },
  "the message is drawn": () =>
    until("drawn", there("drawn"), 300).catch((error: unknown) => {
      const why = JSON.stringify(cells.failed ?? "no reason given");
      throw new Error(`${String(error)}: ${why}`);
    }),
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
    await until("Yesterday in view", async () => {
      const y = await top("group-Yesterday").catch(() => 0);
      if (y > 60 && y < 500) return true;
      await app.mouse.wheel({ x: 380, y: 400 }, 0, -120);
      return false;
    });
    await id("group-Yesterday").hover();
    await id("trash-all-Yesterday").click();
    await until("asks", there("trash-sure-Yesterday"));

    if (await gone("group-Yesterday")()) throw new Error("trashed without asking");
    await id("trash-sure-Yesterday").click();
    await until("group is gone", gone("group-Yesterday"));
  },
  "the sync icon turns after a click, then rests": async () => {
    await until("resting", () => holds("sync.icon", '"on":false'), 200);
    await id("sync").click();
    await until("turning", () => holds("sync.icon", "rotate("));
    await until("resting again", () => holds("sync.icon", '"on":false'), 200);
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

const click = (link: string) =>
  Bun.spawn(
    process.env.MAIL_NATIVE_BIN
      ? [process.env.MAIL_NATIVE_BIN, link]
      : ["bun", "cmds/native.ts", link],
    {
      cwd: Bun.fileURLToPath(new URL("../..", import.meta.url)),
      env: { ...process.env, MAIL_URL: mailUrl },
      stdout: "ignore",
      stderr: "ignore",
    },
  ).exited;

const extras: Record<string, () => Promise<void>> = {
  "an email link starts a draft, and never replaces one being written": async () => {
    if ((await click("mailto:ada@example.org?subject=Hi%20there&body=One%0ATwo")) !== 0) {
      throw new Error("the link was not handed over");
    }

    await until("draft", () => holds("draft", "ada@example.org") && holds("draft", "Hi there"));
    await until("composer", there("draft-text"));

    await click("mailto:bob@example.org");
    await until("told", there("toast"));
    if (!holds("draft", "ada@example.org")) throw new Error("the draft was replaced");

    await id("dismiss").click();
    await id("discard").click();
    await until("closed", () => holds("draft", '"phase":"closed"'));
  },
  "resting on a mail shows a peek, leaving hides it": async () => {
    await app.getByText("Photos from the weekend").hover();
    await until("peek", there("peek"));
    await until("its page", there("peek-page"));

    await id("reader-idle").hover();
    await until("hidden", gone("peek"));
  },
  "a crashed drawing browser comes back": async () => {
    if (process.platform !== "linux") return;

    const killed: string[] = [];
    const all = await Bun.$`ps -ww -eo pid=,ppid=,args=`.text();
    const drawing = /omarchy-mail-drawer-.*--remote-debugging-pipe/;
    for (const line of all.split("\n").filter((one) => drawing.test(one))) {
      const [pid = "", parent = ""] = line.trim().split(/\s+/);

      const env = await Bun.file(`/proc/${parent}/environ`)
        .text()
        .catch(() => "");
      if (!env.includes(`MAIL_NATIVE_STATE=${home}`)) continue;

      process.kill(Number(pid), "SIGKILL");
      killed.push(pid);
    }
    if (killed.length === 0) throw new Error("no drawing browser was running");

    const from = driven.spans.length;

    await open("Holiday schedule and office closure");
    await until("drawn again", there("drawn"), 200);
    const redrawn = () => driven.spans.slice(from).some((s) => s.name === "drawer.tryChrome");
    await until("a new browser", redrawn, 200);
    await key("escape");
    await until("closed again", () => holds("place", '"id":""'));
  },
  "a heading stays on top while its mails scroll": async () => {
    await app.mouse.wheel({ x: 380, y: 400 }, 0, -150);
    await until("pinned", there("pinned"));

    await app.mouse.wheel({ x: 380, y: 400 }, 0, 4000);
    await until("unpinned", gone("pinned"));
  },
  "dragging the edge resizes the list, double-click resets it": async () => {
    const was = (await id("reader-idle").bounds()).x;
    await id("grip-list").dragBy(80, 0);
    await until("wider", async () => (await id("reader-idle").bounds()).x > was + 60);

    await id("grip-list").click();
    await id("grip-list").click();
    await until("reset", async () => (await id("reader-idle").bounds()).x === was);
  },
  "dragging an account reorders the sidebar": async () => {
    const [first = "", second = ""] = await ids("head-");
    await id(first).dragBy(0, 170);
    await until("reordered", async () => (await top(first)) > (await top(second)));
  },
  "formatting marks the last word and shows a preview": async () => {
    await open("Lunch Monday?");
    await key("r");
    await until("composer", there("draft-text"));

    await id("draft-text").fill("see you there");
    await until("typed", () => holds("draft", "see you there"));

    await id("mark-bold").click();
    await until("bold", () => holds("draft", "<strong>there</strong>"));

    await until("preview", there("draft-preview"));

    await id("mark-bullets").click();
    await until("list", () => holds("draft", "<ul><li>"));

    await id("discard").click();
    await until("closed", () => holds("draft", '"phase":"closed"'));
  },
  "the wand drafts a recipe from a code and saves it": async () => {
    await app.mouse.wheel({ x: 380, y: 400 }, 0, 4000);
    await Bun.sleep(100);
    await open("Your Cloudbox sign-in code");
    await until("drawn", there("drawn"));

    await id("teach").click();
    await until("codes", there("code-482913"));
    await until("drawn whole", () => {
      const last = driven.spans.length;
      return Bun.sleep(400).then(
        () => !driven.spans.slice(last).some((s) => /^(drawer|pages)\./.test(s.name)),
      );
    });
    await still("the code", () => id("code-482913").bounds());

    await id("code-482913").click();
    await until("editor", there("recipe-editor"));

    await id("recipe-save").click();
    await until("saved", gone("recipe-editor"));
    await key("/");
    await until("shortcuts work again", there("palette-input"));
    await id("palette-input").press("escape");
    await until("palette closed", gone("palette-input"));
  },
  "a rule needs a sender or a site, then is added and forgotten": async () => {
    await id("settings").click();
    await id("tab-routing").click();
    await until("form", there("rule-add"));

    await id("rule-add").click();
    await until("asks", async () => (await app.getByText("Give a sender or a site").count()) > 0);

    await id("rule-host").fill("example.com");
    if (!holds("draft", '"phase":"closed"')) throw new Error("typing in a field ran a shortcut");
    await id("rule-add").click();
    await until("rule", async () => (await app.getByText("Links to example.com").count()) > 0);

    const [forget = ""] = await ids("forget-");
    await still("the rule", () => id(forget).bounds());
    await id(forget).click();
    await until("gone", async () => (await app.getByText("Links to example.com").count()) === 0);
  },
  "hovering a theme previews it, leaving puts it back": async () => {
    await id("tab-appearance").click();
    await until("tiles", there("theme-catppuccin-latte"));

    await id("theme-catppuccin-latte").hover();
    await until("previewing", async () => (await app.getByText("Previewing").count()) > 0);

    await id("tab-privacy").hover();
    await until("now", async () => (await app.getByText("Previewing").count()) === 0);
  },
  "grouping turns off by click and moves by drag": async () => {
    await id("part-grouping").click();
    await until("rows", there("row-sender"));

    await id("row-sender").click();
    await until(
      "on",
      async () => (await id("row-sender").bounds()).y < (await id("row-none").bounds()).y,
    );
    await id("row-sender").dragBy(0, 90);
    await until(
      "off",
      async () => (await id("row-sender").bounds()).y > (await id("row-none").bounds()).y,
    );
  },
};

const still = async (what: string, at: () => Promise<{ x: number; y: number }>) => {
  const last = { seen: "" };
  await until(
    `${what} settles`,
    async () => {
      const now = JSON.stringify(await at().catch(() => null));
      const same = now !== "null" && now === last.seen;
      last.seen = now;
      return same;
    },
    200,
  );
};

const report = { failed: 0 };

await until("rows", () =>
  app
    .getByText("Photos from the weekend")
    .count()
    .then((n) => n > 0),
);

await still("the list", () => app.getByText("Photos from the weekend").bounds());

const drawn = { before: (await driven.frames()).frames };

for (const [name, step] of Object.entries(process.argv[2] === "more" ? extras : steps)) {
  const at = Date.now();
  const error = await step().then(
    () => "",
    (e: unknown) => String(e),
  );
  const took = Date.now() - at;

  const { frames, p90Ms, maxMs } = await driven.frames();
  const drew = `${frames - drawn.before} frames, 90% ${p90Ms?.toFixed(1) ?? "-"} max ${maxMs?.toFixed(1) ?? "-"}ms`;
  drawn.before = frames;
  console.log(`${error ? "FAIL" : "ok  "} ${name} ${took}ms (${drew}) ${error}`);
  if (error) {
    report.failed += 1;
    const recent = driven.spans.slice(-8).map((span) => span.name);
    console.log(`     last: ${recent.join(" ")}`);
    if (process.platform !== "linux") {
      const path = join(tmpdir(), `walk-${process.argv[2] ?? "first"}-${report.failed}.png`);
      await app.screenshot({ path }).catch((e: unknown) => console.log(`     ${String(e)}`));
    }
  }
}

const broken = driven.spans.filter((s) => s.status === "failed");

console.log(`${driven.spans.length} operations, ${broken.length} failed`);
for (const span of broken) console.log(`  ${span.name}: ${JSON.stringify(span.error)}`);

await driven.stop();
demo.kill();
await demo.exited;
rmSync(home, { recursive: true, force: true });
process.exit(report.failed);
