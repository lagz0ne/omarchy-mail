import { data, operation } from "@tinkered/core";
import { z } from "zod/mini";

import { mailApi, mailBoard } from "@/mail/contract";
import { ruleForm } from "@/mail/rules";
import { flipGroup, groupItems, groupOrder, holdGroup, look, moveGroup, tryLook } from "@/ui";

import { copyText } from "./desktop";

export const menu = data({ label: "native.menu", initial: "" });

const blank = { kind: "link", who: "", host: "", target: "system" };

export const ruleDraft = data({ label: "native.rule", initial: { ...blank, fault: "" } });

export const editRule = operation({
  label: "native.editRule",
  input: z.object({
    kind: z.optional(z.string()),
    who: z.optional(z.string()),
    host: z.optional(z.string()),
    target: z.optional(z.string()),
  }),
  depends: { draft: ruleDraft.atScope.controller, menu: menu.atScope.controller },
  run: ({ draft, menu }, { input }) => {
    menu.set("");
    draft.set({ ...draft.get(), ...input, fault: "" });
    return draft.get();
  },
});

export const addRule = operation({
  label: "native.addRule",
  depends: { draft: ruleDraft.atScope.controller, set: mailApi["route.set"] },
  run: async ({ draft, set }) => {
    const rule = ruleForm.safeParse(draft.get());
    if (!rule.success) {
      draft.set({ ...draft.get(), fault: rule.error.issues[0]?.message ?? "Not a rule yet" });
      return "refused" as const;
    }

    const out = await set.run({ input: rule.data });
    draft.set({ ...blank, fault: "" });
    return out.kind;
  },
});

export const pasted = data({ label: "native.pasted", initial: { text: "", note: "" } });

export const editPasted = operation({
  label: "native.editPasted",
  input: z.object({ text: z.string() }),
  depends: { pasted: pasted.atScope.controller },
  run: ({ pasted }, { input }) => {
    pasted.set({ text: input.text, note: "" });
    return input.text.length;
  },
});

export const importRecipes = operation({
  label: "native.importRecipes",
  depends: { pasted: pasted.atScope.controller, load: mailApi["recipe.import"] },
  run: async ({ pasted, load }) => {
    const { text } = pasted.get();
    if (text.trim() === "") return 0;

    const { saved, skipped } = await load.run({ input: { text } });
    const note = `${saved} saved${skipped ? ` · ${skipped} not valid` : ""}`;
    pasted.set({ text: "", note });
    return saved;
  },
});

export const copyRecipes = operation({
  label: "native.copyRecipes",
  depends: { recipes: mailBoard.recipes.where({}), copyText },
  run: ({ recipes, copyText }) => {
    const mine = recipes.get().filter((r) => r.source === "mine");
    const plain = mine.map(({ source: _s, at: _a, ...recipe }) => recipe);
    copyText.run({ input: { text: JSON.stringify({ recipes: plain }, null, 2) } });
    return plain.length;
  },
});

const tall = { date: 116, none: 38, sender: 90 } as const;

const pull = data({ label: "native.groupPull", initial: { y: 0, moved: false } });

export const grabGroup = operation({
  label: "native.grabGroup",
  input: z.object({ item: z.enum(groupItems), y: z.number() }),
  depends: { pull: pull.atScope.controller, holdGroup },
  run: ({ pull, holdGroup }, { input }) => {
    pull.set({ y: input.y, moved: false });
    return holdGroup.run({ input: { item: input.item } });
  },
});

export const dragGroup = operation({
  label: "native.dragGroup",
  input: z.object({ item: z.enum(groupItems), y: z.number() }),
  depends: { pull: pull.atScope.controller, order: groupOrder.atScope.controller, moveGroup },
  run: ({ pull, order, moveGroup }, { input }) => {
    const { item, y } = input;
    const now = order.get().order;
    const at = now.indexOf(item);
    const by = Math.sign(y - pull.get().y);
    const other = now[at + by];
    if (by === 0 || !other || Math.abs(y - pull.get().y) < tall[other] / 2) return "same" as const;

    pull.set({ y: pull.get().y + by * tall[other], moved: true });
    return moveGroup.run({ input: { item, to: at + by } });
  },
});

export const dropGroup = operation({
  label: "native.dropGroup",
  depends: { pull: pull.atScope.controller, holdGroup },
  run: ({ pull, holdGroup }) => {
    holdGroup.run({ input: { item: "" } });
    return pull.get().moved;
  },
});

export const pickGroup = operation({
  label: "native.pickGroup",
  input: z.object({ item: z.enum(groupItems) }),
  depends: { moveGroup, flipGroup },
  run: ({ moveGroup, flipGroup }, { input: { item } }) =>
    item === "none"
      ? moveGroup.run({ input: { item, to: 0 } })
      : flipGroup.run({ input: { item } }),
});

export const endLook = operation({
  label: "native.endLook",
  input: z.object({ name: z.string() }),
  depends: { look: look.atScope.controller, tryLook },
  run: ({ look, tryLook }, { input }) => {
    if (!Object.values(look.get()).includes(input.name)) return "other" as const;
    tryLook.run({ input: {} });
    return "ended" as const;
  },
});
