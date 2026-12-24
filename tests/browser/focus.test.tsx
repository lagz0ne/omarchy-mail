import { createRoot } from "react-dom/client";
import { expect, test } from "vite-plus/test";

import { FocusedInput } from "@/ui/focused-input";

const show = (label: string) => {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  root.render(<FocusedInput aria-label={label} />);
  return () => root.unmount();
};

const focused = () => document.activeElement?.getAttribute("aria-label");

test("a focused input takes the focus each time it shows, not only the first time", async () => {
  const hide = show("first");
  await expect.poll(focused).toBe("first");
  hide();

  const hideAgain = show("second");

  await expect.poll(focused).toBe("second");
  hideAgain();
});
