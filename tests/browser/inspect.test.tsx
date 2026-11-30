import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { expect, test } from "vite-plus/test";

import { inspector } from "@/ui/inspect";

test("alt+shift shows a part's address; a click copies it and does nothing else", async () => {
  document.body.innerHTML = `<main data-ui="inbox"><ol data-ui="rows"><li data-ui="row" data-key="m1"><button data-ui="star">*</button></li></ol></main>`;
  const app = await createScope({
    capsules: [exits({ store: localStorage }), inspector({ window })],
  }).ready;
  const star = document.querySelector("button");
  const label = document.querySelector<HTMLElement>(".inspect-label");
  if (!star || !label) throw new Error("not drawn");
  let pressed = 0;
  star.addEventListener("click", () => pressed++);

  star.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
  expect(label.hidden).toBe(true);
  window.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Shift", altKey: true, shiftKey: true }),
  );
  expect(document.documentElement.hasAttribute("data-inspecting")).toBe(true);
  await expect.poll(() => label.textContent).toBe("inbox / rows / row[m1] / star");

  star.click();
  expect(pressed).toBe(0);
  await expect.poll(() => label.textContent).toMatch(/· inbox \/ rows \/ row\[m1\] \/ star$/);

  window.dispatchEvent(new KeyboardEvent("keyup", { key: "Shift", altKey: true }));
  expect(label.hidden).toBe(true);
  star.click();
  expect(pressed).toBe(1);
  await app.close();
});

test("the inspector stops on blur and leaves nothing behind when closed", async () => {
  const app = await createScope({
    capsules: [exits({ store: localStorage }), inspector({ window })],
  }).ready;

  document.body.innerHTML = `<p data-ui="x">x</p>`;
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt", altKey: true, shiftKey: true }));
  document.querySelector("p")?.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
  window.dispatchEvent(new Event("blur"));
  await app.close();
  expect(document.querySelector(".inspect-label")).toBe(null);
});
