import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { expect, test } from "vite-plus/test";

import { layout, railOpen, ui } from "@/ui";
import { drag } from "@/ui/drag";

test("a grip drags its pane's width, within limits, and keeps it on release", async () => {
  localStorage.removeItem("mail.layout");
  document.body.innerHTML = `<div class="app"><div data-pane="list" style="position:fixed;left:100px;top:0;width:10px;height:100px"></div></div>`;
  const app = await createScope({
    capsules: [exits({ store: localStorage }), ui({ memory: localStorage }), drag({ window })],
  }).ready;
  const at = (type: string, x: number) =>
    window.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 50, bubbles: true }));

  at("pointermove", 300);
  expect(app.resolve(layout)).toEqual({ rail: 168, list: 400 });

  at("pointerdown", 105);
  expect(document.querySelector(".app")?.hasAttribute("data-dragging")).toBe(true);
  at("pointermove", 165);
  expect(app.resolve(layout).list).toBe(460);
  at("pointermove", 5_000);
  expect(app.resolve(layout).list).toBe(640);
  at("pointerup", 5_000);
  await new Promise((r) => setTimeout(r, 20));
  expect(app.resolve(layout).list).toBe(640);
  expect(localStorage.getItem("mail.layout")).toBe('{"rail":168,"list":640}');
  expect(document.querySelector(".app")?.hasAttribute("data-dragging")).toBe(false);

  at("pointerdown", 20);
  at("pointermove", 400);
  expect(app.resolve(layout).list).toBe(640);
  at("pointerup", 400);
  await app.close();
});

test("the sidebar stops at its narrowest, folds when dragged past it, and opens when dragged back", async () => {
  localStorage.removeItem("mail.layout");
  localStorage.removeItem("mail.rail");
  document.body.innerHTML = `<div class="app"><div data-pane="rail" style="position:fixed;left:160px;top:0;width:10px;height:100px"></div></div>`;
  const app = await createScope({
    capsules: [exits({ store: localStorage }), ui({ memory: localStorage }), drag({ window })],
  }).ready;
  const at = (type: string, x: number) =>
    window.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: 50, bubbles: true }));
  const settle = () => new Promise((r) => setTimeout(r, 30));

  at("pointerdown", 165);
  at("pointermove", 145);
  expect(app.resolve(layout).rail).toBe(148);
  at("pointermove", 120);
  expect(app.resolve(layout).rail).toBe(140);
  expect(app.resolve(railOpen)).toBe(true);
  at("pointermove", 60);
  await settle();
  expect(app.resolve(railOpen)).toBe(false);
  expect(app.resolve(layout).rail).toBe(140);
  at("pointerup", 60);
  await settle();

  at("pointerdown", 165);
  at("pointermove", 175);
  expect(app.resolve(railOpen)).toBe(false);
  at("pointermove", 265);
  await settle();
  expect(app.resolve(railOpen)).toBe(true);
  expect(app.resolve(layout).rail).toBe(152);
  at("pointerup", 265);
  await settle();
  expect(localStorage.getItem("mail.rail")).toBe("open");
  await app.close();
});
