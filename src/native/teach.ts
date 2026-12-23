import { data, operation, resource } from "@tinkered/core";
import { z } from "zod/mini";

import { recipeForm } from "@/mail/rules";
import {
  picking,
  recipeDraft,
  refineRecipe,
  saveDraftRecipe,
  startPicking,
  stopPicking,
} from "@/mail/teach";

import { shown } from "./place";

export const flipPicking = operation({
  label: "native.flipPicking",
  depends: { picking: picking.atScope.controller, shown, startPicking, stopPicking },
  run: ({ picking, shown, startPicking, stopPicking }) => {
    if (picking.get()) return stopPicking.run();
    return startPicking.run({ input: { id: shown.id } });
  },
});

const names = [
  "name",
  "id",
  "kind",
  "from",
  "subject",
  "host",
  "text",
  "after",
  "pattern",
] as const;

type Fields = Readonly<Record<(typeof names)[number], string>>;

const typed = data<{ readonly made: number; readonly fields: Partial<Fields> }>({
  label: "native.recipeTyped",
  initial: { made: 0, fields: {} },
});

export const recipeFields = resource({
  label: "native.recipeFields",
  config: {},
  depends: () => ({ draft: recipeDraft, typed }),
  factory: ({ draft, typed }): Fields | null => {
    const { recipe, made } = draft;
    if (!recipe) return null;
    const from = recipe.from.join(", ");
    const host = recipe.host.join(", ");
    return { ...recipe, from, host, ...(typed.made === made ? typed.fields : {}) };
  },
});

export const editRecipe = operation({
  label: "native.editRecipe",
  input: z.object({ name: z.enum(names), value: z.string() }),
  depends: {
    draft: recipeDraft.atScope.controller,
    typed: typed.atScope.controller,
    fields: recipeFields({}),
    refineRecipe,
  },
  run: async ({ draft, typed, fields, refineRecipe }, { input }) => {
    const { made } = draft.get();
    const next = { ...fields.get(), [input.name]: input.value };
    typed.set({ made, fields: next });

    const recipe = recipeForm.safeParse(next);
    if (!recipe.success) return "unfinished" as const;
    return refineRecipe.run({ input: recipe.data });
  },
});

export const saveRecipe = operation({
  label: "native.saveRecipe",
  depends: { fields: recipeFields({}), saveDraftRecipe },
  run: async ({ fields, saveDraftRecipe }) => {
    const recipe = recipeForm.safeParse(fields.get());
    return recipe.success ? saveDraftRecipe.run({ input: recipe.data }) : "";
  },
});
