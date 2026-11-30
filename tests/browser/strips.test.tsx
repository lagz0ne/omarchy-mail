import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { expect, test } from "vite-plus/test";

import { strips } from "@/ui/strips";

test("a wheel turned over a strip scrolls it sideways until its end", async () => {
  document.body.innerHTML = `<div class="strip" style="width:100px;overflow-x:auto;display:flex"><div style="flex:none;width:300px;height:20px">a</div></div>`;
  const app = await createScope({ capsules: [exits({ store: localStorage }), strips({ window })] })
    .ready;
  const row = document.querySelector<HTMLElement>(".strip");
  const spin = (deltaY: number, deltaX = 0, shiftKey = false) =>
    row?.firstElementChild?.dispatchEvent(
      new WheelEvent("wheel", { deltaY, deltaX, shiftKey, bubbles: true, cancelable: true }),
    );

  expect(spin(80)).toBe(false);
  expect(row?.scrollLeft).toBe(80);
  spin(500);
  expect(row?.scrollLeft).toBe(200);
  expect(spin(50)).toBe(true);
  expect(spin(5, 40)).toBe(true);
  expect(spin(50, 0, true)).toBe(true);
  document.body.innerHTML = `<p>plain</p>`;
  expect(
    document
      .querySelector("p")
      ?.dispatchEvent(new WheelEvent("wheel", { deltaY: 9, bubbles: true, cancelable: true })),
  ).toBe(true);
  await app.close();
});
