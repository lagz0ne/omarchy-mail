import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { chromium } from "playwright-core";

const out = process.argv[2];
const only = process.argv[3];
const base = "http://127.0.0.1:6399";
const size = { width: 1600, height: 900 };

const cursor = `
  addEventListener("DOMContentLoaded", () => {
    const c = document.createElement("div");
    c.id = "demo-cursor";
    c.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M4 2l15 10.5-6.6 1.2 3.9 7.3-3 1.5-3.8-7.4L4 20z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, { position: "fixed", left: "0", top: "0", zIndex: 2147483647, pointerEvents: "none", transform: "translate(-200px,-200px)", transition: "scale 120ms ease", filter: "drop-shadow(0 2px 4px rgba(0,0,0,.45))" });
    document.documentElement.append(c);
    addEventListener("mousemove", (e) => (c.style.transform = "translate(" + (e.clientX - 3) + "px," + (e.clientY - 2) + "px)"), true);
    addEventListener("mousedown", () => (c.style.scale = "0.82"), true);
    addEventListener("mouseup", () => (c.style.scale = "1"), true);
  });
`;

const english = `
  addEventListener("DOMContentLoaded", () => {
    const swap = [
      ["Linh Trần", "Nora Field"],
      ["Lịch họp tuần sau — chốt giờ nhé", "Next week's meeting, time set"],
      [" Tiếng Việt hiển thị rõ ràng, dấu đầy đủ.", " See you Thursday."],
    ];
    const fix = () => {
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        for (const [from, to] of swap) if (n.data.includes(from)) n.data = n.data.replace(from, to);
      }
    };
    fix();
    new MutationObserver(fix).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
`;

const pause = (page, ms) => page.waitForTimeout(ms);

const glide = async (page, state, target, ms = 650) => {
  const box = await target.boundingBox();
  const to = { x: box.x + Math.min(box.width / 2, 140), y: box.y + box.height / 2 };
  const steps = Math.round(ms / 16);

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const k = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    await page.mouse.move(state.x + (to.x - state.x) * k, state.y + (to.y - state.y) * k);
    await page.waitForTimeout(16);
  }

  state.x = to.x;
  state.y = to.y;
};

const click = async (page, state, target, ms) => {
  await glide(page, state, target, ms);
  await pause(page, 120);

  await page.mouse.down();
  await pause(page, 90);

  await page.mouse.up();
};

const row = (page, text) => page.locator(".rows li", { hasText: text }).first();

const scenes = {
  inbox: async (page, s) => {
    await page.goto(`${base}/box/all`);
    await page.waitForSelector(".rows li");
    s.ready();
    await pause(page, 900);

    await glide(page, s, row(page, "Skyway Air"), 900);
    await pause(page, 400);

    await click(page, s, row(page, "Marco Bellini"));
    await pause(page, 1600);

    await glide(page, s, page.locator('[data-act="archive"]').first(), 700);
    await pause(page, 350);

    await page.keyboard.press("e");
    await pause(page, 1300);

    await click(page, s, row(page, "3 issues assigned"));
    await pause(page, 1100);

    await page.keyboard.press("e");
    await pause(page, 1200);

    await click(page, s, row(page, "Corner Books"));
    await pause(page, 900);

    await page.keyboard.press("e");
    await pause(page, 1400);
  },
  code: async (page, s) => {
    await page.goto(`${base}/box/all`);
    await page.waitForSelector(".rows li");
    s.ready();
    await pause(page, 500);

    await click(page, s, row(page, "Cloudbox"));
    await pause(page, 1400);

    const chip = page.locator('[data-ui="finds"] button').first();
    await glide(page, s, chip, 700);
    await pause(page, 300);

    await click(page, s, chip, 200);
    await pause(page, 1800);
  },
  invite: async (page, s) => {
    await page.goto(`${base}/box/all`);
    await page.waitForSelector(".rows li");
    s.ready();
    await pause(page, 500);

    await click(page, s, row(page, "Q1 roadmap review"));
    await pause(page, 1800);

    await glide(page, s, page.locator('[data-ui="reply"] [data-answer="maybe"]'), 800);
    await pause(page, 300);

    await click(page, s, page.locator('[data-ui="reply"] [data-answer="yes"]'), 350);
    await pause(page, 1400);

    await glide(page, s, page.locator('[data-ui="join"]').first(), 700);
    await pause(page, 1200);
  },
  calendar: async (page, s) => {
    await page.goto(`${base}/box/all`);
    await page.waitForSelector(".rows li");
    s.ready();
    await pause(page, 500);

    await click(page, s, page.locator('.rail [data-ui="calendar"]'));
    await page.waitForSelector(".agenda");
    await pause(page, 1500);

    await glide(page, s, page.locator(".event", { hasText: "Climbing" }).first(), 900);
    await pause(page, 600);

    await page.mouse.wheel(0, 260);
    await pause(page, 1200);

    await page.mouse.wheel(0, -260);
    await pause(page, 900);
  },
  theme: async (page, s) => {
    await page.goto(`${base}/box/all`);
    await page.waitForSelector(".rows li");
    s.ready();
    await pause(page, 500);

    await click(page, s, row(page, "Skyway Air"), 700);
    await pause(page, 1500);

    const other = await page.context().newPage();
    await other.goto(`${base}/settings/appearance/theme`);
    const tiles = other.locator('[data-ui="gallery"] [data-ui="choose"]');
    for (const name of ["Catppuccin Latte", "Ethereal", "Everforest"]) {
      await tiles
        .filter({ hasText: new RegExp(`^${name}$`) })
        .first()
        .click();
      await pause(page, 2300);
    }
    await other.close();
  },
  rhythm: async (page, s) => {
    await page.goto(`${base}/box/all`);
    await page.waitForSelector(".rows li");
    await click(page, s, row(page, "Skyway Air"), 300);
    await page.mouse.move(1700, 1000);
    await pause(page, 900);

    const other = await page.context().newPage();
    await other.goto(`${base}/settings/appearance/theme`);
    await other.waitForSelector('[data-ui="gallery"] [data-ui="choose"]');
    await page.bringToFront();
    s.ready();
    await pause(page, 600);

    const tiles = other.locator('[data-ui="gallery"] [data-ui="choose"]');
    const names = [
      "Catppuccin Latte",
      "Tokyo Night",
      "Gruvbox",
      "Rose Pine",
      "Nord",
      "Flexoki Light",
      "Kanagawa",
      "Everforest",
      "Swiss Light",
      "Matte Black",
      "Follow desktop",
    ];
    for (const name of names) {
      await tiles
        .filter({ hasText: new RegExp(`^${name}$`) })
        .first()
        .click();
      await pause(page, 750);
    }
    await other.close();
  },
  settings: async (page, s) => {
    await page.goto(`${base}/settings/appearance/theme`);
    await page.waitForSelector('[data-ui="gallery"] [data-ui="choose"]');
    s.ready();
    await pause(page, 700);

    const tiles = page.locator('[data-ui="gallery"] [data-ui="choose"]');
    const tile = (name) => tiles.filter({ hasText: new RegExp(`^${name}$`) }).first();
    for (const name of ["Catppuccin Latte", "Everforest", "Follow desktop"]) {
      await click(page, s, tile(name), 520);
      await pause(page, 1100);
    }

    await click(page, s, page.locator('[data-ui="tab"][data-key="routing"]'), 600);
    await pause(page, 700);

    await page.locator('[data-ui="kind"]').selectOption("code");
    const who = page.locator('[data-ui="who"]');
    await click(page, s, who, 500);
    await who.pressSequentially("cloudbox.app", { delay: 55 });
    await pause(page, 300);

    await click(page, s, page.locator('[data-ui="add"]'), 600);
    await pause(page, 1800);
  },
};

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium" });
const marks = {};

for (const [name, play] of Object.entries(scenes)) {
  if (only && only !== name) continue;

  const dir = join(out, `${name}-raw`);
  const context = await browser.newContext({
    viewport: size,
    deviceScaleFactor: 1,
    timezoneId: "Europe/London",
    locale: "en-GB",
    colorScheme: "dark",
    recordVideo: { dir, size },
  });

  await context.addInitScript(cursor);
  await context.addInitScript(english);
  const page = await context.newPage();
  const began = Date.now();
  const s = { x: 800, y: 450, ready: () => (marks[name] = (Date.now() - began) / 1000) };

  await page.mouse.move(s.x, s.y);
  await page.bringToFront();
  await play(page, s);
  marks[`${name}:end`] = (Date.now() - began) / 1000;

  const video = page.video();
  await context.close();
  await video.saveAs(join(out, `${name}.webm`));
  console.log(name, marks[name], marks[`${name}:end`]);
}

writeFileSync(join(out, `marks${only ? `-${only}` : ""}.json`), JSON.stringify(marks, null, 2));
await browser.close();
