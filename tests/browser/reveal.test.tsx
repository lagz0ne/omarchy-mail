import { exits } from "@tinkered/cli/test";
import { createScope } from "@tinkered/core";
import { expect, test } from "vite-plus/test";

import { reveal } from "@/ui/reveal";

test("a row chosen from elsewhere scrolls into the middle of the list; a visible one stays", async () => {
  const rows = Array.from(
    { length: 40 },
    (_, i) => `<li><button class="row" id="r${i}">${i}</button></li>`,
  );
  document.body.innerHTML = `<ol class="rows" style="height:200px;overflow:auto;margin:0;padding:0">${rows.join("")}</ol>`;
  for (const b of document.querySelectorAll<HTMLElement>(".row")) b.style.height = "40px";
  const app = await createScope({ capsules: [exits({ store: localStorage }), reveal({ window })] })
    .ready;
  const list = document.querySelector<HTMLElement>(".rows");
  if (!list) throw new Error("no list");

  document.getElementById("r30")?.classList.add("on");
  await expect.poll(() => list.scrollTop).toBeGreaterThan(1000);
  const middle = list.scrollTop;

  document.getElementById("r30")?.classList.remove("on");
  document.getElementById("r29")?.classList.add("on");
  await new Promise((r) => setTimeout(r, 30));
  expect(list.scrollTop).toBe(middle);

  document.getElementById("r29")?.classList.remove("on");
  document.getElementById("r0")?.classList.add("on");
  await expect.poll(() => list.scrollTop).toBe(0);
  await app.close();
});
