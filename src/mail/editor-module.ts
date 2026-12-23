import { resource } from "@tinkered/core";

/** The text editor with its library: the page fetches it when the first draft opens. */
export const editorModule = resource({
  label: "module:editor",
  factory: () => import("./editor"),
});
