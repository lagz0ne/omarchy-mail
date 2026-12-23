import { resource } from "@tinkered/core";

/** The settings page: its route fetches it before it draws. */
export const settingsModule = resource({
  label: "module:settings",
  factory: () => import("./accounts"),
});

/** The calendar page: its route fetches it before it draws. */
export const calendarModule = resource({
  label: "module:calendar",
  factory: () => import("./calendar-page"),
});
