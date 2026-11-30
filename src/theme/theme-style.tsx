import { useData } from "@tinkered/react";

import { themeBoard } from "./contract";

export function ThemeStyle() {
  const css = useData(themeBoard.themeCss);
  const font = useData(themeBoard.fontCss);
  return <style>{font ? `${css}\n${font}` : css}</style>;
}
