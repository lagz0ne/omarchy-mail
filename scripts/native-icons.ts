import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import * as set from "../src/ui/icons";

const props: Record<string, object> = {
  SyncIcon: { busy: false },
  PanelIcon: { open: true },
  WideIcon: { on: false },
  ChevronIcon: { open: true },
  EyeIcon: { on: true },
  StepIcon: { back: true },
};

const drawn = Object.entries(set).flatMap(([name, icon]) => {
  if (typeof icon !== "function" || name === "Icon" || !name.endsWith("Icon")) return [];
  const html = renderToStaticMarkup(createElement<object>(icon, props[name] ?? {}));
  const svg = /<svg[\s\S]*<\/svg>/.exec(html)?.[0] ?? "";
  const plain = svg
    .replaceAll("currentColor", "#000")
    .replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ');
  return [[name.replace(/Icon$/, ""), plain]];
});

await Bun.write(
  new URL("../native/icons.json", import.meta.url),
  `${JSON.stringify(Object.fromEntries(drawn), null, 1)}\n`,
);
