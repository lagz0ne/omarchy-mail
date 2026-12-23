import { resource } from "@tinkered/core";

export type Head = { readonly key: string; readonly label: string };

export type Arranged<T> =
  | { readonly kind: "head"; readonly depth: number; readonly key: string; readonly label: string }
  | { readonly kind: "row"; readonly row: T };

type Group<T> = {
  readonly kind: "group";
  readonly depth: number;
  readonly key: string;
  readonly rows: readonly T[];
};

export const groups = resource({
  label: "ui.groups",
  config: {},
  factory: () => {
    const arrange = <T>(rows: readonly T[], levels: readonly ((row: T) => Head)[]) => {
      const out: Arranged<T>[] = [];
      const todo: (Arranged<T> | Group<T>)[] = [{ kind: "group", depth: 0, key: "", rows }];

      for (let next = todo.pop(); next; next = todo.pop()) {
        if (next.kind !== "group") {
          out.push(next);
          continue;
        }

        const { depth, key: path } = next;
        const level = levels[depth];
        if (!level) {
          for (const row of next.rows) out.push({ kind: "row", row });
          continue;
        }

        const parts = [...Map.groupBy(next.rows, (row) => level(row).key)];
        for (const [part, inside] of parts.toReversed()) {
          const first = inside[0];
          const label = first === undefined ? "" : level(first).label;
          const key = `${path}/${part}`;
          todo.push({ kind: "group", depth: depth + 1, key, rows: inside });
          if (label) todo.push({ kind: "head", depth, key, label });
        }
      }

      return out;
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

    return { arrange, gather };
  },
});
