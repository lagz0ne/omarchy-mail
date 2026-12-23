import { data, operation } from "@tinkered/core";
import { z } from "zod/mini";

import { mailApi, type Recipe, recipeShape } from "./contract";

export const picking = data({ label: "mail.recipe.picking", initial: "" });

type Tried = {
  total: number;
  matched: number;
  rows: { id: string; subject: string; date: number; value: string }[];
};

const empty: {
  recipe: Recipe | null;
  mail: string;
  tried: Tried | null;
  at: number;
  made: number;
} = { recipe: null, mail: "", tried: null, at: 0, made: 0 };

export const recipeDraft = data({ label: "mail.recipe.draft", initial: empty });

export const startPicking = operation({
  label: "mail.recipe.pick.start",
  input: z.object({ id: z.string() }),
  depends: { picking: picking.atScope.controller },
  run: ({ picking }, { input }) => {
    picking.set(input.id);
    return input.id;
  },
});

export const stopPicking = operation({
  label: "mail.recipe.pick.stop",
  depends: { picking: picking.atScope.controller },
  run: ({ picking }) => {
    const was = picking.get();
    picking.set("");
    return was !== "";
  },
});

export const refineRecipe = operation({
  label: "mail.recipe.refine",
  input: recipeShape,
  depends: { draft: recipeDraft.atScope.controller, tryIt: mailApi["recipe.try"] },
  run: async ({ draft, tryIt }, { input }) => {
    const at = draft.get().at + 1;
    draft.set({ ...draft.get(), recipe: input, at });
    const tried = await tryIt.run({ input });
    if (draft.get().at !== at) return "stale" as const;

    draft.set({ ...draft.get(), tried });
    return tried.matched;
  },
});

export const pickInMail = operation({
  label: "mail.recipe.pick",
  input: mailApi["recipe.draft"].input,
  depends: {
    picking: picking.atScope.controller,
    draft: recipeDraft.atScope.controller,
    make: mailApi["recipe.draft"],
    refineRecipe,
  },
  run: async ({ picking, draft, make, refineRecipe }, { input, clock }) => {
    picking.set("");
    const out = await make.run({ input });
    if (out.kind === "gone") return out.kind;

    draft.set({ ...empty, recipe: out.recipe, mail: input.id, made: clock.currentTimeMillis() });
    await refineRecipe.run({ input: out.recipe });
    return out.kind;
  },
});

export const closeRecipe = operation({
  label: "mail.recipe.close",
  depends: { draft: recipeDraft.atScope.controller },
  run: ({ draft }) => {
    const was = draft.get().recipe !== null;
    draft.set(empty);
    return was;
  },
});

export const saveDraftRecipe = operation({
  label: "mail.recipe.saveDraft",
  input: recipeShape,
  depends: { draft: recipeDraft.atScope.controller, save: mailApi["recipe.save"] },
  run: async ({ draft, save }, { input }) => {
    const out = await save.run({ input });
    draft.set(empty);
    return out.id;
  },
});
