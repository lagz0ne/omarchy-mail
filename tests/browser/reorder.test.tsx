import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { expect, test } from "vite-plus/test";

import { accountOrder, ui } from "@/ui";
import { reorder } from "@/ui/reorder";

test("dragging an account head past another's middle moves it, keeps it, and eats the click", async () => {
  localStorage.removeItem("mail.order");
  document.body.innerHTML = `<nav class="rail">
    <section data-order="a" style="position:fixed;left:0;top:0;width:100px;height:100px"><button data-order-grip="a" style="width:100px;height:20px">a</button></section>
    <section data-order="b" style="position:fixed;left:0;top:100px;width:100px;height:100px"><button data-order-grip="b">b</button></section>
  </nav>`;
  const app = await createScope({
    capsules: [exits({ store: localStorage }), ui({ memory: localStorage }), reorder({ window })],
  }).ready;
  const clicks: string[] = [];
  document
    .querySelector('[data-order-grip="a"]')
    ?.addEventListener("click", () => clicks.push("a"));
  const at = (type: string, y: number, button = 0) =>
    document
      .querySelector('[data-order-grip="a"]')
      ?.dispatchEvent(new PointerEvent(type, { clientX: 10, clientY: y, button, bubbles: true }));

  at("pointerdown", 10, 2);
  at("pointermove", 180);
  expect(app.resolve(accountOrder)).toEqual([]);

  at("pointerdown", 10);
  at("pointermove", 12);
  expect(document.querySelector(".rail")?.hasAttribute("data-reordering")).toBe(false);
  at("pointermove", 120);
  expect(document.querySelector("[data-held]")?.getAttribute("data-order")).toBe("a");
  expect(app.resolve(accountOrder)).toEqual([]);
  at("pointermove", 180);
  await new Promise((r) => setTimeout(r, 10));
  expect(app.resolve(accountOrder)).toEqual(["b", "a"]);
  at("pointerup", 180);
  document.querySelector<HTMLElement>('[data-order-grip="a"]')?.click();
  await new Promise((r) => setTimeout(r, 20));
  expect(clicks).toEqual([]);
  expect(localStorage.getItem("mail.order")).toBe('["b","a"]');
  expect(document.querySelector("[data-held]")).toBe(null);

  at("pointerdown", 10);
  at("pointerup", 10);
  document.querySelector<HTMLElement>('[data-order-grip="a"]')?.click();
  expect(clicks).toEqual(["a"]);
  await app.close();
});
