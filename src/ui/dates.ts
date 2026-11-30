import { resource } from "@tinkered/core";

import type { Grouping } from "./index";

const day = 86_400_000;

export const dates = resource({
  label: "ui.dates",
  config: {},
  factory: () => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const monday = today - ((now.getDay() + 6) % 7) * day;
    const month = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const weekday = new Intl.DateTimeFormat(undefined, { weekday: "long" });
    const monthName = new Intl.DateTimeFormat(undefined, { month: "long" });
    const monthYear = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
    const weekOf = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
    const weekOfYear = new Intl.DateTimeFormat(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });

    const ladders: Record<Grouping, readonly (readonly [number, string])[]> = {
      day: [
        [today, "Today"],
        [today - day, "Yesterday"],
        [monday, "{weekday}"],
        [monday - 7 * day, "Last week"],
        [month, "Earlier this month"],
      ],
      week: [
        [monday, "This week"],
        [monday - 7 * day, "Last week"],
      ],
      month: [[month, "This month"]],
      sender: [[-Infinity, ""]],
      off: [[-Infinity, ""]],
    };
    const tails: Record<Grouping, string> = {
      day: "{month}",
      week: "{week}",
      month: "{month}",
      sender: "",
      off: "",
    };

    return {
      time: new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }),
      day: new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }),
      year: new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }),
      today: now.toDateString(),
      thisYear: now.getFullYear(),
      group: (at: number, by: Grouping): string => {
        const label = ladders[by].find(([from]) => at >= from)?.[1] ?? tails[by];
        if (!label.startsWith("{")) return label;

        const when = new Date(at);
        const start = new Date(at - ((when.getDay() + 6) % 7) * day);
        const thisYear = when.getFullYear() === now.getFullYear();
        const filled: Record<string, string> = {
          "{weekday}": weekday.format(when),
          "{month}": (thisYear ? monthName : monthYear).format(when),
          "{week}": `Week of ${(start.getFullYear() === now.getFullYear() ? weekOf : weekOfYear).format(start)}`,
        };
        return filled[label] ?? label;
      },
    };
  },
});
