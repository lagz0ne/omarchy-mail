import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { expect, test } from "vite-plus/test";

import { pager } from "@/ui/pager";

test("the open page sits in the middle; the page scrolled to the middle is opened; a wheel scrolls one page", async () => {
  const app = await createScope({ capsules: [exits({ store: localStorage }), pager({ window })] })
    .ready;
  const sheet = (n: number, on: boolean) =>
    `<article class="sheet${on ? " on" : ""}" style="flex:none;width:300px;height:100px;margin:0 20px"><button class="sheet-go" id="g${n}">${n}</button></article>`;
  document.body.innerHTML = `<div class="pages" style="display:flex;width:400px;overflow:auto;padding:0 50px">${[0, 1, 2].map((n) => sheet(n, n === 1)).join("")}</div>`;
  const pages = document.querySelector<HTMLElement>(".pages");
  if (!pages) throw new Error("no pages");
  const opened: string[] = [];
  for (const go of document.querySelectorAll<HTMLElement>(".sheet-go")) {
    go.addEventListener("click", () => opened.push(go.id));
  }

  await expect.poll(() => pages.scrollLeft).toBeGreaterThan(200);

  pages.scrollLeft = pages.scrollWidth;
  pages.dispatchEvent(new Event("scrollend"));
  expect(opened).toEqual(["g2"]);
  document.body.dispatchEvent(new Event("scrollend"));
  expect(opened).toEqual(["g2"]);

  const turn = (on: Element | null, deltaY: number, deltaX = 0) =>
    on?.dispatchEvent(new WheelEvent("wheel", { deltaY, deltaX, bubbles: true, cancelable: true }));
  const side = document.getElementById("g0");
  pages.scrollLeft = 260;
  expect(turn(side, -60)).toBe(false);
  expect(turn(side, -60)).toBe(false);
  await expect.poll(() => pages.scrollLeft).toBe(0);
  pages.dispatchEvent(new Event("scrollend"));
  expect(opened.at(-1)).toBe("g0");
  expect(opened.filter((id) => id === "g0").length).toBeLessThanOrEqual(2);
  expect(turn(document.getElementById("g1"), 60)).toBe(true);
  expect(turn(side, 2, 50)).toBe(true);
  await app.close();
});
