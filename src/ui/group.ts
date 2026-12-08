import { resource } from "@tinkered/core";

import { dateLevels, type GroupChoice, type Grouping } from "./index";

export type Head = { readonly key: string; readonly label: string };

export type Arranged<T> =
  | { readonly kind: "head"; readonly depth: number; readonly key: string; readonly label: string }
  | { readonly kind: "row"; readonly row: T };

export const groups = resource({
  label: "ui.groups",
  config: {},
  factory: () => {
    const regroup = (by: Grouping, pick: GroupChoice): Grouping => {
      if (pick === "off") return [];
      if (by.includes(pick)) return by.filter((level) => level !== pick);
      if (dateLevels.includes(pick) && by.some((level) => dateLevels.includes(level))) {
        return by.map((level) => (dateLevels.includes(level) ? pick : level));
      }
      return [...by, pick];
    };

    const arrange = <T>(
      rows: readonly T[],
      levels: readonly ((row: T) => Head)[],
      depth = 0,
      path = "",
    ): Arranged<T>[] => {
      const level = levels[depth];
      if (!level) return rows.map((row) => ({ kind: "row", row }));

      return [...Map.groupBy(rows, (row) => level(row).key)].flatMap(([key, inside]) => {
        const first = inside[0];
        const label = first === undefined ? "" : level(first).label;
        const at = `${path}/${key}`;
        const below = arrange(inside, levels, depth + 1, at);
        return label ? [{ kind: "head" as const, depth, key: at, label }, ...below] : below;
      });
    };

    const gather = <T>(items: readonly Arranged<T>[], expand: (row: T) => readonly T[]) => {
      const under = new Map<string, T[]>();
      const open: { depth: number; rows: T[] }[] = [];
      for (const item of items) {
        if (item.kind === "row") {
          for (const o of open) o.rows.push(...expand(item.row));
          continue;
        }
        while ((open.at(-1)?.depth ?? -1) >= item.depth) open.pop();
        const rows: T[] = [];
        open.push({ depth: item.depth, rows });
        under.set(item.key, rows);
      }
      return under;
    };

    return { regroup, arrange, gather };
  },
});
